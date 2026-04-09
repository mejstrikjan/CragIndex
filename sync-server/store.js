const fs = require('node:fs/promises');
const path = require('node:path');
const { ENTITY_NAMES } = require('./contracts');

const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE_PATH = path.join(DATA_DIR, 'store.json');

let storeCache = null;
let mutationQueue = Promise.resolve();

class SyncRequestError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'SyncRequestError';
    this.statusCode = statusCode;
  }
}

function createEmptyStore() {
  return {
    schemaVersion: 1,
    lastMutationId: 0,
    entities: Object.fromEntries(ENTITY_NAMES.map((entityName) => [entityName, {}])),
    appliedMutations: {},
  };
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

async function ensureStoreLoaded() {
  if (storeCache) {
    return storeCache;
  }

  await fs.mkdir(DATA_DIR, { recursive: true });

  try {
    const raw = await fs.readFile(STORE_FILE_PATH, 'utf8');
    storeCache = normalizeLoadedStore(JSON.parse(raw));
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      throw error;
    }
    storeCache = createEmptyStore();
    await persistStore(storeCache);
  }

  return storeCache;
}

function normalizeLoadedStore(store) {
  const normalized = createEmptyStore();
  normalized.schemaVersion = store.schemaVersion || 1;
  normalized.lastMutationId = Number(store.lastMutationId || 0);
  normalized.appliedMutations = store.appliedMutations || {};

  for (const entityName of ENTITY_NAMES) {
    normalized.entities[entityName] = store.entities?.[entityName] || {};
  }

  return normalized;
}

async function persistStore(store) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(STORE_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function enqueueMutation(task) {
  const nextTask = mutationQueue.then(task, task);
  mutationQueue = nextTask.then(
    () => undefined,
    () => undefined
  );
  return nextTask;
}

async function readStoreSnapshot() {
  await mutationQueue;
  const store = await ensureStoreLoaded();
  return cloneValue(store);
}

async function resetStore() {
  return enqueueMutation(async () => {
    storeCache = createEmptyStore();
    await persistStore(storeCache);
    return {
      storeFilePath: STORE_FILE_PATH,
    };
  });
}

async function applyPushBatch({ userId, mutations }) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new SyncRequestError('Body field "userId" must be a non-empty string.');
  }
  if (!Array.isArray(mutations)) {
    throw new SyncRequestError('Body field "mutations" must be an array.');
  }

  return enqueueMutation(async () => {
    const store = await ensureStoreLoaded();
    const applied = [];
    let changed = false;

    mutations.forEach((mutation, index) => {
      const { response, didChange } = applySingleMutation({
        store,
        userId,
        mutation,
        mutationIndex: index,
      });
      applied.push(response);
      changed = changed || didChange;
    });

    if (changed) {
      await persistStore(store);
    }

    return {
      appliedAt: new Date().toISOString(),
      applied,
      userId,
    };
  });
}

function applySingleMutation({ store, userId, mutation, mutationIndex }) {
  if (!mutation || typeof mutation !== 'object') {
    throw new SyncRequestError(`Mutation at index ${mutationIndex} must be an object.`);
  }

  const entityName = mutation.entity;
  if (!ENTITY_NAMES.includes(entityName)) {
    throw new SyncRequestError(`Mutation at index ${mutationIndex} has unsupported entity "${entityName}".`);
  }

  const operation = mutation.operation === 'delete' ? 'delete' : 'upsert';
  const clientMutationId =
    typeof mutation.clientMutationId === 'string' && mutation.clientMutationId.trim()
      ? mutation.clientMutationId.trim()
      : null;

  if (clientMutationId) {
    const appliedKey = buildAppliedMutationKey(userId, clientMutationId);
    const previous = store.appliedMutations[appliedKey];
    if (previous) {
      return {
        didChange: false,
        response: {
          ...previous,
          duplicate: true,
        },
      };
    }
  }

  const id = resolveMutationId(mutation, operation, mutationIndex);
  if (entityName === 'user_profile' && id !== userId) {
    throw new SyncRequestError('User profile mutation id must match request userId.');
  }
  const entityStore = store.entities[entityName];
  const previousRecord = entityStore[id] || null;
  const now = new Date().toISOString();
  const nextMutationId = store.lastMutationId + 1;

  let storedRecord;
  let status;

  if (operation === 'delete') {
    storedRecord = {
      entity: entityName,
      id,
      userId,
      record: null,
      deletedAt: now,
      serverUpdatedAt: now,
      version: (previousRecord?.version || 0) + 1,
      lastMutationId: nextMutationId,
      clientMutationId,
    };
    status = previousRecord ? 'deleted' : 'tombstone_created';
  } else {
    const nextRecord = normalizeIncomingRecord({
      previousRecord,
      mutation,
      now,
      entityName,
      userId,
    });
    storedRecord = {
      entity: entityName,
      id,
      userId,
      record: nextRecord,
      deletedAt: null,
      serverUpdatedAt: now,
      version: (previousRecord?.version || 0) + 1,
      lastMutationId: nextMutationId,
      clientMutationId,
    };
    status = previousRecord ? 'updated' : 'created';
  }

  entityStore[id] = storedRecord;
  store.lastMutationId = nextMutationId;

  const response = {
    entity: entityName,
    id,
    operation,
    status,
    version: storedRecord.version,
    server_updated_at: storedRecord.serverUpdatedAt,
    deleted_at: storedRecord.deletedAt,
    last_mutation_id: storedRecord.lastMutationId,
    client_mutation_id: clientMutationId,
    duplicate: false,
  };

  if (clientMutationId) {
    store.appliedMutations[buildAppliedMutationKey(userId, clientMutationId)] = response;
  }

  return {
    didChange: true,
    response,
  };
}

