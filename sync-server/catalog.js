const path = require('node:path');
const { query, withTransaction } = require('./db');
const {
  buildCatalogSelectQuery,
  cleanupCatalogOrphans,
  getCatalogRouteOwnerUserId,
  mapCatalogRow,
  upsertCatalogEntry,
} = require('./catalog-model');
const { listCatalogRouteVersions, recordCatalogRouteVersion } = require('./catalog-history');
const { setCatalogRouteUserRating } = require('./catalog-ratings');
const {
  clearCatalogRouteValidation,
  setCatalogRouteValidation,
} = require('./catalog-validations');
const { createPendingCatalogSubmission } = require('./pending-submissions');
const { upsertRoutePublishState } = require('./store');
const { notifyNewRouteInWatchedArea } = require('./notification-events');

const CATALOG_FILE_PATH =
  process.env.SYNC_SERVER_LEGACY_CATALOG_PATH || path.join(__dirname, 'public-route-library.json');
const ROUTE_TYPES = new Set(['boulder', 'sport', 'trad', 'indoor']);
const GRADE_SYSTEMS = new Set(['UIAA', 'French', 'V-scale', 'Česká']);

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Stránkování katalogu.
 *
 * Bez limitu vrací celý filtrovaný katalog - tak to volá mobil, který si
 * data drží offline a potřebuje je všechna. Veřejný web si naopak říká po
 * stránkách, protože na pomalém připojení nemá smysl tahat tisíce cest kvůli
 * první obrazovce. Strop je tu proto, aby se dotazem `?limit=999999` nedal
 * server vytížit.
 */
const MAX_CATALOG_PAGE_SIZE = 200;

function normalizePagination({ limit, offset } = {}) {
  const parsedLimit = Number.parseInt(limit, 10);
  const parsedOffset = Number.parseInt(offset, 10);
  return {
    limit:
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, MAX_CATALOG_PAGE_SIZE)
        : null,
    offset: Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0,
  };
}

async function getPublicRouteCatalog(filters = {}, options = {}) {
  const normalizedFilters = normalizeCatalogFilters(filters);
  if (normalizedFilters.scope === 'watchlist') {
    normalizedFilters.userIdForWatchlist =
      typeof options.userId === 'string' && options.userId.trim() ? options.userId.trim().toLowerCase() : '';
  }
  const { whereClause, params } = buildCatalogFilterQuery(normalizedFilters);
  const userIdParam =
    typeof options.userId === 'string' && options.userId.trim() ? `$${params.push(options.userId.trim().toLowerCase())}` : null;

  const { limit, offset } = normalizePagination(filters);
  let pageClause = '';
  if (limit !== null) {
    pageClause = ` LIMIT $${params.push(limit)} OFFSET $${params.push(offset)}`;
  }

  const result = await query(
    `${buildCatalogSelectQuery(`
      ${whereClause}
      ORDER BY
        LOWER(COALESCE(area.name, 'bez oblasti')) ASC,
        LOWER(COALESCE(crag.name, '')) ASC,
        LOWER(COALESCE(sector.name, '')) ASC,
        LOWER(COALESCE(route.name, route.id)) ASC
    `, { myRatingParam: userIdParam })}${pageClause}`,
    params
  );
  return cloneValue(result.rows.map(mapCatalogRow));
}

/**
 * Kolik cest filtru odpovídá celkem. Potřebuje to stránkování na webu, aby
 * šlo říct „1-50 z 198" a nabídnout další stránku.
 */
