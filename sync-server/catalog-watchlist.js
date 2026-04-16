const { query } = require('./db');

async function listCatalogAreas() {
  const result = await query(
    `
      SELECT
        area.id,
        area.name,
        area.type,
        COUNT(route.id)::INTEGER AS route_count
      FROM catalog_areas area
      INNER JOIN catalog_routes route ON route.area_id = area.id
      GROUP BY area.id, area.name, area.type
      ORDER BY
        LOWER(area.name) ASC,
        area.id ASC
    `
  );

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name || '',
    type: row.type || '',
    routeCount: Number(row.route_count || 0),
  }));
}

async function listUserWatchedAreaIds(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT area_id
      FROM app_user_watched_areas
      WHERE user_id = $1
      ORDER BY created_at ASC, area_id ASC
    `,
    [normalizedUserId]
  );
  return result.rows.map((row) => row.area_id);
}

async function watchCatalogArea({ userId, areaId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedAreaId = normalizeAreaId(areaId);
  await ensureCatalogAreaExists(normalizedAreaId);
  await query(
    `
      INSERT INTO app_user_watched_areas (user_id, area_id, created_at)
      VALUES ($1, $2, NOW())
      ON CONFLICT (user_id, area_id) DO NOTHING
    `,
    [normalizedUserId, normalizedAreaId]
  );
  return {
    userId: normalizedUserId,
    areaId: normalizedAreaId,
    watched: true,
  };
}

async function unwatchCatalogArea({ userId, areaId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedAreaId = normalizeAreaId(areaId);
  await query(
    `
      DELETE FROM app_user_watched_areas
      WHERE user_id = $1 AND area_id = $2
    `,
    [normalizedUserId, normalizedAreaId]
  );
  return {
    userId: normalizedUserId,
    areaId: normalizedAreaId,
    watched: false,
  };
}

async function ensureCatalogAreaExists(areaId) {
  const result = await query(
    `
      SELECT id
      FROM catalog_areas
      WHERE id = $1
      LIMIT 1
    `,
    [areaId]
  );
  if (result.rowCount === 0) {
    throw new CatalogWatchlistError(`Oblast "${areaId}" nebyla nalezena.`, 404);
  }
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new CatalogWatchlistError('Chybí userId.', 400);
  }
  return normalized;
}

function normalizeAreaId(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    throw new CatalogWatchlistError('Chybí areaId.', 400);
  }
  return normalized;
}

class CatalogWatchlistError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogWatchlistError';
    this.statusCode = statusCode;
  }
}

module.exports = {
  CatalogWatchlistError,
  listCatalogAreas,
  listUserWatchedAreaIds,
  watchCatalogArea,
  unwatchCatalogArea,
};
