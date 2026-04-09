const path = require('node:path');
const { query, withTransaction } = require('./db');
const {
  buildCatalogSelectQuery,
  cleanupCatalogOrphans,
  mapCatalogRow,
  upsertCatalogEntry,
} = require('./catalog-model');

const CATALOG_FILE_PATH =
  process.env.SYNC_SERVER_LEGACY_CATALOG_PATH || path.join(__dirname, 'public-route-library.json');

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

async function getPublicRouteCatalog(queryText = '') {
  const items = await listCatalogRoutes();
  return cloneValue(filterCatalogItems(items, queryText));
}

async function listCatalogRoutes() {
  const result = await query(`${buildCatalogSelectQuery('ORDER BY route.updated_at DESC, route.id ASC')}`);
  return result.rows.map(mapCatalogRow);
}

async function getCatalogRoute(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new ErrorWithStatus('Catalog route id must be a non-empty string.');
  }

  const result = await query(
    buildCatalogSelectQuery(`
      WHERE route.id = $1
      ORDER BY route.updated_at DESC, route.id ASC
    `),
    [id.trim()]
  );

  return result.rows[0] ? mapCatalogRow(result.rows[0]) : null;
}

async function upsertCatalogRoute(input, existingId = null) {
  return withTransaction(async (client) => {
    const normalizedExistingId = typeof existingId === 'string' && existingId.trim() ? existingId.trim() : null;
    const existingItem = normalizedExistingId ? await getCatalogRouteForClient(client, normalizedExistingId) : null;
    return upsertCatalogEntry(client, input, existingItem, normalizedExistingId);
  });
}

async function deleteCatalogRoute(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new ErrorWithStatus('Catalog route id must be a non-empty string.');
  }

  return withTransaction(async (client) => {
    const normalizedId = id.trim();
    const existingItem = await getCatalogRouteForClient(client, normalizedId);
    if (!existingItem) {
      throw new ErrorWithStatus(`Catalog route "${normalizedId}" was not found.`, 404);
    }

    await client.query(`DELETE FROM catalog_routes WHERE id = $1`, [normalizedId]);
    await cleanupCatalogOrphans(client, {
      areaIds: [existingItem.area?.id],
      cragIds: [existingItem.crag?.id],
      sectorIds: [existingItem.sector?.id],
    });

    return existingItem;
  });
}

async function getCatalogRouteForClient(client, id) {
  const result = await client.query(
    buildCatalogSelectQuery(`
      WHERE route.id = $1
      ORDER BY route.updated_at DESC, route.id ASC
    `),
    [id]
  );

  return result.rows[0] ? mapCatalogRow(result.rows[0]) : null;
}

function filterCatalogItems(items, queryText = '') {
  const needle = queryText.trim().toLowerCase();

  if (!needle) {
    return items;
  }

  return items.filter((item) => {
    const haystack = [
      item.id,
      item.route?.name,
      item.route?.grade,
      item.route?.description,
      item.area?.name,
      item.crag?.name,
      item.sector?.name,
      item.source,
      item.route?.indoor_color,
      item.route?.rock_type,
    ]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(' ')
      .toLowerCase();

    return haystack.includes(needle);
  });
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
  deleteCatalogRoute,
  getCatalogRoute,
  getPublicRouteCatalog,
  listCatalogRoutes,
  upsertCatalogRoute,
};
