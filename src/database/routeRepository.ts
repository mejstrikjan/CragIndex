import { getDatabase } from './database';
import { ClimbingRoute, FilterState, SortState, getGradeIndex } from '../types';
import {
  resolveAreaIds,
  resolveAscentFilter,
  resolveDateAddedRange,
  resolveSectorIds,
} from '../utils/routeFilters';
import {
  buildRouteNameUniquenessParams,
  DUPLICATE_ROUTE_NAME_MESSAGE,
  getRouteNameUniquenessWhereSql,
  isDuplicateRouteNameError,
  RouteNameUniquenessInput,
} from './routeNameUniqueness';

/**
 * Připojení statistiky výstupů k tabulce `routes` pod aliasem `route_stats`.
 *
 * Je vytažené zvlášť a exportované, aby si vylezenost braly ze stejného místa
 * i přehledy v areaRepository a sectorRepository - ty si skládají vlastní FROM
 * (jiné JOINy na skály a oblasti) a celý ROUTE_STATS_JOIN použít nemůžou.
 */
export const ROUTE_ASCENT_STATS_JOIN = `
  LEFT JOIN (
    SELECT route_id, MAX(date) AS last_ascent_date, COUNT(*) AS ascent_count
      FROM ascents
     GROUP BY route_id
  ) AS route_stats ON route_stats.route_id = routes.id
`;

const ROUTE_STATS_JOIN = `
  FROM routes
  LEFT JOIN areas ON areas.id = routes.area_id
  LEFT JOIN crags ON crags.id = routes.crag_id
  LEFT JOIN sectors ON sectors.id = routes.sector_id
  ${ROUTE_ASCENT_STATS_JOIN}
`;

const ROUTE_SELECT = `
  SELECT routes.*, route_stats.last_ascent_date, COALESCE(route_stats.ascent_count, 0) AS ascent_count
  ${ROUTE_STATS_JOIN}
`;

/**
 * Podmínka „cesta patří do oblasti" nad tabulkou `routes`.
 *
 * Všechny tři větve jsou nutné a NEDAJÍ se zjednodušit na `routes.area_id = ?`:
 * `routes.area_id`, `routes.crag_id` a `routes.sector_id` jsou tři nezávislé
 * nullable cizí klíče, nejsou odvozené jeden z druhého a nikde se nehlídá
 * jejich konzistence. Cesta tak může viset jen na sektoru (bez `area_id`),
 * jen na skále, nebo mít `area_id` jiné oblasti, než do které patří její
 * sektor. Do oblasti proto počítáme sjednocení všech tří cest; protože je to
 * jedna podmínka nad řádkem `routes`, žádná cesta se nezdvojí.
 *
 * Vnitřní poddotazy mají vlastní aliasy, aby se nepletly s tabulkami `crags`
 * a `sectors`, které si volající běžně připojuje ve vnějším dotazu.
 *
 * `areaRef` je výraz s id oblasti. Výchozí `?` znamená čtyři poziční parametry
 * (viz ROUTE_IN_AREA_PREDICATE); přehled všech oblastí sem dává `areas.id`,
 * aby šel spočítat jedním dotazem bez N+1.
 */
export function buildRouteInAreaPredicate(areaRef = '?'): string {
  return `(
    routes.area_id = ${areaRef}
    OR routes.crag_id IN (SELECT area_crags.id FROM crags AS area_crags WHERE area_crags.area_id = ${areaRef})
    OR routes.sector_id IN (
         SELECT area_sectors.id
           FROM sectors AS area_sectors
          WHERE area_sectors.area_id = ${areaRef}
             OR area_sectors.crag_id IN (
                  SELECT sector_crags.id FROM crags AS sector_crags WHERE sector_crags.area_id = ${areaRef}
                )
       )
  )`;
}

/**
 * Parametrická podoba podmínky „cesta patří do oblasti" - důvod tří větví je
 * popsaný u buildRouteInAreaPredicate. Obsahuje ČTYŘI otazníky, parametry
 * vždy skládej přes routeInAreaParams, ať počet nikde neujede.
 */
export const ROUTE_IN_AREA_PREDICATE = buildRouteInAreaPredicate('?');

