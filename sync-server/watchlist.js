const { query } = require('./db');
const { createId } = require('./auth-crypto');

const WATCHLIST_ENTITY_TYPES = ['area', 'crag', 'sector', 'route'];

class WatchlistError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'WatchlistError';
    this.statusCode = statusCode;
  }
}

async function listWatchlistItems(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT id, user_id, entity_type, entity_id, created_at
      FROM watchlist_items
      WHERE user_id = $1
      ORDER BY created_at DESC
    `,
    [normalizedUserId]
  );
  return result.rows.map(mapWatchlistRow);
}

async function listWatchlistItemsByType(userId, entityType) {
  const normalizedUserId = normalizeUserId(userId);
  validateEntityType(entityType);

  const result = await query(
    `
      SELECT id, user_id, entity_type, entity_id, created_at
      FROM watchlist_items
      WHERE user_id = $1 AND entity_type = $2
      ORDER BY created_at DESC
    `,
    [normalizedUserId, entityType]
  );
  return result.rows.map(mapWatchlistRow);
}

async function addToWatchlist({ userId, entityType, entityId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedEntityId = normalizeEntityId(entityId);
  validateEntityType(entityType);
  await ensureEntityExists(entityType, normalizedEntityId);

  const id = createId('wl');
  const result = await query(
    `
      INSERT INTO watchlist_items (id, user_id, entity_type, entity_id, created_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (user_id, entity_type, entity_id) DO UPDATE SET id = watchlist_items.id
      RETURNING id, user_id, entity_type, entity_id, created_at
    `,
    [id, normalizedUserId, entityType, normalizedEntityId]
  );

  return mapWatchlistRow(result.rows[0]);
}

async function removeFromWatchlist({ userId, entityType, entityId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedEntityId = normalizeEntityId(entityId);
  validateEntityType(entityType);

  const result = await query(
    `
      DELETE FROM watchlist_items
      WHERE user_id = $1 AND entity_type = $2 AND entity_id = $3
      RETURNING id
    `,
    [normalizedUserId, entityType, normalizedEntityId]
  );

  return { removed: result.rowCount > 0 };
}

async function isWatching(userId, entityType, entityId) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedEntityId = normalizeEntityId(entityId);
  validateEntityType(entityType);

  const result = await query(
    `
      SELECT 1 FROM watchlist_items
      WHERE user_id = $1 AND entity_type = $2 AND entity_id = $3
      LIMIT 1
    `,
    [normalizedUserId, entityType, normalizedEntityId]
  );

  return result.rowCount > 0;
}

async function getWatchlistFeed(userId, options = {}) {
  const { limit = 50, since = null } = options;
  const normalizedUserId = normalizeUserId(userId);

  let sql = `
    WITH watched_areas AS (
      SELECT entity_id FROM watchlist_items WHERE user_id = $1 AND entity_type = 'area'
      UNION
      SELECT area_id FROM app_user_watched_areas WHERE user_id = $1
    ),
    watched_crags AS (
      SELECT entity_id FROM watchlist_items WHERE user_id = $1 AND entity_type = 'crag'
    ),
    watched_sectors AS (
      SELECT entity_id FROM watchlist_items WHERE user_id = $1 AND entity_type = 'sector'
    ),
    watched_routes AS (
      SELECT entity_id FROM watchlist_items WHERE user_id = $1 AND entity_type = 'route'
    )
    SELECT
      v.id,
      v.catalog_route_id,
      v.version_number,
      v.action,
      v.created_at,
      r.name AS route_name,
      a.name AS area_name,
      a.id AS area_id
    FROM catalog_route_versions v
    INNER JOIN catalog_routes r ON r.id = v.catalog_route_id
    INNER JOIN catalog_areas a ON a.id = r.area_id
    WHERE (
      r.area_id IN (SELECT entity_id FROM watched_areas)
      OR r.crag_id IN (SELECT entity_id FROM watched_crags)
      OR r.sector_id IN (SELECT entity_id FROM watched_sectors)
      OR r.id IN (SELECT entity_id FROM watched_routes)
    )
  `;

  const params = [normalizedUserId];
  let paramIndex = 2;

  if (since) {
    sql += ` AND v.created_at > $${paramIndex}`;
    params.push(since);
    paramIndex++;
  }

  sql += ` ORDER BY v.created_at DESC LIMIT $${paramIndex}`;
  params.push(limit);

  const result = await query(sql, params);

  return result.rows.map((row) => ({
    id: row.id,
    catalogRouteId: row.catalog_route_id,
    versionNumber: row.version_number,
    action: row.action,
    routeName: row.route_name,
    areaName: row.area_name,
    areaId: row.area_id,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  }));
}

async function ensureEntityExists(entityType, entityId) {
  let tableName;
  let idColumn = 'id';

  switch (entityType) {
    case 'area':
      tableName = 'catalog_areas';
      break;
    case 'crag':
      tableName = 'catalog_crags';
      break;
    case 'sector':
      tableName = 'catalog_sectors';
      break;
    case 'route':
      tableName = 'catalog_routes';
      break;
    default:
      throw new WatchlistError(`Neplatný typ entity: ${entityType}`);
  }

  const result = await query(
    `SELECT ${idColumn} FROM ${tableName} WHERE ${idColumn} = $1 LIMIT 1`,
    [entityId]
  );

  if (result.rowCount === 0) {
    const typeLabels = {
      area: 'Oblast',
      crag: 'Skála',
      sector: 'Sektor',
      route: 'Cesta',
    };
    throw new WatchlistError(`${typeLabels[entityType]} "${entityId}" nebyla nalezena.`, 404);
  }
}

function validateEntityType(entityType) {
  if (!WATCHLIST_ENTITY_TYPES.includes(entityType)) {
    throw new WatchlistError(`Neplatný typ entity: ${entityType}. Povolené: ${WATCHLIST_ENTITY_TYPES.join(', ')}`);
  }
}

function mapWatchlistRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  };
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new WatchlistError('Chybí userId.', 400);
  }
  return normalized;
}

function normalizeEntityId(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    throw new WatchlistError('Chybí entityId.', 400);
  }
  return normalized;
}

module.exports = {
  WATCHLIST_ENTITY_TYPES,
  WatchlistError,
  addToWatchlist,
  getWatchlistFeed,
  isWatching,
  listWatchlistItems,
  listWatchlistItemsByType,
  removeFromWatchlist,
};