async function countPublicRouteCatalog(filters = {}, options = {}) {
  const normalizedFilters = normalizeCatalogFilters(filters);
  if (normalizedFilters.scope === 'watchlist') {
    normalizedFilters.userIdForWatchlist =
      typeof options.userId === 'string' && options.userId.trim() ? options.userId.trim().toLowerCase() : '';
  }
  const { whereClause, params } = buildCatalogFilterQuery(normalizedFilters);
  const result = await query(
    `
      SELECT COUNT(*)::INTEGER AS total
      FROM catalog_routes route
      INNER JOIN catalog_areas area ON area.id = route.area_id
      LEFT JOIN catalog_crags crag ON crag.id = route.crag_id
      LEFT JOIN catalog_sectors sector ON sector.id = route.sector_id
      ${whereClause}
    `,
    params
  );
  return Number(result.rows[0]?.total || 0);
}

async function listCatalogRoutes() {
  const result = await query(
    `${buildCatalogSelectQuery(`
      ORDER BY
        LOWER(COALESCE(area.name, 'bez oblasti')) ASC,
        LOWER(COALESCE(crag.name, '')) ASC,
        LOWER(COALESCE(sector.name, '')) ASC,
        LOWER(COALESCE(route.name, route.id)) ASC
    `)}`
  );
  return result.rows.map(mapCatalogRow);
}

async function getCatalogRoute(id, options = {}) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new ErrorWithStatus('Catalog route id must be a non-empty string.');
  }

  const params = [id.trim()];
  const userIdParam =
    typeof options.userId === 'string' && options.userId.trim() ? `$${params.push(options.userId.trim().toLowerCase())}` : null;
  const result = await query(
    buildCatalogSelectQuery(`
      WHERE route.id = $1
      ORDER BY route.updated_at DESC, route.id ASC
    `, { myRatingParam: userIdParam }),
    params
  );

  return result.rows[0] ? mapCatalogRow(result.rows[0]) : null;
}

async function getCatalogRouteHistory(id, { limit = 20, client = null } = {}) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new ErrorWithStatus('Catalog route id must be a non-empty string.');
  }

  const executor = client || { query };
  const rows = await listCatalogRouteVersions(executor, id.trim(), { limit });
  return Promise.all(rows.map((row) => mapCatalogVersionRow(executor, row)));
}

async function upsertCatalogRoute(input, existingId = null) {
  return withTransaction(async (client) => {
    const normalizedExistingId = typeof existingId === 'string' && existingId.trim() ? existingId.trim() : null;
    const existingItem = normalizedExistingId ? await getCatalogRouteForClient(client, normalizedExistingId) : null;
    return upsertCatalogEntry(client, input, existingItem, normalizedExistingId);
  });
}

