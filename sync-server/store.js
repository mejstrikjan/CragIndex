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
const { removeOwnEmptyCatalogArea } = require('./catalog-watchlist');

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

function normalizeVerificationStatus(value) {
  return value === 'verified' ? 'verified' : 'unverified';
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

  // Smazaná oblast, kterou uživatel sám zveřejnil a nic v ní není, nemá
  // v katalogu dál viset.
  if (operation === 'delete' && entityName === 'areas') {
    await removeOwnEmptyCatalogArea(client, { userId, areaId: id });
  }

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
      verification_status: normalizeVerificationStatus(previousRecord?.record_json?.verification_status || 'unverified'),
      verified_at: previousRecord?.record_json?.verified_at || null,
      verified_by_admin_id: previousRecord?.record_json?.verified_by_admin_id || null,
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

  const normalizedUserId = userId.trim();
  const [record, authResult] = await Promise.all([
    query(
      `
        SELECT record_json
        FROM sync_records
        WHERE entity_name = 'user_profile'
          AND LOWER(user_id) = LOWER($1)
          AND LOWER(id) = LOWER($1)
          AND deleted_at IS NULL
        LIMIT 1
      `,
      [normalizedUserId]
    ),
    query(
      `
        SELECT user_id, verification_status, verified_at, verified_by_admin_id
        FROM app_users
        WHERE LOWER(user_id) = LOWER($1)
        LIMIT 1
      `,
      [normalizedUserId]
    ),
  ]);

  const profileRecord = record.rows[0]?.record_json || null;
  if (!profileRecord) {
    return null;
  }

  const authRow = authResult.rows[0] || null;
  return cloneValue({
    ...profileRecord,
    has_auth_identity: Boolean(authRow),
    verification_status: normalizeVerificationStatus(
      authRow?.verification_status || profileRecord.verification_status || 'unverified'
    ),
    verified_at: toIsoString(authRow?.verified_at) ?? profileRecord.verified_at ?? null,
    verified_by_admin_id: authRow?.verified_by_admin_id || profileRecord.verified_by_admin_id || null,
  });
}