async function upsertAccount({ userId, username, email }) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new SyncRequestError('Account userId must be a non-empty string.');
  }
  if (typeof username !== 'string' || !username.trim()) {
    throw new SyncRequestError('Account username must be a non-empty string.');
  }
  if (typeof email !== 'string' || !email.trim()) {
    throw new SyncRequestError('Account email must be a non-empty string.');
  }

  return enqueueMutation(async () => {
    const store = await ensureStoreLoaded();
    const now = new Date().toISOString();
    const previousRecord = store.entities.user_profile[userId] || null;
    const nextMutationId = store.lastMutationId + 1;

    store.entities.user_profile[userId] = {
      entity: 'user_profile',
      id: userId,
      userId,
      record: {
        id: userId,
        username: username.trim(),
        email: email.trim().toLowerCase(),
        created_at: previousRecord?.record?.created_at || now,
        updated_at: now,
        synced: true,
        user_id: userId,
      },
      deletedAt: null,
      serverUpdatedAt: now,
      version: (previousRecord?.version || 0) + 1,
      lastMutationId: nextMutationId,
      clientMutationId: null,
    };

    store.lastMutationId = nextMutationId;
    await persistStore(store);

    return cloneValue(store.entities.user_profile[userId].record);
  });
}

async function getAccount(userId) {
  await mutationQueue;
  const store = await ensureStoreLoaded();
  const account = store.entities.user_profile[userId];
  return account?.record ? cloneValue(account.record) : null;
}

async function listAccounts() {
  await mutationQueue;
  const store = await ensureStoreLoaded();
  return buildAccountSummaries(store);
}

async function deleteAccountCascade(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new SyncRequestError('Account userId must be a non-empty string.');
  }

  return enqueueMutation(async () => {
    const normalizedUserId = userId.trim();
    const store = await ensureStoreLoaded();
    const summaryBeforeDelete = buildAccountSummary(store, normalizedUserId);

    if (!summaryBeforeDelete.exists) {
      throw new SyncRequestError(`Account "${normalizedUserId}" was not found.`, 404);
    }

    let removedRecords = 0;

    for (const entityName of ENTITY_NAMES) {
      for (const [recordId, record] of Object.entries(store.entities[entityName])) {
        if (record.userId === normalizedUserId) {
          delete store.entities[entityName][recordId];
          removedRecords += 1;
        }
      }
    }

    let removedMutationKeys = 0;
    for (const mutationKey of Object.keys(store.appliedMutations)) {
      if (mutationKey.startsWith(`${normalizedUserId}:`)) {
        delete store.appliedMutations[mutationKey];
        removedMutationKeys += 1;
      }
    }

    await persistStore(store);

    return {
      deletedAt: new Date().toISOString(),
      removedMutationKeys,
      removedRecords,
      userId: normalizedUserId,
    };
  });
}

function normalizeIncomingRecord({ previousRecord, mutation, now, entityName, userId }) {
  if (!mutation.record || typeof mutation.record !== 'object' || Array.isArray(mutation.record)) {
    throw new SyncRequestError(`Upsert mutation for "${entityName}" must contain an object record.`);
  }

  const incoming = cloneValue(mutation.record);
  const id = resolveMutationId(mutation, 'upsert', -1);
  const existing = previousRecord?.record || null;

  incoming.id = id;
  incoming.synced = true;

  if (typeof incoming.created_at !== 'string' || !incoming.created_at) {
    incoming.created_at = existing?.created_at || now;
  }

  if ('updated_at' in incoming || existing?.updated_at) {
    incoming.updated_at = now;
  }

  if ('ended_at' in incoming && incoming.ended_at === undefined) {
    incoming.ended_at = null;
  }

  return {
    ...existing,
    ...incoming,
    synced: true,
    user_id: userId,
  };
}

