const { query, withTransaction } = require('./db');
const { buildCatalogSelectQuery, findConflictingCatalogRoute, mapCatalogRow, upsertCatalogEntry } = require('./catalog-model');
const { upsertRoutePublishState } = require('./store');

class PendingSubmissionError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'PendingSubmissionError';
    this.statusCode = statusCode;
  }
}

async function createPendingCatalogSubmission(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new PendingSubmissionError('Submission body must be an object.');
  }

  const userId =
    typeof input.userId === 'string' && input.userId.trim() ? input.userId.trim().toLowerCase() : null;
  const username =
    typeof input.username === 'string' && input.username.trim() ? input.username.trim() : null;
  const email =
    typeof input.email === 'string' && input.email.trim() ? input.email.trim().toLowerCase() : null;
  const item = input.item;

  if (!userId || !username || !email) {
    throw new PendingSubmissionError('Submission vyžaduje userId, username a email.', 400);
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new PendingSubmissionError('Submission vyžaduje route bundle v poli "item".', 400);
  }
  if (!item.route || typeof item.route !== 'object' || Array.isArray(item.route)) {
    throw new PendingSubmissionError('Submission vyžaduje objekt "route".', 400);
  }
  if (!item.area || typeof item.area !== 'object' || Array.isArray(item.area)) {
    throw new PendingSubmissionError('Submission vyžaduje objekt "area".', 400);
  }
  if (typeof item.route.id !== 'string' || !item.route.id.trim()) {
    throw new PendingSubmissionError('Submission musí obsahovat route.id.', 400);
  }

  const targetCatalogId =
    typeof input.targetCatalogId === 'string' && input.targetCatalogId.trim()
      ? input.targetCatalogId.trim()
      : null;
  const payload = sanitizeSubmissionBundle({
    ...item,
    id: targetCatalogId || buildPublishedCatalogId(item.route.id),
    source: typeof item.source === 'string' && item.source.trim() ? item.source.trim() : 'ClimbApp',
    source_url: item.source_url || '',
    route: {
      ...item.route,
      uploaded_by_name: username,
    },
  });

  return withTransaction(async (client) => {
    const authUser = await getAuthUser(client, userId);
    if (!authUser) {
      throw new PendingSubmissionError('Přihlášený účet nebyl nalezen.', 404);
    }

    let targetItem = null;
    if (targetCatalogId) {
      targetItem = await getCatalogRouteForClient(client, targetCatalogId);
      if (!targetItem) {
        throw new PendingSubmissionError(`Cílová katalogová cesta "${targetCatalogId}" nebyla nalezena.`, 404);
      }
    }

    const duplicateCandidate = targetItem || (await findConflictingCatalogRoute(client, payload, targetCatalogId));
    const existingSubmission = await findReusableSubmission(client, userId, payload.route.id);

    const result = existingSubmission
      ? await client.query(
          `
            UPDATE pending_catalog_submissions
            SET
              target_catalog_id = $2,
              duplicate_catalog_id = $3,
              submission_status = 'pending',
              payload_json = $4,
              approved_catalog_id = NULL,
              rejected_reason = NULL,
              updated_at = NOW(),
              reviewed_at = NULL,
              reviewed_by_admin_id = NULL
            WHERE id = $1
            RETURNING *
          `,
          [existingSubmission.id, targetCatalogId, duplicateCandidate?.id || null, payload]
        )
      : await client.query(
          `
            INSERT INTO pending_catalog_submissions (
              id,
              user_id,
              target_catalog_id,
              duplicate_catalog_id,
              submission_status,
              payload_json,
              approved_catalog_id,
              rejected_reason,
              created_at,
              updated_at,
              reviewed_at,
              reviewed_by_admin_id
            )
            VALUES ($1, $2, $3, $4, 'pending', $5, NULL, NULL, NOW(), NOW(), NULL, NULL)
            RETURNING *
          `,
          [createSubmissionId(), userId, targetCatalogId, duplicateCandidate?.id || null, payload]
        );

    const submission = result.rows[0];
    await upsertRoutePublishState(client, {
      userId,
      routeId: payload.route.id,
      bundle: payload,
      publishSubmissionId: submission.id,
      publishSubmissionStatus: 'pending',
      publishSubmissionCreatedAt: toIsoString(submission.created_at),
      publishSubmissionUpdatedAt: toIsoString(submission.updated_at),
      publishRejectedReason: null,
    });

    return mapSubmissionRow(submission, {
      authUser,
      targetItem,
      duplicateItem: duplicateCandidate?.id && duplicateCandidate.id !== targetItem?.id ? duplicateCandidate : targetItem,
      payloadOverride: payload,
    });
  });
}