async function publishCatalogRoute(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ErrorWithStatus('Publish body must be an object.');
  }

  const userId =
    typeof input.userId === 'string' && input.userId.trim() ? input.userId.trim().toLowerCase() : null;
  const username =
    typeof input.username === 'string' && input.username.trim() ? input.username.trim() : null;
  const email =
    typeof input.email === 'string' && input.email.trim() ? input.email.trim().toLowerCase() : null;
  const item = input.item;

  if (!userId || !username || !email) {
    throw new ErrorWithStatus('Publikace vyžaduje userId, username a email.', 400);
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new ErrorWithStatus('Publikace vyžaduje route bundle v poli "item".', 400);
  }
  if (!item.route || typeof item.route !== 'object' || Array.isArray(item.route)) {
    throw new ErrorWithStatus('Publikace vyžaduje objekt "route".', 400);
  }
  if (!item.area || typeof item.area !== 'object' || Array.isArray(item.area)) {
    throw new ErrorWithStatus('Publikace vyžaduje objekt "area".', 400);
  }
  if (typeof item.route.id !== 'string' || !item.route.id.trim()) {
    throw new ErrorWithStatus('Publikovaná cesta musí mít route.id.', 400);
  }

  const targetCatalogId =
    typeof input.targetCatalogId === 'string' && input.targetCatalogId.trim()
      ? input.targetCatalogId.trim()
      : null;
  const publishedId = targetCatalogId || buildPublishedCatalogId(item.route.id);
  const payload = {
    ...sanitizeBundle({
      ...item,
      route: {
        ...item.route,
        uploaded_by_name: username,
      },
    }),
    id: publishedId,
    source: typeof item.source === 'string' && item.source.trim() ? item.source.trim() : 'ClimbApp',
    source_url: item.source_url || '',
  };

  const verificationStatus = await getUserVerificationStatus(userId);
  if (verificationStatus !== 'verified') {
    const submission = await createPendingCatalogSubmission({
      userId,
      username,
      email,
      targetCatalogId,
      item,
    });
    return {
      mode: 'pending_review',
      submission,
    };
  }

  return withTransaction(async (client) => {
    if (targetCatalogId) {
      const targetItem = await getCatalogRouteForClient(client, targetCatalogId);
      if (!targetItem) {
        throw new ErrorWithStatus(`Cílová katalogová cesta "${targetCatalogId}" nebyla nalezena.`, 404);
      }
      const targetOwnerUserId = await getCatalogRouteOwnerUserId(client, targetCatalogId);
      if (targetOwnerUserId && targetOwnerUserId !== userId) {
        throw new ErrorWithStatus('Tenhle veřejný záznam patří jinému účtu a může ho upravit jen jeho autor.', 403);
      }
    }
    const existingItem = await getCatalogRouteForClient(client, publishedId);
    const existingOwnerUserId = await getCatalogRouteOwnerUserId(client, publishedId);
    if (existingOwnerUserId && existingOwnerUserId !== userId) {
      throw new ErrorWithStatus('Tenhle veřejný záznam patří jinému účtu a může ho upravit jen jeho autor.', 403);
    }
    const publishedItem = await upsertCatalogEntry(
      client,
      {
        ...payload,
        owner_user_id: userId,
        version_actor_user_id: userId,
        version_source_kind: 'direct_publish',
      },
      existingItem,
      publishedId
    );
    if (typeof payload.route?.rating === 'number' && payload.route.rating >= 1 && payload.route.rating <= 5) {
      await setCatalogRouteUserRating(client, {
        catalogRouteId: publishedItem.id,
        userId,
        rating: payload.route.rating,
      });
    }
    await upsertRoutePublishState(client, {
      userId,
      routeId: payload.route.id,
      bundle: payload,
      published: true,
      publishedCatalogId: publishedItem.id,
      publishedAt: publishedItem.route.updated_at,
      uploadedByName: publishedItem.route.uploaded_by_name || username,
      catalogRouteId: publishedItem.id,
      catalogSource: publishedItem.source || 'ClimbApp',
      catalogRouteUpdatedAt: publishedItem.route.updated_at,
      publishSubmissionId: null,
      publishSubmissionStatus: null,
      publishSubmissionCreatedAt: null,
      publishSubmissionUpdatedAt: null,
      publishRejectedReason: null,
    });

    // Notify watchers of the area about new route (only for new routes, not updates)
    if (!existingItem && publishedItem.area?.id) {
      try {
        await notifyNewRouteInWatchedArea({
          areaId: publishedItem.area.id,
          areaName: publishedItem.area.name || 'Neznámá oblast',
          cragId: publishedItem.crag?.id || null,
          sectorId: publishedItem.sector?.id || null,
          catalogRouteId: publishedItem.id,
          routeName: publishedItem.route?.name || 'Neznámá cesta',
        });
      } catch (notificationError) {
        console.error('[catalog] failed to send new route notification:', notificationError.message);
      }
    }

    return {
      mode: 'published',
      item: publishedItem,
    };
  });
}

