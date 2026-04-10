const path = require('node:path');
const { query, withTransaction } = require('./db');
const {
  buildCatalogSelectQuery,
  cleanupCatalogOrphans,
  getCatalogRouteOwnerUserId,
  mapCatalogRow,
  upsertCatalogEntry,
} = require('./catalog-model');
const { createPendingCatalogSubmission } = require('./pending-submissions');
const { upsertRoutePublishState } = require('./store');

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
      },
      existingItem,
      publishedId
    );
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
    return {
      mode: 'published',
      item: publishedItem,
    };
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
      item.route?.author_name,
      item.route?.uploaded_by_name,
    ]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(' ')
      .toLowerCase();

    return haystack.includes(needle);
  });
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
      route_status: '',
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
  deleteCatalogRoute,
  getCatalogRoute,
  getPublicRouteCatalog,
  listCatalogRoutes,
  publishCatalogRoute,
  upsertCatalogRoute,
};