async function listPendingCatalogSubmissions({ status = 'pending' } = {}) {
  const rows = await listSubmissionRows(status);
  return Promise.all(rows.map((row) => mapSubmissionRowWithLookups(row)));
}

async function approvePendingCatalogSubmission(submissionId, { reviewerId, targetCatalogId = null } = {}) {
  const normalizedId = requireSubmissionId(submissionId);
  const normalizedReviewerId = requireReviewerId(reviewerId);
  const normalizedTargetCatalogId =
    typeof targetCatalogId === 'string' && targetCatalogId.trim() ? targetCatalogId.trim() : null;

  return withTransaction(async (client) => {
    const row = await getSubmissionRowForClient(client, normalizedId);
    if (!row) {
      throw new PendingSubmissionError(`Submission "${normalizedId}" nebyla nalezena.`, 404);
    }
    if (row.submission_status !== 'pending') {
      throw new PendingSubmissionError('Schválit lze jen submission ve stavu pending.', 409);
    }

    const payload = row.payload_json;
    const effectiveTargetId = normalizedTargetCatalogId || row.target_catalog_id || null;
    const targetItem = effectiveTargetId ? await getCatalogRouteForClient(client, effectiveTargetId) : null;
    if (effectiveTargetId && !targetItem) {
      throw new PendingSubmissionError(`Cílová katalogová cesta "${effectiveTargetId}" nebyla nalezena.`, 404);
    }

    const existingItem = effectiveTargetId
      ? targetItem
      : payload.id
        ? await getCatalogRouteForClient(client, payload.id)
        : null;
    const approvedItem = await upsertCatalogEntry(
      client,
      {
        ...payload,
        owner_user_id: row.user_id,
      },
      existingItem,
      effectiveTargetId || payload.id || null
    );

    const reviewResult = await client.query(
      `
        UPDATE pending_catalog_submissions
        SET
          target_catalog_id = $2,
          duplicate_catalog_id = $3,
          submission_status = 'approved',
          approved_catalog_id = $4,
          rejected_reason = NULL,
          updated_at = NOW(),
          reviewed_at = NOW(),
          reviewed_by_admin_id = $5
        WHERE id = $1
        RETURNING *
      `,
      [normalizedId, effectiveTargetId, row.duplicate_catalog_id || null, approvedItem.id, normalizedReviewerId]
    );

    const reviewedRow = reviewResult.rows[0];
    await upsertRoutePublishState(client, {
      userId: row.user_id,
      routeId: payload.route.id,
      bundle: payload,
      published: true,
      publishedCatalogId: approvedItem.id,
      publishedAt: approvedItem.route.updated_at || toIsoString(reviewedRow.reviewed_at),
      uploadedByName: approvedItem.route.uploaded_by_name || payload.route.uploaded_by_name || '',
      catalogRouteId: approvedItem.id,
      catalogSource: approvedItem.source || 'ClimbApp',
      catalogRouteUpdatedAt: approvedItem.route.updated_at || toIsoString(reviewedRow.reviewed_at),
      publishSubmissionId: reviewedRow.id,
      publishSubmissionStatus: 'approved',
      publishSubmissionCreatedAt: toIsoString(reviewedRow.created_at),
      publishSubmissionUpdatedAt: toIsoString(reviewedRow.updated_at),
      publishRejectedReason: null,
    });

    return mapSubmissionRowWithLookups(reviewedRow, {
      targetItem,
      approvedItem,
    });
  });
}