async function deleteCatalogRoute(id, options = {}) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new ErrorWithStatus('Catalog route id must be a non-empty string.');
  }

  return withTransaction(async (client) => {
    const normalizedId = id.trim();
    const existingItem = await getCatalogRouteForClient(client, normalizedId);
    if (!existingItem) {
      throw new ErrorWithStatus(`Catalog route "${normalizedId}" was not found.`, 404);
    }

    await recordCatalogRouteVersion(client, {
      routeId: existingItem.id,
      snapshot: existingItem,
      previousSnapshot: existingItem,
      action: 'deleted',
      actorAdminId: typeof options.actorAdminId === 'string' ? options.actorAdminId : null,
      sourceKind: typeof options.sourceKind === 'string' ? options.sourceKind : 'admin_delete',
      sourceReason: typeof options.reason === 'string' ? options.reason : null,
      createdAt: new Date().toISOString(),
    });

    await client.query(`DELETE FROM catalog_routes WHERE id = $1`, [normalizedId]);
    await cleanupCatalogOrphans(client, {
      areaIds: [existingItem.area?.id],
      cragIds: [existingItem.crag?.id],
      sectorIds: [existingItem.sector?.id],
    });

    return existingItem;
  });
}

async function rateCatalogRoute({ catalogRouteId, userId, rating }) {
  return withTransaction(async (client) => {
    await setCatalogRouteUserRating(client, {
      catalogRouteId,
      userId,
      rating,
    });
    return getCatalogRouteForClient(client, catalogRouteId, { userId });
  });
}

/**
 * O6: uloží komunitní signál a vrátí celý aktualizovaný bundle, aby si mobil
 * mohl přepsat detail jednou odpovědí (stejně jako u hodnocení).
 */
async function submitCatalogRouteValidationVote({ catalogRouteId, userId, signal, verdict, note }) {
  return withTransaction(async (client) => {
    await setCatalogRouteValidation(client, {
      catalogRouteId,
      userId,
      signal,
      verdict,
      note,
    });
    return getCatalogRouteForClient(client, catalogRouteId, { userId });
  });
}

/** O6: odebere vlastní signál uživatele a vrátí aktualizovaný bundle. */
async function withdrawCatalogRouteValidationVote({ catalogRouteId, userId, signal }) {
  return withTransaction(async (client) => {
    await clearCatalogRouteValidation(client, {
      catalogRouteId,
      userId,
      signal,
    });
    return getCatalogRouteForClient(client, catalogRouteId, { userId });
  });
}

async function getCatalogRouteForClient(client, id, options = {}) {
  const params = [id];
  const userIdParam =
    typeof options.userId === 'string' && options.userId.trim() ? `$${params.push(options.userId.trim().toLowerCase())}` : null;
  const result = await client.query(
    buildCatalogSelectQuery(`
      WHERE route.id = $1
      ORDER BY route.updated_at DESC, route.id ASC
    `, { myRatingParam: userIdParam }),
    params
  );

  return result.rows[0] ? mapCatalogRow(result.rows[0]) : null;
}

function normalizeCatalogFilters(input = {}) {
  const queryText =
    typeof input.queryText === 'string'
      ? input.queryText.trim()
      : typeof input.q === 'string'
        ? input.q.trim()
        : '';
  const type =
    typeof input.type === 'string' && ROUTE_TYPES.has(input.type.trim())
      ? input.type.trim()
      : null;
  const gradeSystem =
    typeof input.gradeSystem === 'string' && GRADE_SYSTEMS.has(input.gradeSystem.trim())
      ? input.gradeSystem.trim()
      : typeof input.grade_system === 'string' && GRADE_SYSTEMS.has(input.grade_system.trim())
        ? input.grade_system.trim()
        : null;
  const scope =
    typeof input.scope === 'string' && input.scope.trim().toLowerCase() === 'watchlist'
      ? 'watchlist'
      : 'all';

  return {
    queryText,
    type,
    gradeSystem,
    scope,
    // Offline balíček i kontextové UI potřebují jen jednu oblast, ne celý
    // katalog. Přijímá se seznam, aby šlo stáhnout víc oblastí jedním dotazem.
    areaIds: parseIdList(input.areaIds ?? input.area_ids),
    hasDescription: parseOptionalBoolean(input.hasDescription ?? input.has_description),
    minGradeIndex: parseOptionalInteger(input.minGradeIndex ?? input.min_grade_index),
    maxGradeIndex: parseOptionalInteger(input.maxGradeIndex ?? input.max_grade_index),
  };
}