function resolveMutationId(mutation, operation, mutationIndex) {
  const candidateId = mutation.id || mutation.record?.id;
  if (typeof candidateId !== 'string' || !candidateId.trim()) {
    const prefix = mutationIndex >= 0 ? `Mutation at index ${mutationIndex}` : 'Mutation';
    throw new SyncRequestError(`${prefix} (${operation}) must include a non-empty record id.`);
  }
  return candidateId.trim();
}

function buildAppliedMutationKey(userId, clientMutationId) {
  return `${userId}:${clientMutationId}`;
}

function buildPullResponse({ store, userId, cursor, since }) {
  const changes = Object.fromEntries(
    ENTITY_NAMES.map((entityName) => [entityName, []])
  );

  let maxServerTimestamp = since || null;

  ENTITY_NAMES.forEach((entityName) => {
    const entityChanges = Object.values(store.entities[entityName])
      .filter((record) => record.userId === userId)
      .filter((record) => shouldIncludeRecord(record, cursor, since))
      .sort(compareRecordsForPull)
      .map((record) => {
        if (!maxServerTimestamp || record.serverUpdatedAt > maxServerTimestamp) {
          maxServerTimestamp = record.serverUpdatedAt;
        }

        return {
          id: record.id,
          version: record.version,
          server_updated_at: record.serverUpdatedAt,
          deleted_at: record.deletedAt,
          record: record.record,
        };
      });

    changes[entityName] = entityChanges;
  });

  return {
    userId,
    cursor: store.lastMutationId,
    next_since: maxServerTimestamp,
    changes,
  };
}

function shouldIncludeRecord(record, cursor, since) {
  if (typeof cursor === 'number' && Number.isFinite(cursor)) {
    return record.lastMutationId > cursor;
  }

  if (typeof since === 'string' && since) {
    return record.serverUpdatedAt > since;
  }

  return true;
}

function compareRecordsForPull(left, right) {
  if (left.lastMutationId !== right.lastMutationId) {
    return left.lastMutationId - right.lastMutationId;
  }
  if (left.serverUpdatedAt !== right.serverUpdatedAt) {
    return left.serverUpdatedAt.localeCompare(right.serverUpdatedAt);
  }
  return left.id.localeCompare(right.id);
}

function buildAccountSummaries(store) {
  const userIds = new Set();

  ENTITY_NAMES.forEach((entityName) => {
    Object.values(store.entities[entityName] || {}).forEach((record) => {
      if (typeof record.userId === 'string' && record.userId.trim()) {
        userIds.add(record.userId.trim());
      }
    });
  });

  return Array.from(userIds)
    .map((userId) => buildAccountSummary(store, userId))
    .filter((summary) => summary.exists)
    .sort((left, right) => {
      if (left.latestActivityAt !== right.latestActivityAt) {
        return String(right.latestActivityAt || '').localeCompare(String(left.latestActivityAt || ''));
      }
      return left.userId.localeCompare(right.userId);
    })
    .map((summary) => cloneValue(summary));
}

function buildAccountSummary(store, userId) {
  const normalizedUserId = userId.trim();
  const profileRecord = store.entities.user_profile[normalizedUserId] || null;
  const entityCounts = {};
  let latestActivityAt = profileRecord?.serverUpdatedAt || null;
  let activeRecords = 0;
  let tombstones = 0;
  let totalRecords = 0;

  ENTITY_NAMES.forEach((entityName) => {
    const records = Object.values(store.entities[entityName] || {}).filter(
      (record) => record.userId === normalizedUserId
    );

    const activeCount = records.filter((record) => record.record && !record.deletedAt).length;
    const tombstoneCount = records.filter((record) => record.deletedAt).length;
    entityCounts[entityName] = {
      active: activeCount,
      tombstones: tombstoneCount,
      total: records.length,
    };

    activeRecords += activeCount;
    tombstones += tombstoneCount;
    totalRecords += records.length;

    records.forEach((record) => {
      if (!latestActivityAt || record.serverUpdatedAt > latestActivityAt) {
        latestActivityAt = record.serverUpdatedAt;
      }
    });
  });

  return {
    userId: normalizedUserId,
    username: profileRecord?.record?.username || '',
    email: profileRecord?.record?.email || '',
    hasProfile: Boolean(profileRecord?.record),
    exists: totalRecords > 0,
    activeRecords,
    tombstones,
    totalRecords,
    latestActivityAt,
    routes: entityCounts.routes?.active || 0,
    ascents: entityCounts.ascents?.active || 0,
    sessions: entityCounts.sessions?.active || 0,
    areas: entityCounts.areas?.active || 0,
    crags: entityCounts.crags?.active || 0,
    sectors: entityCounts.sectors?.active || 0,
    entityCounts,
  };
}

module.exports = {
  STORE_FILE_PATH,
  SyncRequestError,
  applyPushBatch,
  buildPullResponse,
  deleteAccountCascade,
  getAccount,
  listAccounts,
  readStoreSnapshot,
  resetStore,
  upsertAccount,
};