async function rejectPendingCatalogSubmission(submissionId, { reviewerId, reason = '' } = {}) {
  const normalizedId = requireSubmissionId(submissionId);
  const normalizedReviewerId = requireReviewerId(reviewerId);
  const normalizedReason = String(reason || '').trim();
  if (!normalizedReason) {
    throw new PendingSubmissionError('Při zamítnutí je potřeba uvést důvod.', 400);
  }

  return withTransaction(async (client) => {
    const row = await getSubmissionRowForClient(client, normalizedId);
    if (!row) {
      throw new PendingSubmissionError(`Submission "${normalizedId}" nebyla nalezena.`, 404);
    }
    if (row.submission_status !== 'pending') {
      throw new PendingSubmissionError('Zamítnout lze jen submission ve stavu pending.', 409);
    }

    const reviewResult = await client.query(
      `
        UPDATE pending_catalog_submissions
        SET
          submission_status = 'rejected',
          rejected_reason = $2,
          updated_at = NOW(),
          reviewed_at = NOW(),
          reviewed_by_admin_id = $3
        WHERE id = $1
        RETURNING *
      `,
      [normalizedId, normalizedReason, normalizedReviewerId]
    );

    const reviewedRow = reviewResult.rows[0];
    await upsertRoutePublishState(client, {
      userId: row.user_id,
      routeId: row.payload_json?.route?.id,
      bundle: row.payload_json,
      publishSubmissionId: reviewedRow.id,
      publishSubmissionStatus: 'rejected',
      publishSubmissionCreatedAt: toIsoString(reviewedRow.created_at),
      publishSubmissionUpdatedAt: toIsoString(reviewedRow.updated_at),
      publishRejectedReason: normalizedReason,
    });

    return mapSubmissionRowWithLookups(reviewedRow);
  });
}

async function listSubmissionRows(status) {
  const normalizedStatus = normalizeListStatus(status);
  const result = await query(
    `
      SELECT *
      FROM pending_catalog_submissions
      WHERE ($1::TEXT = 'all' OR submission_status = $1)
      ORDER BY
        CASE submission_status
          WHEN 'pending' THEN 0
          WHEN 'rejected' THEN 1
          ELSE 2
        END,
        updated_at DESC,
        created_at DESC
    `,
    [normalizedStatus]
  );

  return result.rows;
}

async function mapSubmissionRowWithLookups(row, overrides = {}) {
  const [authUser, targetItem, duplicateItem, approvedItem, reviewer] = await Promise.all([
    overrides.authUser || getAuthUser(null, row.user_id),
    overrides.targetItem || getCatalogRouteForClient(null, row.target_catalog_id),
    overrides.duplicateItem || getCatalogRouteForClient(null, row.duplicate_catalog_id),
    overrides.approvedItem || getCatalogRouteForClient(null, row.approved_catalog_id),
    getReviewerSummary(row.reviewed_by_admin_id),
  ]);

  return mapSubmissionRow(row, {
    authUser,
    targetItem,
    duplicateItem,
    approvedItem,
    reviewer,
    payloadOverride: overrides.payloadOverride,
  });
}

