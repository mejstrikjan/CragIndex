const http = require('node:http');
const { URL } = require('node:url');
const { DEFAULT_HOST, DEFAULT_PORT, DEFAULT_USER_ID, ENTITY_NAMES } = require('./contracts');
const { getPublicRouteCatalog } = require('./catalog');
const {
  SyncRequestError,
  applyPushBatch,
  buildPullResponse,
  getAccount,
  readStoreSnapshot,
  upsertAccount,
} = require('./store');

const server = http.createServer(async (request, response) => {
  try {
    applyCorsHeaders(response);

    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);

    if (request.method === 'GET' && requestUrl.pathname === '/health') {
      const store = await readStoreSnapshot();
      sendJson(response, 200, {
        status: 'ok',
        service: 'climb-local-sync-server',
        schemaVersion: store.schemaVersion,
        lastMutationId: store.lastMutationId,
        totals: buildEntityTotals(store),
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
        items: getPublicRouteCatalog(query),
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
      message: 'Use GET /health, GET /sync/pull, POST /sync/push, POST /accounts/upsert, GET /accounts/:userId or GET /catalog/routes.',
    });
  } catch (error) {
    const statusCode = error instanceof SyncRequestError ? error.statusCode : 500;
    sendJson(response, statusCode, {
      error: error instanceof SyncRequestError ? 'Bad Request' : 'Internal Server Error',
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
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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
