const { ENTITY_NAMES } = require('./contracts');
const {
  DEFAULT_DATABASE_URL,
  getLastMutationId,
  getSchemaVersion,
  nextMutationId,
  query,
  resetDatabase,
  withTransaction,
} = require('./db');
const { deleteUserAuthIdentity } = require('./user-auth');

class SyncRequestError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'SyncRequestError';
    this.statusCode = statusCode;
  }
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

async function readStoreSnapshot() {
  const [schemaVersion, lastMutationId, recordResult, mutationResult] = await Promise.all([
    getSchemaVersion(),
    getLastMutationId(),
    query(
      `
        SELECT entity_name, id, user_id, record_json, deleted_at, server_updated_at, version, last_mutation_id, client_mutation_id
        FROM sync_records
        ORDER BY entity_name, user_id, id
      `
    ),
    query(
      `
        SELECT user_id, client_mutation_id, response_json
        FROM applied_mutations
        ORDER BY user_id, client_mutation_id
      `
    ),
  ]);

  const store = {
    schemaVersion,
    lastMutationId,
    entities: Object.fromEntries(ENTITY_NAMES.map((entityName) => [entityName, {}])),
    appliedMutations: {},
  };

  recordResult.rows.forEach((row) => {
    store.entities[row.entity_name][row.id] = mapSyncRecordRow(row);
  });

  mutationResult.rows.forEach((row) => {
    store.appliedMutations[buildAppliedMutationKey(row.user_id, row.client_mutation_id)] = row.response_json;
  });

  return store;
}

async function resetStore() {
  const result = await resetDatabase();
  return {
    target: result.databaseUrl,
  };
}

async function applyPushBatch({ userId, mutations }) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new SyncRequestError('Body field "userId" must be a non-empty string.');
  }
  if (!Array.isArray(mutations)) {
    throw new SyncRequestError('Body field "mutations" must be an array.');
  }

  const normalizedUserId = userId.trim();

  return withTransaction(async (client) => {
    const applied = [];

    for (let index = 0; index < mutations.length; index += 1) {
      const response = await applySingleMutation({
        client,
        userId: normalizedUserId,
        mutation: mutations[index],
        mutationIndex: index,
      });
      applied.push(response);
    }

    return {
      appliedAt: new Date().toISOString(),
      applied,
      userId: normalizedUserId,
    };
  });
}

async function applySingleMutation({ client, userId, mutation, mutationIndex }) {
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
    const duplicateResult = await client.query(
      `
        SELECT response_json
        FROM applied_mutations
        WHERE user_id = $1 AND client_mutation_id = $2
      `,
      [userId, clientMutationId]
    );

    const previous = duplicateResult.rows[0]?.response_json;
    if (previous) {
      return {
        ...previous,
        duplicate: true,
      };
    }
  }

  const id = resolveMutationId(mutation, operation, mutationIndex);
  if (entityName === 'user_profile' && id !== userId) {
    throw new SyncRequestError('User profile mutation id must match request userId.');
  }

  const previousRecord = await getSyncRecord(client, entityName, userId, id);
  const now = new Date().toISOString();
  const mutationId = await nextMutationId(client);

  let recordJson;
  let deletedAt;
  let status;

  if (operation === 'delete') {
    recordJson = null;
    deletedAt = now;
    status = previousRecord ? 'deleted' : 'tombstone_created';
  } else {
    recordJson = normalizeIncomingRecord({
      previousRecord,
      mutation,
      now,
      entityName,
      userId,
    });
    deletedAt = null;
    status = previousRecord ? 'updated' : 'created';
  }

  const version = Number(previousRecord?.version || 0) + 1;

  await client.query(
    `
      INSERT INTO sync_records (
        entity_name,
        id,
        user_id,
        record_json,
        deleted_at,
        server_updated_at,
        version,
        last_mutation_id,
        client_mutation_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (entity_name, id, user_id)
      DO UPDATE SET
        record_json = EXCLUDED.record_json,
        deleted_at = EXCLUDED.deleted_at,
        server_updated_at = EXCLUDED.server_updated_at,
        version = EXCLUDED.version,
        last_mutation_id = EXCLUDED.last_mutation_id,
        client_mutation_id = EXCLUDED.client_mutation_id
    `,
    [entityName, id, userId, recordJson, deletedAt, now, version, mutationId, clientMutationId]
  );

  const response = {
    entity: entityName,
    id,
    operation,
    status,
    version,
    server_updated_at: now,
    deleted_at: deletedAt,
    last_mutation_id: mutationId,
    client_mutation_id: clientMutationId,
    duplicate: false,
  };

  if (clientMutationId) {
    await client.query(
      `
        INSERT INTO applied_mutations (user_id, client_mutation_id, response_json)
        VALUES ($1, $2, $3)
      `,
      [userId, clientMutationId, response]
    );
  }

  return response;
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

  const normalizedUserId = userId.trim();

  return withTransaction(async (client) => {
    const now = new Date().toISOString();
    const previousRecord = await getSyncRecord(client, 'user_profile', normalizedUserId, normalizedUserId);
    const mutationId = await nextMutationId(client);
    const accountRecord = {
      id: normalizedUserId,
      username: username.trim(),
      email: email.trim().toLowerCase(),
      created_at: previousRecord?.record_json?.created_at || now,
      updated_at: now,
      synced: true,
      user_id: normalizedUserId,
    };

    await client.query(
      `
        INSERT INTO sync_records (
          entity_name,
          id,
          user_id,
          record_json,
          deleted_at,
          server_updated_at,
          version,
          last_mutation_id,
          client_mutation_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)
        ON CONFLICT (entity_name, id, user_id)
        DO UPDATE SET
          record_json = EXCLUDED.record_json,
          deleted_at = NULL,
          server_updated_at = EXCLUDED.server_updated_at,
          version = EXCLUDED.version,
          last_mutation_id = EXCLUDED.last_mutation_id,
          client_mutation_id = NULL
      `,
      [
        'user_profile',
        normalizedUserId,
        normalizedUserId,
        accountRecord,
        null,
        now,
        Number(previousRecord?.version || 0) + 1,
        mutationId,
      ]
    );

    return cloneValue(accountRecord);
  });
}