function mapSubmissionRow(
  row,
  {
    authUser = null,
    targetItem = null,
    duplicateItem = null,
    approvedItem = null,
    reviewer = null,
    payloadOverride = null,
  } = {}
) {
  const payload = payloadOverride || row.payload_json || {};
  const locationParts = [
    payload.area?.name,
    payload.crag?.name,
    payload.sector?.name,
  ].filter((value) => typeof value === 'string' && value.trim());

  return {
    id: row.id,
    userId: row.user_id,
    username: authUser?.username || payload.route?.uploaded_by_name || '',
    email: authUser?.email || '',
    verificationStatus: authUser?.verificationStatus || 'unverified',
    verifiedAt: authUser?.verifiedAt || null,
    verifiedByAdminId: authUser?.verifiedByAdminId || null,
    submissionStatus: row.submission_status,
    targetCatalogId: row.target_catalog_id || null,
    duplicateCatalogId: row.duplicate_catalog_id || null,
    approvedCatalogId: row.approved_catalog_id || null,
    rejectedReason: row.rejected_reason || null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    reviewedAt: toIsoString(row.reviewed_at),
    reviewedByAdminId: row.reviewed_by_admin_id || null,
    reviewedByAdminName: reviewer?.name || null,
    routeLocalId: payload.route?.id || '',
    routeName: payload.route?.name || '',
    routeGrade: payload.route?.grade || '',
    locationLabel: locationParts.length > 0 ? locationParts.join(' > ') : 'Bez bližší lokace',
    payload,
    targetItem,
    duplicateItem,
    approvedItem,
  };
}

async function findReusableSubmission(client, userId, routeId) {
  const result = await client.query(
    `
      SELECT id
      FROM pending_catalog_submissions
      WHERE user_id = $1
        AND payload_json->'route'->>'id' = $2
        AND submission_status IN ('pending', 'rejected')
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `,
    [userId, routeId]
  );

  return result.rows[0] || null;
}

async function getSubmissionRowForClient(client, submissionId) {
  const executor = client || { query };
  const result = await executor.query(
    `
      SELECT *
      FROM pending_catalog_submissions
      WHERE id = $1
      LIMIT 1
    `,
    [submissionId]
  );

  return result.rows[0] || null;
}

async function getCatalogRouteForClient(client, routeId) {
  if (typeof routeId !== 'string' || !routeId.trim()) {
    return null;
  }

  const executor = client || { query };
  const result = await executor.query(
    buildCatalogSelectQuery(`
      WHERE route.id = $1
      ORDER BY route.updated_at DESC, route.id ASC
    `),
    [routeId.trim()]
  );

  return result.rows[0] ? mapCatalogRow(result.rows[0]) : null;
}

async function getAuthUser(client, userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    return null;
  }

  const executor = client || { query };
  const result = await executor.query(
    `
      SELECT user_id, email, username, verification_status, verified_at, verified_by_admin_id
      FROM app_users
      WHERE user_id = $1
      LIMIT 1
    `,
    [userId.trim().toLowerCase()]
  );

  const row = result.rows[0] || null;
  if (!row) {
    return null;
  }

  return {
    userId: row.user_id,
    email: row.email,
    username: row.username,
    verificationStatus: row.verification_status === 'verified' ? 'verified' : 'unverified',
    verifiedAt: toIsoString(row.verified_at),
    verifiedByAdminId: row.verified_by_admin_id || null,
  };
}

async function getReviewerSummary(reviewerId) {
  if (typeof reviewerId !== 'string' || !reviewerId.trim()) {
    return null;
  }

  const result = await query(
    `
      SELECT id, email, name
      FROM admin_users
      WHERE id = $1
      LIMIT 1
    `,
    [reviewerId.trim()]
  );

  return result.rows[0] || null;
}

function sanitizeSubmissionBundle(item) {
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
      updated_at: item.route?.updated_at || now,
      synced: true,
    },
  };
}

function keepRemoteUri(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? value.trim() : null;
}

function buildPublishedCatalogId(routeId) {
  return `published-${String(routeId || '').trim()}`;
}

function createSubmissionId() {
  return 'submission-xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function requireSubmissionId(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PendingSubmissionError('Submission id musí být neprázdný string.', 400);
  }
  return value.trim();
}

function requireReviewerId(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PendingSubmissionError('Chybí reviewer admin id.', 400);
  }
  return value.trim();
}

function normalizeListStatus(value) {
  return value === 'approved' || value === 'rejected' || value === 'all' ? value : 'pending';
}

function toIsoString(value) {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

module.exports = {
  PendingSubmissionError,
  approvePendingCatalogSubmission,
  createPendingCatalogSubmission,
  listPendingCatalogSubmissions,
  rejectPendingCatalogSubmission,
};