/** Parametry k ROUTE_IN_AREA_PREDICATE: čtyřikrát totéž id oblasti. */
export function routeInAreaParams(areaId: string): string[] {
  return [areaId, areaId, areaId, areaId];
}

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function getAllRoutes(): Promise<ClimbingRoute[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(`${ROUTE_SELECT} ORDER BY routes.updated_at DESC`);
  return rows.map(mapRow);
}

export async function getRouteById(id: string): Promise<ClimbingRoute | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(`${ROUTE_SELECT} WHERE routes.id = ?`, [id]);
  return row ? mapRow(row) : null;
}

/**
 * Lokální cesta podle jejího katalogového ID.
 *
 * Katalogové a lokální ID jsou dvě různé věci. Sledované novinky přicházejí
 * s katalogovým ID, a to se nesmí posílat do detailu vlastní cesty - ten by
 * nenašel nic.
 */
export async function getRouteByCatalogRouteId(
  catalogRouteId: string
): Promise<ClimbingRoute | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `${ROUTE_SELECT}
     WHERE routes.catalog_route_id = ? OR routes.published_catalog_id = ?
     LIMIT 1`,
    [catalogRouteId, catalogRouteId]
  );
  return row ? mapRow(row) : null;
}

export async function searchRoutes(query: string): Promise<ClimbingRoute[]> {
  const db = await getDatabase();
  const like = `%${query}%`;
  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT}
     WHERE routes.name LIKE ?
        OR routes.description LIKE ?
        OR routes.grade LIKE ?
        OR COALESCE(areas.name, '') LIKE ?
        OR COALESCE(crags.name, '') LIKE ?
        OR COALESCE(sectors.name, '') LIKE ?
     ORDER BY routes.updated_at DESC`,
    [like, like, like, like, like, like]
  );
  return rows.map(mapRow);
}

/**
 * Omezení seznamu podle místa, kde uživatel je.
 *
 * Je oddělené od `FilterState` schválně: oblast a sektor teď určuje navigace
 * (rozcestník oblasti), ne filtr, který by si uživatel nastavoval. Hlavní
 * důvod je ale konzistence čísel - `FilterState.areaIds` porovnává jen
 * `routes.area_id`, zatímco přehledy oblasti počítají cesty tranzitivně přes
 * skálu i sektor. Bez tohohle by rozcestník hlásil 12 cest a seznam ukázal 11.
 */
export interface RouteScope {
  /** Oblast tranzitivně - viz buildRouteInAreaPredicate. */
  areaId?: string;
  /** Konkrétní sektor. */
  sectorId?: string;
  /** Jen cesty bez sektoru. Kombinuje se s `areaId` jako bucket „Bez sektoru". */
  withoutSector?: boolean;
}

export async function getFilteredRoutes(
  search: string,
  filter: FilterState,
  sort: SortState,
  scope?: RouteScope
): Promise<ClimbingRoute[]> {
  const db = await getDatabase();
  const conditions: string[] = [];
  const params: any[] = [];

  if (scope?.areaId) {
    conditions.push(`(${ROUTE_IN_AREA_PREDICATE})`);
    params.push(...routeInAreaParams(scope.areaId));
  }

  if (scope?.sectorId) {
    conditions.push('routes.sector_id = ?');
    params.push(scope.sectorId);
  }

  if (scope?.withoutSector) {
    // Testuje se navázaný sektor, ne jen `routes.sector_id` - odkaz na
    // neexistující sektor patří do stejného bucketu, stejně jako v přehledu.
    conditions.push('sectors.id IS NULL');
  }

  if (search.trim()) {
    const like = `%${search.trim()}%`;
    conditions.push(`(
      routes.name LIKE ?
      OR routes.description LIKE ?
      OR routes.grade LIKE ?
      OR COALESCE(areas.name, '') LIKE ?
      OR COALESCE(crags.name, '') LIKE ?
      OR COALESCE(sectors.name, '') LIKE ?
    )`);
    params.push(like, like, like, like, like, like);
  }

  if (filter.types.length > 0) {
    conditions.push(`routes.type IN (${filter.types.map(() => '?').join(', ')})`);
    params.push(...filter.types);
  }

  // Oblast je nejhrubší omezení, proto jde první: s běžící session se tím
  // seznam zúží na to, co je pod rukou.
  const areaIds = resolveAreaIds(filter);
  if (areaIds.length > 0) {
    conditions.push(`routes.area_id IN (${areaIds.map(() => '?').join(', ')})`);
    params.push(...areaIds);
  }

  const sectorIds = resolveSectorIds(filter);
  if (sectorIds.length > 0) {
    conditions.push(`routes.sector_id IN (${sectorIds.map(() => '?').join(', ')})`);
    params.push(...sectorIds);
  }

  if (filter.minRating > 0) {
    conditions.push('routes.rating >= ?');
    params.push(filter.minRating);
  }

  if (filter.gradeMin) {
    const minIdx = getGradeIndex(filter.gradeMin, filter.gradeSystem);
    if (minIdx >= 0) {
      conditions.push('(routes.grade_system = ? AND routes.grade_index >= ?)');
      params.push(filter.gradeSystem, minIdx);
    }
  }

  if (filter.gradeMax) {
    const maxIdx = getGradeIndex(filter.gradeMax, filter.gradeSystem);
    if (maxIdx >= 0) {
      conditions.push('(routes.grade_system = ? AND routes.grade_index <= ?)');
      params.push(filter.gradeSystem, maxIdx);
    }
  }

  if (filter.statuses.length > 0) {
    conditions.push(`routes.route_status IN (${filter.statuses.map(() => '?').join(', ')})`);
    params.push(...filter.statuses);
  }

  if (filter.favoritesOnly) {
    conditions.push('routes.favorite = 1');
  }

  // Vylezenost se bere z JOINu route_stats, ne z uloženého pole — výstupy
  // se dají přidávat i mazat a tenhle počet je vždycky aktuální.
  const ascentState = resolveAscentFilter(filter);
  if (ascentState === 'unclimbed') {
    conditions.push('COALESCE(route_stats.ascent_count, 0) = 0');
  } else if (ascentState === 'climbed') {
    conditions.push('COALESCE(route_stats.ascent_count, 0) > 0');
  }

  // created_at je ISO string v UTC, takže se dá porovnávat lexikograficky.
  const { fromIso, toIsoExclusive } = resolveDateAddedRange(filter);
  if (fromIso) {
    conditions.push('routes.created_at >= ?');
    params.push(fromIso);
  }
  if (toIsoExclusive) {
    conditions.push('routes.created_at < ?');
    params.push(toIsoExclusive);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  let orderBy: string;
  const dir = sort.direction === 'asc' ? 'ASC' : 'DESC';
  switch (sort.field) {
    case 'name': orderBy = `routes.name ${dir}`; break;
    case 'grade': orderBy = `routes.grade_index ${dir}`; break;
    case 'rating': orderBy = `routes.rating ${dir}`; break;
    case 'created_at': orderBy = `routes.created_at ${dir}`; break;
    default: orderBy = `routes.updated_at ${dir}`; break;
  }

  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT} ${where} ORDER BY ${orderBy}`,
    params
  );
  return rows.map(mapRow);
}

