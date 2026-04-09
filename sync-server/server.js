const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URL } = require('node:url');
const { DEFAULT_HOST, DEFAULT_PORT, DEFAULT_USER_ID, ENTITY_NAMES } = require('./contracts');
const {
  deleteCatalogRoute,
  getCatalogRoute,
  getPublicRouteCatalog,
  listCatalogRoutes,
  upsertCatalogRoute,
} = require('./catalog');
const {
  SyncRequestError,
  applyPushBatch,
  buildPullResponse,
  deleteAccountCascade,
  getAccount,
  listAccounts,
  readStoreSnapshot,
  upsertAccount,
} = require('./store');

const ADMIN_DIR = path.join(__dirname, 'admin');
const ADMIN_FILES = {
  '/admin': { filePath: path.join(ADMIN_DIR, 'index.html'), contentType: 'text/html; charset=utf-8' },
  '/admin/': { filePath: path.join(ADMIN_DIR, 'index.html'), contentType: 'text/html; charset=utf-8' },
  '/admin/app.js': { filePath: path.join(ADMIN_DIR, 'app.js'), contentType: 'application/javascript; charset=utf-8' },
  '/admin/styles.css': { filePath: path.join(ADMIN_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
};

const server = http.createServer(async (request, response) => {
  try {
    applyCorsHeaders(response);

    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);

    if (request.method === 'GET' && ADMIN_FILES[requestUrl.pathname]) {
      await sendStaticFile(response, ADMIN_FILES[requestUrl.pathname]);
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/health') {
      const store = await readStoreSnapshot();
      const accounts = await listAccounts();
      const catalogItems = await listCatalogRoutes();
      sendJson(response, 200, {
        status: 'ok',
        service: 'climb-local-sync-server',
        schemaVersion: store.schemaVersion,
        lastMutationId: store.lastMutationId,
        totals: buildEntityTotals(store),
        accountCount: accounts.length,
        publicCatalogCount: catalogItems.length,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/sync/pull') {
      const store = await readStoreSnapshot();
      const userId = requestUrl.searchParams.get('userId') || DEFAULT_USER_ID;
      const cursor = parseCursor(requestUrl.searchParams.get('cursor') || requestUrl.searchParams.get('since'));
      const since = cursor === null ? parseSince(requestUrl.searchParams.get('since')) : null;
      const payload = buildPullResponse({
        store,
        userId,
        cursor,
        since,
      });
      sendJson(response, 200, payload);
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/sync/push') {
      const body = await readJsonBody(request);
      const userId = typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : DEFAULT_USER_ID;
      const result = await applyPushBatch({
        userId,
        mutations: body.mutations,
      });
      sendJson(response, 200, result);
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/catalog/routes') {
      const query = requestUrl.searchParams.get('q') || '';
      sendJson(response, 200, {
        items: await getPublicRouteCatalog(query),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/summary') {
      const store = await readStoreSnapshot();
      const accounts = await listAccounts();
      const catalogItems = await listCatalogRoutes();
      sendJson(response, 200, {
        accountCount: accounts.length,
        activeRouteCount: catalogItems.length,
        lastMutationId: store.lastMutationId,
        schemaVersion: store.schemaVersion,
        totals: buildEntityTotals(store),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/accounts') {
      sendJson(response, 200, {
        items: await listAccounts(),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/accounts/upsert') {
      const body = await readJsonBody(request);
      const account = await upsertAccount({
        userId: body.userId,
        username: body.username,
        email: body.email,
      });
      sendJson(response, 200, {
        account,
      });
      return;
    }

    if (request.method === 'PUT' && requestUrl.pathname.startsWith('/admin/api/accounts/')) {
      const userId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/accounts/', ''));
      const body = await readJsonBody(request);
      const account = await upsertAccount({
        userId,
        username: body.username,
        email: body.email,
      });
      sendJson(response, 200, {
        account,
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/admin/api/accounts/')) {
      const userId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/accounts/', ''));
      const result = await deleteAccountCascade(userId);
      sendJson(response, 200, result);
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/catalog/routes') {
      sendJson(response, 200, {
        items: await listCatalogRoutes(),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/catalog/routes') {
      const body = await readJsonBody(request);
      const item = await upsertCatalogRoute(body);
      sendJson(response, 201, {
        item,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const itemId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog/routes/', ''));
      const item = await getCatalogRoute(itemId);
      if (!item) {
        sendJson(response, 404, {
          error: 'Not Found',
          message: `Catalog route "${itemId}" was not found.`,
        });
        return;
      }
      sendJson(response, 200, {
        item,
      });
      return;
    }

    if (request.method === 'PUT' && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const itemId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog/routes/', ''));
      const body = await readJsonBody(request);
      const item = await upsertCatalogRoute(body, itemId);
      sendJson(response, 200, {
        item,
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const itemId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog/routes/', ''));
      const item = await deleteCatalogRoute(itemId);
      sendJson(response, 200, {
        item,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.startsWith('/accounts/')) {
      const userId = decodeURIComponent(requestUrl.pathname.replace('/accounts/', ''));
      const account = await getAccount(userId);
      if (!account) {
        sendJson(response, 404, {
          error: 'Not Found',
          message: `Account "${userId}" was not found.`,
        });
        return;
      }
      sendJson(response, 200, {
        account,
      });
      return;
    }

    sendJson(response, 404, {
      error: 'Not Found',
      message: 'Use GET /admin, GET /health, GET /sync/pull, POST /sync/push, POST /accounts/upsert, GET /accounts/:userId or GET /catalog/routes.',
    });
  } catch (error) {
    const statusCode = typeof error?.statusCode === 'number' ? error.statusCode : 500;
    sendJson(response, statusCode, {
      error: statusCode >= 500 ? 'Internal Server Error' : 'Bad Request',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
  console.log(
    `[sync-server] listening on http://${DEFAULT_HOST}:${DEFAULT_PORT} for entities: ${ENTITY_NAMES.join(', ')}`
  );
});

function applyCorsHeaders(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function sendStaticFile(response, asset) {
  try {
    const contents = await fs.readFile(asset.filePath);
    response.writeHead(200, {
      'Content-Type': asset.contentType,
      'Cache-Control': 'no-cache',
    });
    response.end(contents);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      sendJson(response, 404, {
        error: 'Not Found',
        message: 'Admin asset was not found.',
      });
      return;
    }
    throw error;
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(payload, null, 2));
}

function parseCursor(value) {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }
  return Number(value);
}

function parseSince(value) {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new SyncRequestError('Query parameter "since" must be either a numeric cursor or an ISO date string.');
  }

  return parsed.toISOString();
}

async function readJsonBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    throw new SyncRequestError('Request body must be valid JSON.');
  }
}

function buildEntityTotals(store) {
  return Object.fromEntries(
    ENTITY_NAMES.map((entityName) => [entityName, Object.keys(store.entities[entityName] || {}).length])
  );
}