async function listAccounts() {
  const store = await readStoreSnapshot();
  return enrichAccountSummaries(buildAccountSummaries(store));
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

  const merged = {
    ...existing,
    ...incoming,
    synced: true,
    user_id: userId,
  };

  if (entityName === 'user_profile') {
    return mergeUserProfileServerFields(existing, merged);
  }

  if (entityName === 'routes') {
    return mergeRoutePublishFields(existing, merged);
  }

  return merged;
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

async function upsertRoutePublishState(
  client,
  {
    userId,
    routeId,
    bundle = null,
    published,
    publishedCatalogId,
    publishedAt,
    uploadedByName,
    catalogRouteId,
    catalogSource,
    catalogRouteUpdatedAt,
    publishSubmissionId,
    publishSubmissionStatus,
    publishSubmissionCreatedAt,
    publishSubmissionUpdatedAt,
    publishRejectedReason,
    publishReviewOutcome,
    publishReviewComment,
    publishReviewFieldCodes,
    publishReviewedAt,
    publishSubmissionRevision,
  }
) {
  const normalizedUserId = String(userId || '').trim().toLowerCase();
  const normalizedRouteId = String(routeId || '').trim();
  if (!normalizedUserId || !normalizedRouteId) {
    return null;
  }

  const previousRecord = await getSyncRecord(client, 'routes', normalizedUserId, normalizedRouteId);
  const now = new Date().toISOString();
  const mutationId = await nextMutationId(client);
  const record = previousRecord?.record_json
    ? cloneValue(previousRecord.record_json)
    : buildRouteRecordFromBundle(bundle, normalizedUserId);

  if (!record) {
    return null;
  }

  record.id = normalizedRouteId;
  record.user_id = normalizedUserId;
  record.synced = true;
  record.created_at = record.created_at || bundle?.route?.created_at || now;
  record.updated_at = record.updated_at || bundle?.route?.updated_at || now;

  if (published !== undefined) {
    record.published_to_catalog = Boolean(published);
  }
  if (publishedCatalogId !== undefined) {
    record.published_catalog_id = publishedCatalogId ?? null;
  }
  if (publishedAt !== undefined) {
    record.published_at = publishedAt ?? null;
  }
  if (uploadedByName !== undefined) {
    record.uploaded_by_name = uploadedByName ?? '';
  }
  if (catalogRouteId !== undefined) {
    record.catalog_route_id = catalogRouteId ?? null;
  }
  if (catalogSource !== undefined) {
    record.catalog_source = catalogSource ?? null;
  }
  if (catalogRouteUpdatedAt !== undefined) {
    record.catalog_route_updated_at = catalogRouteUpdatedAt ?? null;
  }
  if (publishSubmissionId !== undefined) {
    record.publish_submission_id = publishSubmissionId ?? null;
  }
  if (publishSubmissionStatus !== undefined) {
    record.publish_submission_status = publishSubmissionStatus ?? null;
  }
  if (publishSubmissionCreatedAt !== undefined) {
    record.publish_submission_created_at = publishSubmissionCreatedAt ?? null;
  }
  if (publishSubmissionUpdatedAt !== undefined) {
    record.publish_submission_updated_at = publishSubmissionUpdatedAt ?? null;
  }
  if (publishRejectedReason !== undefined) {
    record.publish_rejected_reason = publishRejectedReason ?? null;
  }
  if (publishReviewOutcome !== undefined) {
    record.publish_review_outcome = publishReviewOutcome ?? null;
  }
  if (publishReviewComment !== undefined) {
    record.publish_review_comment = publishReviewComment ?? null;
  }
  if (publishReviewFieldCodes !== undefined) {
    record.publish_review_field_codes = Array.isArray(publishReviewFieldCodes)
      ? cloneValue(publishReviewFieldCodes)
      : null;
  }
  if (publishReviewedAt !== undefined) {
    record.publish_reviewed_at = publishReviewedAt ?? null;
  }
  if (publishSubmissionRevision !== undefined) {
    record.publish_submission_revision = publishSubmissionRevision ?? null;
  }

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
      VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, NULL)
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
      'routes',
      normalizedRouteId,
      normalizedUserId,
      record,
      now,
      Number(previousRecord?.version || 0) + 1,
      mutationId,
    ]
  );

  return cloneValue(record);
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

async function enrichAccountSummaries(summaries) {
  if (!Array.isArray(summaries) || summaries.length === 0) {
    return [];
  }

  const userIds = summaries
    .map((summary) => (typeof summary.userId === 'string' ? summary.userId.trim().toLowerCase() : ''))
    .filter(Boolean);
  const [authResult, submissionResult] = await Promise.all([
    query(
      `
        SELECT user_id, verification_status, verified_at, verified_by_admin_id
        FROM app_users
        WHERE LOWER(user_id) = ANY($1::TEXT[])
      `,
      [userIds]
    ),
    query(
      `
        SELECT
          LOWER(user_id) AS user_id,
          COUNT(*) FILTER (WHERE submission_status = 'pending')::INTEGER AS pending_submission_count,
          COUNT(*) FILTER (WHERE submission_status = 'approved')::INTEGER AS approved_submission_count,
          COUNT(*) FILTER (WHERE submission_status = 'changes_requested')::INTEGER AS changes_requested_submission_count,
          COUNT(*) FILTER (WHERE submission_status = 'rejected')::INTEGER AS rejected_submission_count
        FROM pending_catalog_submissions
        WHERE LOWER(user_id) = ANY($1::TEXT[])
        GROUP BY LOWER(user_id)
      `,
      [userIds]
    ),
  ]);

  const authByUserId = new Map(
    authResult.rows.map((row) => [
      String(row.user_id || '').trim().toLowerCase(),
      {
        verificationStatus: normalizeVerificationStatus(row.verification_status),
        verifiedAt: toIsoString(row.verified_at),
        verifiedByAdminId: row.verified_by_admin_id || null,
      },
    ])
  );
  const submissionCountsByUserId = new Map(
    submissionResult.rows.map((row) => [
      String(row.user_id || '').trim().toLowerCase(),
      {
        pendingSubmissionCount: Number(row.pending_submission_count || 0),
        approvedSubmissionCount: Number(row.approved_submission_count || 0),
        changesRequestedSubmissionCount: Number(row.changes_requested_submission_count || 0),
        rejectedSubmissionCount: Number(row.rejected_submission_count || 0),
      },
    ])
  );

  return summaries.map((summary) => {
    const accountKey = typeof summary.userId === 'string' ? summary.userId.trim().toLowerCase() : '';
    const auth = authByUserId.get(accountKey) || null;
    const submissionCounts = submissionCountsByUserId.get(accountKey) || null;
    const approvedSubmissionCount =
      submissionCounts?.approvedSubmissionCount ?? summary.approvedSubmissionCount ?? 0;
    const changesRequestedSubmissionCount =
      submissionCounts?.changesRequestedSubmissionCount ?? summary.changesRequestedSubmissionCount ?? 0;
    const rejectedSubmissionCount =
      submissionCounts?.rejectedSubmissionCount ?? summary.rejectedSubmissionCount ?? 0;
    const verificationStatus =
      auth?.verificationStatus || normalizeVerificationStatus(summary.verificationStatus || 'unverified');
    return {
      ...summary,
      hasAuthIdentity: Boolean(auth),
      verificationStatus,
      verifiedAt: auth?.verifiedAt ?? summary.verifiedAt ?? null,
      verifiedByAdminId: auth?.verifiedByAdminId ?? summary.verifiedByAdminId ?? null,
      pendingSubmissionCount: submissionCounts?.pendingSubmissionCount ?? summary.pendingSubmissionCount ?? 0,
      approvedSubmissionCount,
      changesRequestedSubmissionCount,
      rejectedSubmissionCount,
      recommendVerification:
        verificationStatus !== 'verified' &&
        approvedSubmissionCount >= 3 &&
        changesRequestedSubmissionCount <= Math.max(1, approvedSubmissionCount - 1) &&
        rejectedSubmissionCount === 0,
    };
  });
}