/**
 * Nevylezené cesty v oblasti, pro stavový blok nad seznamem (krok 3).
 *
 * Vylezenost se bere z `route_stats`, ne z uloženého pole - výstupy se dají
 * mazat a tenhle počet je vždycky aktuální. Řadí se podle hodnocení, aby
 * nahoře skončilo to, co stojí za lezení.
 */
export async function getUnclimbedRoutesInArea(
  areaId: string,
  limit = 3
): Promise<{ items: ClimbingRoute[]; totalCount: number }> {
  const db = await getDatabase();

  const countRow = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total
     ${ROUTE_STATS_JOIN}
     WHERE routes.area_id = ? AND COALESCE(route_stats.ascent_count, 0) = 0`,
    [areaId]
  );

  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT}
     WHERE routes.area_id = ? AND COALESCE(route_stats.ascent_count, 0) = 0
     ORDER BY routes.rating DESC, routes.favorite DESC, routes.name COLLATE NOCASE ASC
     LIMIT ?`,
    [areaId, limit]
  );

  return { items: rows.map(mapRow), totalCount: countRow?.total ?? 0 };
}

/**
 * Všechny cesty oblasti pro rozcestník oblasti.
 *
 * Na rozdíl od filtru v seznamu cest (ten se dívá jen na `routes.area_id`)
 * bere i cesty zavěšené pouze přes skálu nebo sektor - jinak by v rozcestníku
 * chyběly a počty by neseděly s přehledem sektorů.
 */
