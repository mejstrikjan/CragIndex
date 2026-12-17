import { getDatabase } from './database';
import { Area } from '../types';
import { buildRouteInAreaPredicate, ROUTE_ASCENT_STATS_JOIN } from './routeRepository';
import { queueDeletions, touchForSync } from './syncDeletions';
import { queueAreaForPublish, unqueueAreaForPublish } from './preferencesRepository';

// Cesty se k oblasti připojují podmínkou „cesta patří do oblasti" vztaženou
// k `areas.id` místo parametru - díky tomu vyjdou počty pro všechny oblasti
// jedním průchodem. COUNT(routes.id) kvůli LEFT JOINu: oblast bez cest má
// jeden řádek s NULL a COUNT(*) by z ní udělal jedničku.
const AREA_OVERVIEW_SELECT = `
  SELECT areas.id, areas.name, areas.type, areas.favorite, areas.preview_uri,
         areas.latitude, areas.longitude, areas.created_at, areas.updated_at, areas.synced,
         COUNT(routes.id) AS route_count,
         COALESCE(SUM(CASE WHEN COALESCE(route_stats.ascent_count, 0) > 0 THEN 1 ELSE 0 END), 0) AS climbed_count,
         (
           SELECT COUNT(*)
             FROM sectors
            WHERE sectors.area_id = areas.id
               OR sectors.crag_id IN (SELECT crags.id FROM crags WHERE crags.area_id = areas.id)
         ) AS sector_count
    FROM areas
    LEFT JOIN routes ON ${buildRouteInAreaPredicate('areas.id')}
    ${ROUTE_ASCENT_STATS_JOIN}
`;

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function getAllAreas(): Promise<Area[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM areas ORDER BY favorite DESC, name ASC');
  return rows.map(mapRow);
}

export async function getAreaById(id: string): Promise<Area | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>('SELECT * FROM areas WHERE id = ?', [id]);
  return row ? mapRow(row) : null;
}

/** Oblast s počty pro domovský seznam oblastí a hlavičku rozcestníku. */
export interface AreaOverviewEntry {
  area: Area;
  routeCount: number;
  climbedCount: number;
  sectorCount: number;
}

/**
 * Přehled všech oblastí s počty cest, vylezených cest a sektorů.
 *
 * Počítá se jedním dotazem v databázi - ne dotazem na každou oblast a ne
 * in-memory nad všemi cestami, jak to dělal MapScreen. Cesty i sektory se
 * berou tranzitivně (přes skály a sektory), stejně jako v rozcestníku, takže
 * číslo v seznamu sedí s tím, co uživatel uvidí po rozkliknutí oblasti.
 */
export async function getAreaOverviewList(): Promise<AreaOverviewEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `${AREA_OVERVIEW_SELECT}
     GROUP BY areas.id
     ORDER BY areas.favorite DESC, areas.name COLLATE NOCASE ASC`
  );
  return rows.map(mapOverviewRow);
}

/**
 * Přehled jedné oblasti pro hlavičku rozcestníku.
 *
 * Jde přes stejný dotaz jako getAreaOverviewList, aby se počty v hlavičce
 * nikdy nelišily od počtů v domovském seznamu.
 */
export async function getAreaOverview(areaId: string): Promise<AreaOverviewEntry | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `${AREA_OVERVIEW_SELECT}
     WHERE areas.id = ?
     GROUP BY areas.id`,
    [areaId]
  );
  return row ? mapOverviewRow(row) : null;
}

export async function insertArea(area: {
  name: string;
  type?: Area['type'];
  favorite?: boolean;
  preview_uri?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateId();
  const now = new Date().toISOString();
  const sanitizedName = sanitizeAreaName(area.name);
  await assertAreaNameAvailable(sanitizedName);
  await db.runAsync(
    'INSERT INTO areas (id, name, type, favorite, preview_uri, latitude, longitude, created_at, updated_at, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
    [id, sanitizedName, area.type ?? 'sport', area.favorite ? 1 : 0, area.preview_uri ?? null, area.latitude ?? null, area.longitude ?? null, now, now]
  );
  // Nová oblast jde do veřejného katalogu hned, i bez cest. Odešle ji
  // nejbližší synchronizace; fronta se nesmí stát důvodem, proč se oblast
  // neuloží.
  await queueAreaForPublish(id).catch(() => undefined);
  return id;
}

export async function updateArea(
  id: string,
  area: Partial<Pick<Area, 'name' | 'type' | 'favorite' | 'preview_uri' | 'latitude' | 'longitude'>>
): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const fields: string[] = ['updated_at = ?', 'synced = 0'];
  const values: Array<string | number | null> = [now];

  if (area.name !== undefined) {
    const sanitizedName = sanitizeAreaName(area.name);
    await assertAreaNameAvailable(sanitizedName, id);
    fields.push('name = ?');
    values.push(sanitizedName);
  }
  if (area.type !== undefined) {
    fields.push('type = ?');
    values.push(area.type);
  }
  if (area.favorite !== undefined) {
    fields.push('favorite = ?');
    values.push(area.favorite ? 1 : 0);
  }
  if (area.preview_uri !== undefined) {
    fields.push('preview_uri = ?');
    values.push(area.preview_uri);
  }
  if (area.latitude !== undefined) {
    fields.push('latitude = ?');
    values.push(area.latitude);
  }
  if (area.longitude !== undefined) {
    fields.push('longitude = ?');
    values.push(area.longitude);
  }

  values.push(id);
  await db.runAsync(`UPDATE areas SET ${fields.join(', ')} WHERE id = ?`, values);
}