function mergeUserProfileServerFields(existing, incoming) {
  return {
    ...incoming,
    verification_status: normalizeVerificationStatus(
      existing?.verification_status || incoming.verification_status || 'unverified'
    ),
    verified_at: existing?.verified_at ?? incoming.verified_at ?? null,
    verified_by_admin_id: existing?.verified_by_admin_id ?? incoming.verified_by_admin_id ?? null,
  };
}

function mergeRoutePublishFields(existing, incoming) {
  if (!existing) {
    return incoming;
  }

  const existingPublishedTimestamp = maxTimestamp(existing.catalog_route_updated_at, existing.published_at);
  const incomingPublishedTimestamp = maxTimestamp(incoming.catalog_route_updated_at, incoming.published_at);
  const preservePublishedMetadata =
    existingPublishedTimestamp &&
    (!incomingPublishedTimestamp || Date.parse(existingPublishedTimestamp) > Date.parse(incomingPublishedTimestamp));

  const existingSubmissionTimestamp = maxTimestamp(
    existing.publish_submission_updated_at,
    existing.publish_submission_created_at
  );
  const incomingSubmissionTimestamp = maxTimestamp(
    incoming.publish_submission_updated_at,
    incoming.publish_submission_created_at
  );
  const preserveSubmissionMetadata =
    existingSubmissionTimestamp &&
    (!incomingSubmissionTimestamp || Date.parse(existingSubmissionTimestamp) > Date.parse(incomingSubmissionTimestamp));

  const merged = {
    ...incoming,
    catalog_route_id: incoming.catalog_route_id || existing.catalog_route_id || null,
    catalog_source: incoming.catalog_source || existing.catalog_source || null,
    catalog_route_updated_at: incoming.catalog_route_updated_at || existing.catalog_route_updated_at || null,
    published_catalog_id: incoming.published_catalog_id || existing.published_catalog_id || null,
    published_at: incoming.published_at || existing.published_at || null,
    published_to_catalog: Boolean(incoming.published_to_catalog || existing.published_to_catalog),
    publish_submission_id: incoming.publish_submission_id || existing.publish_submission_id || null,
    publish_submission_status:
      incoming.publish_submission_status || existing.publish_submission_status || null,
    publish_submission_created_at:
      incoming.publish_submission_created_at || existing.publish_submission_created_at || null,
    publish_submission_updated_at:
      incoming.publish_submission_updated_at || existing.publish_submission_updated_at || null,
    publish_rejected_reason:
      incoming.publish_rejected_reason ?? existing.publish_rejected_reason ?? null,
    publish_review_outcome:
      incoming.publish_review_outcome ?? existing.publish_review_outcome ?? null,
    publish_review_comment:
      incoming.publish_review_comment ?? existing.publish_review_comment ?? null,
    publish_review_field_codes:
      incoming.publish_review_field_codes ?? existing.publish_review_field_codes ?? null,
    publish_reviewed_at:
      incoming.publish_reviewed_at || existing.publish_reviewed_at || null,
    publish_submission_revision:
      incoming.publish_submission_revision ?? existing.publish_submission_revision ?? null,
  };

  if (preservePublishedMetadata) {
    merged.catalog_route_id = existing.catalog_route_id || merged.catalog_route_id || null;
    merged.catalog_source = existing.catalog_source || merged.catalog_source || null;
    merged.catalog_route_updated_at = existing.catalog_route_updated_at || merged.catalog_route_updated_at || null;
    merged.published_catalog_id = existing.published_catalog_id || merged.published_catalog_id || null;
    merged.published_at = existing.published_at || merged.published_at || null;
    merged.published_to_catalog = Boolean(existing.published_to_catalog || merged.published_to_catalog);
  }

  if (preserveSubmissionMetadata) {
    merged.publish_submission_id = existing.publish_submission_id || merged.publish_submission_id || null;
    merged.publish_submission_status =
      existing.publish_submission_status || merged.publish_submission_status || null;
    merged.publish_submission_created_at =
      existing.publish_submission_created_at || merged.publish_submission_created_at || null;
    merged.publish_submission_updated_at =
      existing.publish_submission_updated_at || merged.publish_submission_updated_at || null;
    merged.publish_rejected_reason =
      existing.publish_rejected_reason ?? merged.publish_rejected_reason ?? null;
    merged.publish_review_outcome =
      existing.publish_review_outcome ?? merged.publish_review_outcome ?? null;
    merged.publish_review_comment =
      existing.publish_review_comment ?? merged.publish_review_comment ?? null;
    merged.publish_review_field_codes =
      existing.publish_review_field_codes ?? merged.publish_review_field_codes ?? null;
    merged.publish_reviewed_at = existing.publish_reviewed_at || merged.publish_reviewed_at || null;
    merged.publish_submission_revision =
      existing.publish_submission_revision ?? merged.publish_submission_revision ?? null;
  }

  return merged;
}