export async function getRoutesInArea(areaId: string): Promise<ClimbingRoute[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT}
     WHERE ${ROUTE_IN_AREA_PREDICATE}
     ORDER BY routes.name COLLATE NOCASE ASC`,
    routeInAreaParams(areaId)
  );
  return rows.map(mapRow);
}

/**
 * Cesty jednoho sektoru, po rozkliknutí řádku v rozcestníku.
 *
 * Záměrně se neomezuje oblastí: sektor je jednoznačný sám o sobě a `area_id`
 * cesty s ním nemusí souhlasit.
 */
export async function getRoutesInSector(sectorId: string): Promise<ClimbingRoute[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT}
     WHERE routes.sector_id = ?
     ORDER BY routes.name COLLATE NOCASE ASC`,
    [sectorId]
  );
  return rows.map(mapRow);
}

/**
 * Cesty oblasti, které nejsou v žádném sektoru - obsah bucketu „Bez sektoru".
 *
 * Testuje se `sectors.id IS NULL` z JOINu, ne `routes.sector_id IS NULL`:
 * pokryje to i cestu s odkazem na už neexistující sektor a hlavně to přesně
 * odpovídá tomu, jak bucket počítá getSectorOverviewForArea, takže počet
 * v rozcestníku a délka tohoto seznamu se nemůžou rozejít.
 */
export async function getRoutesWithoutSectorInArea(areaId: string): Promise<ClimbingRoute[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT}
     WHERE ${ROUTE_IN_AREA_PREDICATE}
       AND sectors.id IS NULL
     ORDER BY routes.name COLLATE NOCASE ASC`,
    routeInAreaParams(areaId)
  );
  return rows.map(mapRow);
}

/**
 * Wishlist: oblíbené cesty bez zapsaného výstupu.
 *
 * Appka samostatný wishlist nemá, oblíbená a nevylezená cesta je jeho
 * nejbližší ekvivalent - tak se s hvězdičkou reálně pracuje.
 */
export async function getWishlistRoutes(
  limit = 3
): Promise<{ items: ClimbingRoute[]; totalCount: number }> {
  const db = await getDatabase();

  const countRow = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total
     ${ROUTE_STATS_JOIN}
     WHERE routes.favorite = 1 AND COALESCE(route_stats.ascent_count, 0) = 0`
  );

  const rows = await db.getAllAsync<any>(
    `${ROUTE_SELECT}
     WHERE routes.favorite = 1 AND COALESCE(route_stats.ascent_count, 0) = 0
     ORDER BY routes.rating DESC, routes.updated_at DESC
     LIMIT ?`,
    [limit]
  );

  return { items: rows.map(mapRow), totalCount: countRow?.total ?? 0 };
}