/** Seznam ID z pole nebo z hodnoty oddělené čárkami. */
function parseIdList(value) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];

  const ids = raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  return [...new Set(ids)].slice(0, 50);
}

function buildCatalogFilterQuery(filters) {
  const clauses = [];
  const params = [];
  const nextParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (Array.isArray(filters.areaIds) && filters.areaIds.length > 0) {
    const placeholders = filters.areaIds.map((areaId) => nextParam(areaId));
    clauses.push(`route.area_id IN (${placeholders.join(', ')})`);
  }

  if (filters.queryText) {
    const searchParam = nextParam(`%${filters.queryText}%`);
    clauses.push(`(
      route.id ILIKE ${searchParam}
      OR route.route_id ILIKE ${searchParam}
      OR COALESCE(route.name, '') ILIKE ${searchParam}
      OR COALESCE(route.grade, '') ILIKE ${searchParam}
      OR COALESCE(route.description, '') ILIKE ${searchParam}
      OR COALESCE(area.name, '') ILIKE ${searchParam}
      OR COALESCE(crag.name, '') ILIKE ${searchParam}
      OR COALESCE(sector.name, '') ILIKE ${searchParam}
      OR COALESCE(route.source, '') ILIKE ${searchParam}
      OR COALESCE(route.indoor_color, '') ILIKE ${searchParam}
      OR COALESCE(route.rock_type, '') ILIKE ${searchParam}
      OR COALESCE(route.author_name, '') ILIKE ${searchParam}
      OR COALESCE(route.uploaded_by_name, '') ILIKE ${searchParam}
    )`);
  }

  if (filters.type) {
    const typeParam = nextParam(filters.type);
    clauses.push(`route.type = ${typeParam}`);
  }

  if (filters.gradeSystem) {
    const gradeSystemParam = nextParam(filters.gradeSystem);
    clauses.push(`route.grade_system = ${gradeSystemParam}`);
  }

  if (filters.hasDescription === true) {
    clauses.push(`NULLIF(BTRIM(COALESCE(route.description, '')), '') IS NOT NULL`);
  } else if (filters.hasDescription === false) {
    clauses.push(`NULLIF(BTRIM(COALESCE(route.description, '')), '') IS NULL`);
  }

  if (typeof filters.minGradeIndex === 'number') {
    const minGradeParam = nextParam(filters.minGradeIndex);
    clauses.push(`route.grade_index IS NOT NULL AND route.grade_index >= ${minGradeParam}`);
  }

  if (typeof filters.maxGradeIndex === 'number') {
    const maxGradeParam = nextParam(filters.maxGradeIndex);
    clauses.push(`route.grade_index IS NOT NULL AND route.grade_index <= ${maxGradeParam}`);
  }
  if (filters.scope === 'watchlist' && typeof filters.userIdForWatchlist === 'string' && filters.userIdForWatchlist) {
    const watchlistUserParam = nextParam(filters.userIdForWatchlist);
    clauses.push(`
      route.area_id IN (
        SELECT watched.area_id
        FROM app_user_watched_areas watched
        WHERE watched.user_id = ${watchlistUserParam}
      )
    `);
  }

  return {
    whereClause: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

function parseOptionalBoolean(value) {
  if (value === true || value === 'true' || value === '1' || value === 1) {
    return true;
  }
  if (value === false || value === 'false' || value === '0' || value === 0) {
    return false;
  }
  return null;
}

function parseOptionalInteger(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function sanitizeBundle(item) {
  const now = new Date().toISOString();
  return {
    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '',
    source: typeof item.source === 'string' ? item.source : '',
    source_url: typeof item.source_url === 'string' ? item.source_url : '',
    area: {
      ...item.area,
      favorite: false,
      preview_uri: keepRemoteUri(item.area?.preview_uri),
      created_at: item.area?.created_at || now,
      updated_at: item.area?.updated_at || now,
      synced: true,
    },
    crag:
      item.crag && typeof item.crag === 'object' && !Array.isArray(item.crag)
        ? {
            ...item.crag,
            created_at: item.crag?.created_at || now,
            updated_at: item.crag?.updated_at || now,
            synced: true,
          }
        : null,
    sector:
      item.sector && typeof item.sector === 'object' && !Array.isArray(item.sector)
        ? {
            ...item.sector,
            created_at: item.sector?.created_at || now,
            updated_at: item.sector?.updated_at || now,
            synced: true,
          }
        : null,
    route: {
      ...item.route,
      photo_uri: keepRemoteUri(item.route?.photo_uri),
      route_status: typeof item.route?.route_status === 'string' ? item.route.route_status : '',
      favorite: false,
      last_ascent_date: null,
      ascent_count: 0,
      created_at: item.route?.created_at || now,
      updated_at: now,
      synced: true,
    },
  };
}

function keepRemoteUri(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? value.trim() : null;
}

function buildPublishedCatalogId(routeId) {
  return `published-${routeId.trim()}`;
}

async function mapCatalogVersionRow(executor, row) {
  const [adminUser, appUser] = await Promise.all([
    row.actor_admin_id ? getAdminUserSummary(executor, row.actor_admin_id) : Promise.resolve(null),
    row.actor_user_id ? getAppUserSummary(executor, row.actor_user_id) : Promise.resolve(null),
  ]);

  return {
    id: row.id,
    catalogRouteId: row.catalog_route_id,
    versionNumber: Number(row.version_number || 1),
    action: row.action || 'updated',
    snapshot: row.snapshot_json || null,
    diff: Array.isArray(row.diff_json) ? row.diff_json : [],
    actorAdminId: row.actor_admin_id || null,
    actorAdminName: adminUser?.name || null,
    actorUserId: row.actor_user_id || null,
    actorUsername: appUser?.username || null,
    sourceKind: row.source_kind || null,
    sourceSubmissionId: row.source_submission_id || null,
    sourceReviewId: row.source_review_id || null,
    sourceReason: row.source_reason || null,
    createdAt: toIsoString(row.created_at),
  };
}

async function getAdminUserSummary(executor, adminId) {
  const result = await executor.query(
    `
      SELECT id, name
      FROM admin_users
      WHERE id = $1
      LIMIT 1
    `,
    [adminId]
  );

  return result.rows[0] || null;
}

async function getAppUserSummary(executor, userId) {
  const result = await executor.query(
    `
      SELECT user_id, username
      FROM app_users
      WHERE user_id = $1
      LIMIT 1
    `,
    [userId]
  );

  return result.rows[0] || null;
}

function toIsoString(value) {
  if (!value) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

async function getUserVerificationStatus(userId) {
  const result = await query(
    `
      SELECT verification_status
      FROM app_users
      WHERE user_id = $1
      LIMIT 1
    `,
    [userId]
  );

  return result.rows[0]?.verification_status === 'verified' ? 'verified' : 'unverified';
}

class ErrorWithStatus extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogRequestError';
    this.statusCode = statusCode;
  }
}

module.exports = {
  CATALOG_FILE_PATH,
  MAX_CATALOG_PAGE_SIZE,
  countPublicRouteCatalog,
  deleteCatalogRoute,
  getCatalogRoute,
  getCatalogRouteHistory,
  getPublicRouteCatalog,
  listCatalogRoutes,
  publishCatalogRoute,
  rateCatalogRoute,
  submitCatalogRouteValidationVote,
  upsertCatalogRoute,
  withdrawCatalogRouteValidationVote,
};