function buildRouteRecordFromBundle(bundle, userId) {
  if (!bundle?.route || typeof bundle.route !== 'object' || Array.isArray(bundle.route)) {
    return null;
  }

  return {
    ...cloneValue(bundle.route),
    id: bundle.route.id,
    area_id: bundle.area?.id ?? bundle.route.area_id ?? null,
    crag_id: bundle.crag?.id ?? bundle.route.crag_id ?? null,
    sector_id: bundle.sector?.id ?? bundle.route.sector_id ?? null,
    synced: true,
    user_id: userId,
  };
}

function maxTimestamp(...values) {
  const normalizedValues = values.filter((value) => typeof value === 'string' && value.trim());
  if (normalizedValues.length === 0) {
    return null;
  }

  return normalizedValues.reduce((latest, current) => {
    if (!latest) {
      return current;
    }

    const latestValue = Date.parse(latest);
    const currentValue = Date.parse(current);
    if (Number.isNaN(latestValue) || Number.isNaN(currentValue)) {
      return latest;
    }

    return currentValue > latestValue ? current : latest;
  }, null);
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
    hasAuthIdentity: false,
    verificationStatus: normalizeVerificationStatus(profileRecord?.record?.verification_status || 'unverified'),
    verifiedAt: profileRecord?.record?.verified_at || null,
    verifiedByAdminId: profileRecord?.record?.verified_by_admin_id || null,
    pendingSubmissionCount: 0,
    approvedSubmissionCount: 0,
    changesRequestedSubmissionCount: 0,
    rejectedSubmissionCount: 0,
    recommendVerification: false,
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
  upsertRoutePublishState,
  upsertAccount,
};