async function getAccount(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    return null;
  }

  const record = await getSyncRecord(null, 'user_profile', userId.trim(), userId.trim());
  return record?.record_json ? cloneValue(record.record_json) : null;
}

async function listAccounts() {
  const store = await readStoreSnapshot();
  return buildAccountSummaries(store);
}

async function deleteAccountCascade(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new SyncRequestError('Account userId must be a non-empty string.');
  }

  const normalizedUserId = userId.trim();

  return withTransaction(async (client) => {
    const recordsResult = await client.query(
      `
        SELECT entity_name, id, deleted_at
        FROM sync_records
        WHERE user_id = $1
      `,
      [normalizedUserId]
    );

    if (recordsResult.rowCount === 0) {
      throw new SyncRequestError(`Account "${normalizedUserId}" was not found.`, 404);
    }

    const removedRecords = recordsResult.rowCount;

    const mutationResult = await client.query(
      `
        DELETE FROM applied_mutations
        WHERE user_id = $1
      `,
      [normalizedUserId]
    );

    await client.query(
      `
        DELETE FROM sync_records
        WHERE user_id = $1
      `,
      [normalizedUserId]
    );
    await deleteUserAuthIdentity(client, normalizedUserId);

    return {
      deletedAt: new Date().toISOString(),
      removedMutationKeys: mutationResult.rowCount,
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
  const existing = previousRecord?.record_json || null;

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

async function buildPullResponse({ userId, cursor, since }) {
  const changes = Object.fromEntries(ENTITY_NAMES.map((entityName) => [entityName, []]));
  let maxServerTimestamp = since || null;

  for (const entityName of ENTITY_NAMES) {
    const { rows } = await query(
      `
        SELECT id, version, server_updated_at, deleted_at, record_json, last_mutation_id
        FROM sync_records
        WHERE user_id = $1
          AND entity_name = $2
          AND (
            ($3::BIGINT IS NOT NULL AND last_mutation_id > $3)
            OR ($3::BIGINT IS NULL AND $4::TIMESTAMPTZ IS NOT NULL AND server_updated_at > $4)
            OR ($3::BIGINT IS NULL AND $4::TIMESTAMPTZ IS NULL)
          )
        ORDER BY last_mutation_id ASC, server_updated_at ASC, id ASC
      `,
      [userId, entityName, cursor, since]
    );

    changes[entityName] = rows.map((row) => {
      const serverUpdatedAt = toIsoString(row.server_updated_at);
      if (!maxServerTimestamp || serverUpdatedAt > maxServerTimestamp) {
        maxServerTimestamp = serverUpdatedAt;
      }

      return {
        id: row.id,
        version: row.version,
        server_updated_at: serverUpdatedAt,
        deleted_at: toIsoString(row.deleted_at),
        record: row.record_json,
      };
    });
  }

  return {
    userId,
    cursor: await getLastMutationId(),
    next_since: maxServerTimestamp,
    changes,
  };
}

async function getSyncRecord(client, entityName, userId, id) {
  const executor = client || { query };
  const result = await executor.query(
    `
      SELECT entity_name, id, user_id, record_json, deleted_at, server_updated_at, version, last_mutation_id, client_mutation_id
      FROM sync_records
      WHERE entity_name = $1 AND user_id = $2 AND id = $3
    `,
    [entityName, userId, id]
  );

  return result.rows[0] || null;
}

function mapSyncRecordRow(row) {
  return {
    entity: row.entity_name,
    id: row.id,
    userId: row.user_id,
    record: row.record_json,
    deletedAt: toIsoString(row.deleted_at),
    serverUpdatedAt: toIsoString(row.server_updated_at),
    version: Number(row.version),
    lastMutationId: Number(row.last_mutation_id),
    clientMutationId: row.client_mutation_id || null,
  };
}

function toIsoString(value) {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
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
  STORE_FILE_PATH: DEFAULT_DATABASE_URL,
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