export async function deleteArea(id: string): Promise<void> {
  const db = await getDatabase();
  const sectorsOfArea = `area_id = ? OR crag_id IN (SELECT id FROM crags WHERE area_id = ?)`;
  await db.withTransactionAsync(async () => {
    // Cestám a session v oblasti databáze odkaz jen vynuluje; server se to
    // musí dozvědět stejně jako samotné smazání.
    await touchForSync(
      db,
      'routes',
      `area_id = ?
         OR crag_id IN (SELECT id FROM crags WHERE area_id = ?)
         OR sector_id IN (SELECT id FROM sectors WHERE ${sectorsOfArea})`,
      [id, id, id, id]
    );
    await touchForSync(db, 'sessions', 'area_id = ?', [id]);
    await queueDeletions(db, 'sectors', sectorsOfArea, [id, id]);
    await queueDeletions(db, 'crags', 'area_id = ?', [id]);
    await queueDeletions(db, 'areas', 'id = ?', [id]);

    await db.runAsync(`DELETE FROM sectors WHERE ${sectorsOfArea}`, [id, id]);
    await db.runAsync('DELETE FROM crags WHERE area_id = ?', [id]);
    await db.runAsync('DELETE FROM areas WHERE id = ?', [id]);
  });
  await unqueueAreaForPublish(id).catch(() => undefined);
}

function mapRow(row: any): Area {
  const type = row.type === 'boulder' || row.type === 'trad' || row.type === 'indoor' ? row.type : 'sport';
  return {
    id: row.id,
    name: row.name,
    type,
    favorite: row.favorite === 1,
    preview_uri: row.preview_uri ?? null,
    latitude: row.latitude,
    longitude: row.longitude,
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
    synced: row.synced === 1,
  };
}

function mapOverviewRow(row: any): AreaOverviewEntry {
  return {
    area: mapRow(row),
    routeCount: row.route_count ?? 0,
    climbedCount: row.climbed_count ?? 0,
    sectorCount: row.sector_count ?? 0,
  };
}

function sanitizeAreaName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

async function assertAreaNameAvailable(name: string, excludeId?: string): Promise<void> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ id: string; name: string }>('SELECT id, name FROM areas');
  const normalizedCandidate = normalizeAreaName(name);
  const existing = rows.find(
    (row) => row.id !== excludeId && normalizeAreaName(row.name) === normalizedCandidate
  );

  if (existing) {
    throw new Error('Oblast s tímto názvem už existuje.');
  }
}

function normalizeAreaName(name: string): string {
  return sanitizeAreaName(name).toLocaleLowerCase('cs-CZ');
}

/**
 * Oblasti, jejichž ikona ještě není na serveru: v `preview_uri` mají obrázek
 * vložený přímo v databázi (`data:`) nebo cestu k souboru v telefonu.
 */
export async function getAreasWithLocalPreview(): Promise<Array<{ id: string; preview_uri: string }>> {
  const db = await getDatabase();
  return db.getAllAsync<{ id: string; preview_uri: string }>(
    `SELECT id, preview_uri FROM areas
      WHERE preview_uri IS NOT NULL AND preview_uri != ''
        AND preview_uri NOT LIKE 'http://%' AND preview_uri NOT LIKE 'https://%'`
  );
}

/**
 * Nahradí místní ikonu adresou na serveru. Podmínka na původní hodnotu hlídá,
 * aby se nepřepsala ikona, kterou uživatel mezitím změnil.
 */
export async function replaceAreaPreviewUri(
  id: string,
  previousUri: string,
  remoteUri: string
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE areas SET preview_uri = ?, updated_at = ?, synced = 0 WHERE id = ? AND preview_uri = ?',
    [remoteUri, new Date().toISOString(), id, previousUri]
  );
}