export async function insertRoute(
  route: Omit<
    ClimbingRoute,
    'id' | 'created_at' | 'updated_at' | 'synced' | 'grade_index' | 'published_to_catalog' | 'published_catalog_id' | 'published_at'
  >
): Promise<string> {
  const db = await getDatabase();
  const id = generateId();
  const now = new Date().toISOString();
  const gradeIdx = getGradeIndex(route.grade, route.grade_system);
  await assertRouteNameUnique(db, {
    name: route.name,
    area_id: route.area_id,
    crag_id: route.crag_id,
    sector_id: route.sector_id,
    latitude: route.latitude,
    longitude: route.longitude,
  });

  try {
    await db.runAsync(
      `INSERT INTO routes (id, name, grade, grade_system, grade_index, type, description, rating, latitude, longitude, area_id, crag_id, sector_id, photo_uri, rock_type, indoor_color, author_name, uploaded_by_name, route_date, route_status, favorite, catalog_route_id, catalog_source, catalog_route_updated_at, created_at, updated_at, synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, route.name, route.grade, route.grade_system, gradeIdx, route.type, route.description, route.rating,
       route.latitude, route.longitude, route.area_id, route.crag_id, route.sector_id, route.photo_uri, route.rock_type, route.indoor_color, route.author_name, route.uploaded_by_name, route.route_date, route.route_status, route.favorite ? 1 : 0, route.catalog_route_id ?? null, route.catalog_source ?? null, route.catalog_route_updated_at ?? null, now, now]
    );
  } catch (error) {
    throw normalizeRoutePersistenceError(error);
  }
  return id;
}

export async function updateRoute(
  id: string,
  route: Partial<Omit<ClimbingRoute, 'id' | 'created_at' | 'synced' | 'published_to_catalog' | 'published_catalog_id' | 'published_at'>>
): Promise<void> {
  const db = await getDatabase();
  const currentRoute = await getRouteById(id);
  if (!currentRoute) {
    throw new Error('Cesta nebyla nalezena.');
  }

  await assertRouteNameUnique(
    db,
    {
      name: route.name ?? currentRoute.name,
      area_id: route.area_id !== undefined ? route.area_id : currentRoute.area_id,
      crag_id: route.crag_id !== undefined ? route.crag_id : currentRoute.crag_id,
      sector_id: route.sector_id !== undefined ? route.sector_id : currentRoute.sector_id,
      latitude: route.latitude !== undefined ? route.latitude : currentRoute.latitude,
      longitude: route.longitude !== undefined ? route.longitude : currentRoute.longitude,
    },
    id
  );

  const now = new Date().toISOString();
  const fields: string[] = ['updated_at = ?', 'synced = 0'];
  const values: any[] = [now];

  if (route.name !== undefined) { fields.push('name = ?'); values.push(route.name); }
  if (route.grade !== undefined) { fields.push('grade = ?'); values.push(route.grade); }
  if (route.grade_system !== undefined) { fields.push('grade_system = ?'); values.push(route.grade_system); }
  if (route.grade !== undefined && route.grade_system !== undefined) {
    fields.push('grade_index = ?');
    values.push(getGradeIndex(route.grade, route.grade_system));
  }
  if (route.type !== undefined) { fields.push('type = ?'); values.push(route.type); }
  if (route.description !== undefined) { fields.push('description = ?'); values.push(route.description); }
  if (route.rating !== undefined) { fields.push('rating = ?'); values.push(route.rating); }
  if (route.latitude !== undefined) { fields.push('latitude = ?'); values.push(route.latitude); }
  if (route.longitude !== undefined) { fields.push('longitude = ?'); values.push(route.longitude); }
  if (route.area_id !== undefined) { fields.push('area_id = ?'); values.push(route.area_id); }
  if (route.crag_id !== undefined) { fields.push('crag_id = ?'); values.push(route.crag_id); }
  if (route.sector_id !== undefined) { fields.push('sector_id = ?'); values.push(route.sector_id); }
  if (route.photo_uri !== undefined) { fields.push('photo_uri = ?'); values.push(route.photo_uri); }
  if (route.rock_type !== undefined) { fields.push('rock_type = ?'); values.push(route.rock_type); }
  if (route.indoor_color !== undefined) { fields.push('indoor_color = ?'); values.push(route.indoor_color); }
  if (route.author_name !== undefined) { fields.push('author_name = ?'); values.push(route.author_name); }
  if (route.uploaded_by_name !== undefined) { fields.push('uploaded_by_name = ?'); values.push(route.uploaded_by_name); }
  if (route.route_date !== undefined) { fields.push('route_date = ?'); values.push(route.route_date); }
  if (route.route_status !== undefined) { fields.push('route_status = ?'); values.push(route.route_status); }
  if (route.favorite !== undefined) { fields.push('favorite = ?'); values.push(route.favorite ? 1 : 0); }
  if (route.catalog_route_id !== undefined) { fields.push('catalog_route_id = ?'); values.push(route.catalog_route_id); }
  if (route.catalog_source !== undefined) { fields.push('catalog_source = ?'); values.push(route.catalog_source); }
  if (route.catalog_route_updated_at !== undefined) { fields.push('catalog_route_updated_at = ?'); values.push(route.catalog_route_updated_at); }
  if (route.publish_submission_id !== undefined) { fields.push('publish_submission_id = ?'); values.push(route.publish_submission_id); }
  if (route.publish_submission_status !== undefined) { fields.push('publish_submission_status = ?'); values.push(route.publish_submission_status); }
  if (route.publish_submission_created_at !== undefined) { fields.push('publish_submission_created_at = ?'); values.push(route.publish_submission_created_at); }
  if (route.publish_submission_updated_at !== undefined) { fields.push('publish_submission_updated_at = ?'); values.push(route.publish_submission_updated_at); }
  if (route.publish_rejected_reason !== undefined) { fields.push('publish_rejected_reason = ?'); values.push(route.publish_rejected_reason); }
  if (route.publish_review_outcome !== undefined) { fields.push('publish_review_outcome = ?'); values.push(route.publish_review_outcome); }
  if (route.publish_review_comment !== undefined) { fields.push('publish_review_comment = ?'); values.push(route.publish_review_comment); }
  if (route.publish_review_field_codes !== undefined) { fields.push('publish_review_field_codes = ?'); values.push(stringifyJsonValue(route.publish_review_field_codes)); }
  if (route.publish_reviewed_at !== undefined) { fields.push('publish_reviewed_at = ?'); values.push(route.publish_reviewed_at); }
  if (route.publish_submission_revision !== undefined) { fields.push('publish_submission_revision = ?'); values.push(route.publish_submission_revision); }

  values.push(id);
  try {
    await db.runAsync(`UPDATE routes SET ${fields.join(', ')} WHERE id = ?`, values);
  } catch (error) {
    throw normalizeRoutePersistenceError(error);
  }
}

export async function deleteRoute(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM routes WHERE id = ?', [id]);
}

export async function setRoutePublishedState(input: {
  routeId: string;
  published?: boolean;
  publishedCatalogId?: string | null;
  publishedAt?: string | null;
  uploadedByName?: string | null;
  catalogRouteId?: string | null;
  catalogSource?: string | null;
  catalogRouteUpdatedAt?: string | null;
  publishSubmissionId?: string | null;
  publishSubmissionStatus?: ClimbingRoute['publish_submission_status'];
  publishSubmissionCreatedAt?: string | null;
  publishSubmissionUpdatedAt?: string | null;
  publishRejectedReason?: string | null;
  publishReviewOutcome?: ClimbingRoute['publish_review_outcome'];
  publishReviewComment?: string | null;
  publishReviewFieldCodes?: ClimbingRoute['publish_review_field_codes'];
  publishReviewedAt?: string | null;
  publishSubmissionRevision?: number | null;
}): Promise<void> {
  const db = await getDatabase();
  const fields: string[] = [];
  const values: Array<string | number | null> = [];

  if (Object.prototype.hasOwnProperty.call(input, 'published')) {
    fields.push('published_to_catalog = ?');
    values.push(input.published ? 1 : 0);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishedCatalogId')) {
    fields.push('published_catalog_id = ?');
    values.push(input.publishedCatalogId ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishedAt')) {
    fields.push('published_at = ?');
    values.push(input.publishedAt ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'uploadedByName')) {
    fields.push('uploaded_by_name = ?');
    values.push(input.uploadedByName ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'catalogRouteId')) {
    fields.push('catalog_route_id = ?');
    values.push(input.catalogRouteId ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'catalogSource')) {
    fields.push('catalog_source = ?');
    values.push(input.catalogSource ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'catalogRouteUpdatedAt')) {
    fields.push('catalog_route_updated_at = ?');
    values.push(input.catalogRouteUpdatedAt ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishSubmissionId')) {
    fields.push('publish_submission_id = ?');
    values.push(input.publishSubmissionId ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishSubmissionStatus')) {
    fields.push('publish_submission_status = ?');
    values.push(input.publishSubmissionStatus ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishSubmissionCreatedAt')) {
    fields.push('publish_submission_created_at = ?');
    values.push(input.publishSubmissionCreatedAt ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishSubmissionUpdatedAt')) {
    fields.push('publish_submission_updated_at = ?');
    values.push(input.publishSubmissionUpdatedAt ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishRejectedReason')) {
    fields.push('publish_rejected_reason = ?');
    values.push(input.publishRejectedReason ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishReviewOutcome')) {
    fields.push('publish_review_outcome = ?');
    values.push(input.publishReviewOutcome ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishReviewComment')) {
    fields.push('publish_review_comment = ?');
    values.push(input.publishReviewComment ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishReviewFieldCodes')) {
    fields.push('publish_review_field_codes = ?');
    values.push(stringifyJsonValue(input.publishReviewFieldCodes ?? null));
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishReviewedAt')) {
    fields.push('publish_reviewed_at = ?');
    values.push(input.publishReviewedAt ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'publishSubmissionRevision')) {
    fields.push('publish_submission_revision = ?');
    values.push(input.publishSubmissionRevision ?? null);
  }

  fields.push('synced = 0');
  values.push(input.routeId);
  await db.runAsync(`UPDATE routes SET ${fields.join(', ')} WHERE id = ?`, values);
}

function mapRow(row: any): ClimbingRoute {
  const routeStatus =
    row.route_status === 'wishlist' ||
    row.route_status === 'project' ||
    row.route_status === 'sent' ||
    row.route_status === 'retired'
      ? row.route_status
      : '';
  return {
    id: row.id,
    name: row.name,
    grade: row.grade,
    grade_system: row.grade_system,
    grade_index: row.grade_index ?? -1,
    type: row.type,
    description: row.description,
    rating: row.rating,
    latitude: row.latitude,
    longitude: row.longitude,
    area_id: row.area_id,
    crag_id: row.crag_id,
    sector_id: row.sector_id,
    photo_uri: row.photo_uri,
    rock_type: row.rock_type ?? '',
    indoor_color: row.indoor_color ?? '',
    author_name: row.author_name ?? '',
    uploaded_by_name: row.uploaded_by_name ?? '',
    route_date: row.route_date ?? '',
    route_status: routeStatus,
    favorite: row.favorite === 1,
    published_to_catalog: row.published_to_catalog === 1,
    published_catalog_id: row.published_catalog_id ?? null,
    published_at: row.published_at ?? null,
    catalog_route_id: row.catalog_route_id ?? null,
    catalog_source: row.catalog_source ?? null,
    catalog_route_updated_at: row.catalog_route_updated_at ?? null,
    publish_submission_id: row.publish_submission_id ?? null,
    publish_submission_status:
      row.publish_submission_status === 'pending' ||
      row.publish_submission_status === 'approved' ||
      row.publish_submission_status === 'changes_requested' ||
      row.publish_submission_status === 'rejected'
        ? row.publish_submission_status
        : null,
    publish_submission_created_at: row.publish_submission_created_at ?? null,
    publish_submission_updated_at: row.publish_submission_updated_at ?? null,
    publish_rejected_reason: row.publish_rejected_reason ?? null,
    publish_review_outcome:
      row.publish_review_outcome === 'approved' ||
      row.publish_review_outcome === 'merged_into_existing' ||
      row.publish_review_outcome === 'changes_requested' ||
      row.publish_review_outcome === 'duplicate_confirmed' ||
      row.publish_review_outcome === 'rejected_invalid' ||
      row.publish_review_outcome === 'rejected'
        ? row.publish_review_outcome
        : null,
    publish_review_comment: row.publish_review_comment ?? null,
    publish_review_field_codes: parseReviewFieldCodes(row.publish_review_field_codes),
    publish_reviewed_at: row.publish_reviewed_at ?? null,
    publish_submission_revision:
      typeof row.publish_submission_revision === 'number'
        ? row.publish_submission_revision
        : row.publish_submission_revision === null || row.publish_submission_revision === undefined
          ? null
          : Number(row.publish_submission_revision),
    last_ascent_date: row.last_ascent_date ?? null,
    ascent_count: row.ascent_count ?? 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
    synced: row.synced === 1,
  };
}

async function assertRouteNameUnique(
  db: Awaited<ReturnType<typeof getDatabase>>,
  route: RouteNameUniquenessInput,
  excludeRouteId?: string
): Promise<void> {
  const params = buildRouteNameUniquenessParams(route);
  const existing = await db.getFirstAsync<{ id: string }>(
    `SELECT id
       FROM routes
      WHERE ${getRouteNameUniquenessWhereSql()}
        ${excludeRouteId ? 'AND id <> ?' : ''}
      LIMIT 1`,
    excludeRouteId ? [...params, excludeRouteId] : params
  );

  if (existing) {
    throw new Error(DUPLICATE_ROUTE_NAME_MESSAGE);
  }
}

function normalizeRoutePersistenceError(error: unknown): Error {
  if (isDuplicateRouteNameError(error)) {
    return new Error(DUPLICATE_ROUTE_NAME_MESSAGE);
  }

  return error instanceof Error ? error : new Error(String(error));
}

function parseReviewFieldCodes(value: unknown): ClimbingRoute['publish_review_field_codes'] {
  if (!value) {
    return null;
  }

  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function stringifyJsonValue(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return JSON.stringify(value);
}
