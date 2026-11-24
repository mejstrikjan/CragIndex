const { query, withTransaction } = require('./db');
const {
  buildCatalogDuplicateMatch,
  buildCatalogSelectQuery,
  findCatalogDuplicateCandidate,
  mapCatalogRow,
  upsertCatalogEntry,
} = require('./catalog-model');
const { setCatalogRouteUserRating } = require('./catalog-ratings');
const { attachSubmissionPhotosToRoute } = require('./catalog-photos');
const { upsertRoutePublishState } = require('./store');
const {
  notifyModeratorsAboutSubmission,
  notifySubmissionApproved,
  notifySubmissionRejected,
  notifySubmissionChangesRequested,
} = require('./notification-events');

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

const REVIEW_FIELD_LABELS = {
  route_name: 'Nazev cesty',
  route_grade: 'Obtiznost',
  route_type: 'Typ cesty',
  route_status: 'Stav cesty',
  location: 'Lokace',
  description: 'Popis',
  author_name: 'Autor cesty',
  uploaded_by: 'Nahral do aplikace',
  coordinates: 'GPS souradnice',
};

const REVIEW_FIELD_CODES = new Set(Object.keys(REVIEW_FIELD_LABELS));
const LIST_STATUSES = new Set(['pending', 'approved', 'changes_requested', 'rejected', 'all']);
const REVIEW_ACTIONS = new Set(['approve', 'changes_requested', 'reject']);
const REVIEW_OUTCOMES = new Set([
  'approved',
  'merged_into_existing',
  'changes_requested',
  'duplicate_confirmed',
  'rejected_invalid',
  'rejected',
]);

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
    throw new PendingSubmissionError('Submission vyzaduje userId, username a email.', 400);
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new PendingSubmissionError('Submission vyzaduje route bundle v poli "item".', 400);
  }
  if (!item.route || typeof item.route !== 'object' || Array.isArray(item.route)) {
    throw new PendingSubmissionError('Submission vyzaduje objekt "route".', 400);
  }
  if (!item.area || typeof item.area !== 'object' || Array.isArray(item.area)) {
    throw new PendingSubmissionError('Submission vyzaduje objekt "area".', 400);
  }
  if (typeof item.route.id !== 'string' || !item.route.id.trim()) {
    throw new PendingSubmissionError('Submission musi obsahovat route.id.', 400);
  }

  const requestedTargetCatalogId =
    typeof input.targetCatalogId === 'string' && input.targetCatalogId.trim()
      ? input.targetCatalogId.trim()
      : null;
  const payload = sanitizeSubmissionBundle({
    ...item,
    id: requestedTargetCatalogId || buildPublishedCatalogId(item.route.id),
    source: typeof item.source === 'string' && item.source.trim() ? item.source.trim() : 'ClimbApp',
    source_url: item.source_url || '',
    route: {
      ...item.route,
      uploaded_by_name: username,
    },
  });
  const payloadSignature = stableSerialize(payload);

  // Výsledek transakce i podklady pro moderátorskou notifikaci. Notifikace
  // se posílá až po commitu, aby ji selhání nemohlo vzít s sebou.
  let moderatorNotice = null;

  const submissionResult = await withTransaction(async (client) => {
    const authUser = await getAuthUser(client, userId);
    if (!authUser) {
      throw new PendingSubmissionError('Prihlaseny ucet nebyl nalezen.', 404);
    }

    const existingSubmission = await findReusableSubmission(client, userId, payload.route.id);
    const effectiveTargetCatalogId =
      requestedTargetCatalogId || existingSubmission?.approved_catalog_id || existingSubmission?.target_catalog_id || null;

    let targetItem = null;
    if (effectiveTargetCatalogId) {
      targetItem = await getCatalogRouteForClient(client, effectiveTargetCatalogId);
      if (!targetItem) {
        throw new PendingSubmissionError(
          `Cilova katalogova cesta "${effectiveTargetCatalogId}" nebyla nalezena.`,
          404
        );
      }
    }

    const duplicateCandidate =
      targetItem || (await findCatalogDuplicateCandidate(client, payload, effectiveTargetCatalogId))?.item || null;
    const duplicateCatalogId = duplicateCandidate?.id || null;

    if (existingSubmission) {
      const existingSignature = stableSerialize(existingSubmission.payload_json || {});
      const samePayload = existingSignature === payloadSignature;
      const sameTarget = normalizeNullableText(existingSubmission.target_catalog_id) === normalizeNullableText(effectiveTargetCatalogId);
      const sameDuplicate =
        normalizeNullableText(existingSubmission.duplicate_catalog_id) === normalizeNullableText(duplicateCatalogId);

      if (samePayload && existingSubmission.submission_status === 'pending' && sameTarget && sameDuplicate) {
        // Nic nového ve frontě nepřibylo, takže se moderátorům nic neposílá.
        return mapSubmissionRowWithLookups(existingSubmission, {
          authUser,
          targetItem,
          duplicateItem:
            duplicateCandidate?.id && duplicateCandidate.id !== targetItem?.id ? duplicateCandidate : targetItem,
          payloadOverride: payload,
        });
      }

      if (
        samePayload &&
        (existingSubmission.submission_status === 'changes_requested' || existingSubmission.submission_status === 'rejected')
      ) {
        throw new PendingSubmissionError(
          'Moderátor vrátil submission k úpravě. Nejdřív upravte cestu a pak ji pošlete znovu.',
          409
        );
      }
    }

    const nextRevisionNumber = Number(existingSubmission?.revision_number || 0) + 1;
    const result = existingSubmission
      ? await client.query(
          `
            UPDATE pending_catalog_submissions
            SET
              target_catalog_id = $2,
              duplicate_catalog_id = $3,
              submission_status = 'pending',
              payload_json = $4,
              rejected_reason = NULL,
              review_outcome = NULL,
              review_comment = NULL,
              review_field_codes = '[]'::jsonb,
              revision_number = $5,
              updated_at = NOW(),
              reviewed_at = NULL,
              reviewed_by_admin_id = NULL
            WHERE id = $1
            RETURNING *
          `,
          [existingSubmission.id, effectiveTargetCatalogId, duplicateCatalogId, payload, nextRevisionNumber]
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
              review_outcome,
              review_comment,
              review_field_codes,
              revision_number,
              created_at,
              updated_at,
              reviewed_at,
              reviewed_by_admin_id
            )
            VALUES ($1, $2, $3, $4, 'pending', $5, NULL, NULL, NULL, NULL, '[]'::jsonb, 1, NOW(), NOW(), NULL, NULL)
            RETURNING *
          `,
          [createEntityId('submission'), userId, effectiveTargetCatalogId, duplicateCatalogId, payload]
        );

    const submission = result.rows[0];
    await recordSubmissionRevision(client, submission, {
      routeLocalId: payload.route.id,
      payload,
      targetCatalogId: effectiveTargetCatalogId,
      duplicateCatalogId,
    });

    await upsertRoutePublishState(client, {
      userId,
      routeId: payload.route.id,
      bundle: payload,
      publishSubmissionId: submission.id,
      publishSubmissionStatus: 'pending',
      publishSubmissionCreatedAt: toIsoString(submission.created_at),
      publishSubmissionUpdatedAt: toIsoString(submission.updated_at),
      publishRejectedReason: null,
      publishReviewOutcome: null,
      publishReviewComment: null,
      publishReviewFieldCodes: null,
      publishReviewedAt: null,
      publishSubmissionRevision: Number(submission.revision_number || 1),
    });

    moderatorNotice = {
      submissionId: submission.id,
      routeName: payload.route?.name || payload.route?.id || submission.id,
      submitterName: username,
      ...(await buildSubmissionFlag(client, {
        userId,
        duplicateCatalogId,
        verificationStatus: authUser.verificationStatus,
      })),
    };

    return mapSubmissionRowWithLookups(submission, {
      authUser,
      targetItem,
      duplicateItem:
        duplicateCandidate?.id && duplicateCandidate.id !== targetItem?.id ? duplicateCandidate : targetItem,
      payloadOverride: payload,
      client,
    });
  });

  if (moderatorNotice) {
    try {
      await notifyModeratorsAboutSubmission(moderatorNotice);
    } catch (error) {
      console.error('[pending-submissions] failed to notify moderators:', error.message);
    }
  }

  return submissionResult;
}

/**
 * Rozhodne, jestli návrh jde do fronty jako běžný, nebo jako podezřelý.
 *
 * Podezřelý je návrh, který míří na existující katalogovou cestu (duplicita),
 * nebo přišel od neověřeného uživatele s historií zamítnutých návrhů - obojí
 * stojí moderátora víc času, takže se mu to řekne dopředu.
 */
async function buildSubmissionFlag(client, { userId, duplicateCatalogId, verificationStatus }) {
  if (duplicateCatalogId) {
    return { flagged: true, flagReason: 'Návrh se kryje s existující katalogovou cestou.' };
  }

  if (verificationStatus === 'verified') {
    return { flagged: false, flagReason: null };
  }

  const result = await client.query(
    `
      SELECT COUNT(*)::INTEGER AS rejected_count
      FROM pending_catalog_submissions
      WHERE user_id = $1 AND submission_status = 'rejected'
    `,
    [userId]
  );
  const rejectedCount = Number(result.rows[0]?.rejected_count || 0);

  return rejectedCount >= 2
    ? {
        flagged: true,
        flagReason: `Autor má ${rejectedCount} zamítnutých návrhů a není ověřený.`,
      }
    : { flagged: false, flagReason: null };
}

async function listPendingCatalogSubmissions({ status = 'pending' } = {}) {
  const rows = await listSubmissionRows(status);
  return Promise.all(rows.map((row) => mapSubmissionRowWithLookups(row)));
}

async function previewPendingCatalogSubmissionComparison(submissionId, { targetCatalogId = null, fieldCodes = [] } = {}) {
  const normalizedId = requireSubmissionId(submissionId);
  const normalizedTargetCatalogId = normalizeNullableText(targetCatalogId);
  const row = await getSubmissionRowForClient(null, normalizedId);
  if (!row) {
    throw new PendingSubmissionError(`Submission "${normalizedId}" nebyla nalezena.`, 404);
  }

  const payload = row.payload_json || {};
  const comparison = await resolveSubmissionComparison(row, {
    client: null,
    targetCatalogId: normalizedTargetCatalogId,
  });

  if (normalizedTargetCatalogId && !comparison.targetItem) {
    throw new PendingSubmissionError(
      `Cílová katalogová cesta "${normalizedTargetCatalogId}" nebyla nalezena.`,
      404
    );
  }

  return buildSubmissionPreview(payload, comparison, fieldCodes);
}

async function approvePendingCatalogSubmission(
  submissionId,
  { reviewerId, targetCatalogId = null, comment = '', fieldCodes = [], outcome = null } = {}
) {
  return reviewPendingCatalogSubmission(submissionId, {
    reviewerId,
    action: 'approve',
    targetCatalogId,
    comment,
    fieldCodes,
    outcome,
  });
}

async function requestChangesForPendingCatalogSubmission(
  submissionId,
  { reviewerId, targetCatalogId = null, comment = '', fieldCodes = [], outcome = null } = {}
) {
  return reviewPendingCatalogSubmission(submissionId, {
    reviewerId,
    action: 'changes_requested',
    targetCatalogId,
    comment,
    fieldCodes,
    outcome,
  });
}

async function rejectPendingCatalogSubmission(
  submissionId,
  { reviewerId, targetCatalogId = null, reason = '', comment = '', fieldCodes = [], outcome = null } = {}
) {
  return reviewPendingCatalogSubmission(submissionId, {
    reviewerId,
    action: 'reject',
    targetCatalogId,
    comment: comment || reason,
    fieldCodes,
    outcome,
  });
}

async function reviewPendingCatalogSubmission(
  submissionId,
  { reviewerId, action, targetCatalogId = null, comment = '', fieldCodes = [], outcome = null } = {}
) {
  return withTransaction(async (client) =>
    reviewPendingCatalogSubmissionWithClient(client, submissionId, {
      reviewerId,
      action,
      targetCatalogId,
      comment,
      fieldCodes,
      outcome,
    })
  );
}

async function reviewPendingCatalogSubmissionWithClient(
  client,
  submissionId,
  { reviewerId, action, targetCatalogId = null, comment = '', fieldCodes = [], outcome = null } = {}
) {
  const normalizedId = requireSubmissionId(submissionId);
  const normalizedAction = requireReviewAction(action);
  const normalizedReviewerId = requireReviewerId(reviewerId);
  const normalizedTargetCatalogId =
    typeof targetCatalogId === 'string' && targetCatalogId.trim() ? targetCatalogId.trim() : null;
  const normalizedComment = String(comment || '').trim();
  const normalizedFieldCodes = normalizeReviewFieldCodes(fieldCodes);

  if (normalizedAction !== 'approve' && !normalizedComment) {
    throw new PendingSubmissionError('Při vrácení k úpravě nebo zamítnutí je potřeba uvést komentář.', 400);
  }

  const row = await getSubmissionRowForClient(client, normalizedId);
  if (!row) {
    throw new PendingSubmissionError(`Submission "${normalizedId}" nebyla nalezena.`, 404);
  }
  if (row.submission_status !== 'pending') {
    throw new PendingSubmissionError('Moderovat lze jen submission ve stavu pending.', 409);
  }

  const payload = row.payload_json || {};
  const effectiveTargetCatalogId =
    normalizedTargetCatalogId || row.target_catalog_id || row.approved_catalog_id || null;
  const targetItem = effectiveTargetCatalogId ? await getCatalogRouteForClient(client, effectiveTargetCatalogId) : null;
  if (effectiveTargetCatalogId && !targetItem) {
    throw new PendingSubmissionError(
      `Cílová katalogová cesta "${effectiveTargetCatalogId}" nebyla nalezena.`,
      404
    );
  }

  const resolvedOutcome = resolveReviewOutcome({
    action: normalizedAction,
    outcome,
    targetCatalogId: effectiveTargetCatalogId,
    duplicateCatalogId: row.duplicate_catalog_id || null,
  });
  const changedSubmissionFieldCodes = targetItem
    ? buildSubmissionDiff(payload, targetItem)
        .filter((entry) => entry.changed)
        .map((entry) => entry.fieldCode)
    : [];

  let approvedItem = null;
  let nextSubmissionStatus = 'pending';
  let nextApprovedCatalogId = row.approved_catalog_id || null;
  const shouldMergeSelectedFields = Boolean(normalizedAction === 'approve' && targetItem && normalizedFieldCodes.length > 0);
  const selectedFieldsCoverAllChanges =
    shouldMergeSelectedFields &&
    changedSubmissionFieldCodes.every((fieldCode) => normalizedFieldCodes.includes(fieldCode));

  if (normalizedAction === 'approve') {
    const existingItem = effectiveTargetCatalogId
      ? targetItem
      : payload.id
        ? await getCatalogRouteForClient(client, payload.id)
        : null;
    const approvalCatalogInput = buildApprovedCatalogInput({
      payload,
      existingItem,
      fieldCodes: normalizedFieldCodes,
      ownerUserId: row.user_id,
    });
    approvalCatalogInput.version_actor_admin_id = normalizedReviewerId;
    approvalCatalogInput.version_source_kind = 'submission_review';
    approvalCatalogInput.version_submission_id = row.id;
    approvalCatalogInput.version_reason = normalizedComment || resolvedOutcome || null;
    approvedItem = await upsertCatalogEntry(
      client,
      approvalCatalogInput,
      existingItem,
      effectiveTargetCatalogId || payload.id || null
    );
    if (typeof payload.route?.rating === 'number' && payload.route.rating >= 1 && payload.route.rating <= 5) {
      await setCatalogRouteUserRating(client, {
        catalogRouteId: approvedItem.id,
        userId: row.user_id,
        rating: payload.route.rating,
      });
    }
    // Fotky nahrané k návrhu se přepojí na cestu, která z něj vznikla.
    // Bez tohohle by schválená cesta zůstala bez fotky, protože v payloadu
    // návrhu je lokální `photo_uri` vynulované - adresa souboru z cizího
    // telefonu je pro ostatní k ničemu.
    await attachSubmissionPhotosToRoute(client, row.id, approvedItem.id);
    nextSubmissionStatus = 'approved';
    nextApprovedCatalogId = approvedItem.id;
  } else if (normalizedAction === 'changes_requested') {
    nextSubmissionStatus = 'changes_requested';
  } else {
    nextSubmissionStatus = 'rejected';
  }

  const reviewResult = await client.query(
    `
      UPDATE pending_catalog_submissions
      SET
        target_catalog_id = $2,
        duplicate_catalog_id = $3,
        submission_status = $4,
        approved_catalog_id = $5,
        rejected_reason = $6,
        review_outcome = $7,
        review_comment = $8,
        review_field_codes = $9,
        updated_at = NOW(),
        reviewed_at = NOW(),
        reviewed_by_admin_id = $10
      WHERE id = $1
      RETURNING *
    `,
    [
      normalizedId,
      effectiveTargetCatalogId,
      row.duplicate_catalog_id || null,
      nextSubmissionStatus,
      nextApprovedCatalogId,
      normalizedAction === 'approve' ? null : normalizedComment,
      resolvedOutcome,
      normalizedComment || null,
      JSON.stringify(normalizedFieldCodes),
      normalizedReviewerId,
    ]
  );

  const reviewedRow = reviewResult.rows[0];
  await recordSubmissionReview(client, reviewedRow, {
    action: normalizedAction,
    outcome: resolvedOutcome,
    reviewerId: normalizedReviewerId,
    comment: normalizedComment || null,
    fieldCodes: normalizedFieldCodes,
    targetCatalogId: effectiveTargetCatalogId,
    approvedCatalogId: nextApprovedCatalogId,
  });

  if (normalizedAction === 'approve') {
    await upsertRoutePublishState(client, {
      userId: row.user_id,
      routeId: payload.route?.id,
      bundle: payload,
      published: true,
      publishedCatalogId: approvedItem.id,
      publishedAt: approvedItem.route.updated_at || toIsoString(reviewedRow.reviewed_at),
      uploadedByName: approvedItem.route.uploaded_by_name || payload.route?.uploaded_by_name || '',
      catalogRouteId: approvedItem.id,
      catalogSource: approvedItem.source || 'ClimbApp',
      catalogRouteUpdatedAt: shouldMergeSelectedFields && !selectedFieldsCoverAllChanges
        ? targetItem?.route?.updated_at || null
        : approvedItem.route.updated_at || toIsoString(reviewedRow.reviewed_at),
      publishSubmissionId: reviewedRow.id,
      publishSubmissionStatus: 'approved',
      publishSubmissionCreatedAt: toIsoString(reviewedRow.created_at),
      publishSubmissionUpdatedAt: toIsoString(reviewedRow.updated_at),
      publishRejectedReason: null,
      publishReviewOutcome: resolvedOutcome,
      publishReviewComment: normalizedComment || null,
      publishReviewFieldCodes: normalizedFieldCodes,
      publishReviewedAt: toIsoString(reviewedRow.reviewed_at),
      publishSubmissionRevision: Number(reviewedRow.revision_number || 1),
    });
  } else {
    await upsertRoutePublishState(client, {
      userId: row.user_id,
      routeId: payload.route?.id,
      bundle: payload,
      publishSubmissionId: reviewedRow.id,
      publishSubmissionStatus: nextSubmissionStatus,
      publishSubmissionCreatedAt: toIsoString(reviewedRow.created_at),
      publishSubmissionUpdatedAt: toIsoString(reviewedRow.updated_at),
      publishRejectedReason: normalizedComment || null,
      publishReviewOutcome: resolvedOutcome,
      publishReviewComment: normalizedComment || null,
      publishReviewFieldCodes: normalizedFieldCodes,
      publishReviewedAt: toIsoString(reviewedRow.reviewed_at),
      publishSubmissionRevision: Number(reviewedRow.revision_number || 1),
    });
  }

  // Send notification to user about review result
  const routeName = payload.route?.name || 'Neznámá cesta';
  try {
    if (normalizedAction === 'approve') {
      await notifySubmissionApproved({
        userId: row.user_id,
        submissionId: reviewedRow.id,
        routeName,
        catalogRouteId: approvedItem?.id || null,
      });
    } else if (normalizedAction === 'changes_requested') {
      await notifySubmissionChangesRequested({
        userId: row.user_id,
        submissionId: reviewedRow.id,
        routeName,
        comment: normalizedComment,
      });
    } else if (normalizedAction === 'reject') {
      await notifySubmissionRejected({
        userId: row.user_id,
        submissionId: reviewedRow.id,
        routeName,
        reason: normalizedComment,
      });
    }
  } catch (notificationError) {
    console.error('[pending-submissions] failed to send notification:', notificationError.message);
  }

  return mapSubmissionRowWithLookups(reviewedRow, {
    targetItem,
    approvedItem,
    client,
  });
}

async function bulkReviewPendingCatalogSubmissions({
  submissionIds,
  reviewerId,
  action,
  targetCatalogId = null,
  comment = '',
  fieldCodes = [],
  outcome = null,
} = {}) {
  if (!Array.isArray(submissionIds) || submissionIds.length === 0) {
    throw new PendingSubmissionError('Bulk review vyžaduje neprázdné pole submissionIds.', 400);
  }

  const ids = Array.from(
    new Set(
      submissionIds
        .map((value) => (typeof value === 'string' && value.trim() ? value.trim() : ''))
        .filter(Boolean)
    )
  );

  if (ids.length === 0) {
    throw new PendingSubmissionError('Bulk review neobsahuje žádné platné submission id.', 400);
  }

  const normalizedAction = requireReviewAction(action);

  return withTransaction(async (client) => {
    const items = [];
    for (const submissionId of ids) {
      items.push(
        await reviewPendingCatalogSubmissionWithClient(client, submissionId, {
          action: normalizedAction,
          reviewerId,
          targetCatalogId,
          comment,
          fieldCodes,
          outcome,
        })
      );
    }
    return items;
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
          WHEN 'changes_requested' THEN 1
          WHEN 'approved' THEN 2
          WHEN 'rejected' THEN 3
          ELSE 4
        END,
        updated_at DESC,
        created_at DESC
    `,
    [normalizedStatus]
  );

  return result.rows;
}

async function mapSubmissionRowWithLookups(row, overrides = {}) {
  const payload = overrides.payloadOverride || row.payload_json || {};
  const client = overrides.client || null;
  const [authUser, reviewer, revisions, reviews, comparison] = await Promise.all([
    overrides.authUser || getAuthUser(client, row.user_id),
    getReviewerSummary(client, row.reviewed_by_admin_id),
    getSubmissionRevisionRows(row.id, client),
    getSubmissionReviewRows(row.id, client),
    resolveSubmissionComparison(row, {
      client,
      comparisonOverrides: overrides,
    }),
  ]);
  const [reviewHistory, revisionHistory] = await Promise.all([
    mapSubmissionReviewRows(reviews, client),
    mapSubmissionRevisionRows(revisions, client),
  ]);

  return mapSubmissionRow(row, {
    authUser,
    targetItem: comparison.targetItem,
    duplicateItem: comparison.duplicateItem,
    approvedItem: comparison.approvedItem,
    reviewer,
    payloadOverride: payload,
    reviewHistory,
    revisions: revisionHistory,
    comparison,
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
    reviewHistory = [],
    revisions = [],
    comparison = null,
  } = {}
) {
  const payload = payloadOverride || row.payload_json || {};
  const locationParts = [payload.area?.name, payload.crag?.name, payload.sector?.name].filter(
    (value) => typeof value === 'string' && value.trim()
  );
  const reviewFieldCodes = normalizeReviewFieldCodes(row.review_field_codes || []);
  const comparisonSnapshot = buildSubmissionPreview(payload, comparison || {}, reviewFieldCodes);
  const duplicateMatch =
    !targetItem && duplicateItem ? buildCatalogDuplicateMatch(payload, duplicateItem) : null;

  return {
    id: row.id,
    userId: row.user_id,
    username: authUser?.username || payload.route?.uploaded_by_name || '',
    email: authUser?.email || '',
    verificationStatus: authUser?.verificationStatus || 'unverified',
    verifiedAt: authUser?.verifiedAt || null,
    verifiedByAdminId: authUser?.verifiedByAdminId || null,
    submissionStatus: row.submission_status,
    reviewOutcome: normalizeReviewOutcomeValue(row.review_outcome),
    reviewComment: row.review_comment || null,
    reviewFieldCodes,
    targetCatalogId: row.target_catalog_id || null,
    duplicateCatalogId: row.duplicate_catalog_id || null,
    approvedCatalogId: row.approved_catalog_id || null,
    rejectedReason: row.rejected_reason || null,
    revisionNumber: Number(row.revision_number || 1),
    revisionCount: revisions.length || Number(row.revision_number || 1),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    reviewedAt: toIsoString(row.reviewed_at),
    reviewedByAdminId: row.reviewed_by_admin_id || null,
    reviewedByAdminName: reviewer?.name || null,
    routeLocalId: payload.route?.id || '',
    routeName: payload.route?.name || '',
    routeGrade: payload.route?.grade || '',
    locationLabel: locationParts.length > 0 ? locationParts.join(' > ') : 'Bez blizsi lokace',
    payload,
    targetItem,
    duplicateItem,
    duplicateMatch,
    approvedItem,
    comparisonCatalogId: comparisonSnapshot.comparisonCatalogId,
    comparisonItem: comparisonSnapshot.comparisonItem,
    comparisonMode: comparisonSnapshot.comparisonMode,
    diff: comparisonSnapshot.diff,
    suggestedReviewFieldCodes: comparisonSnapshot.suggestedReviewFieldCodes,
    reviewHistory,
    revisions,
  };
}

async function resolveSubmissionComparison(
  row,
  { client = null, targetCatalogId = null, comparisonOverrides = {} } = {}
) {
  const hasTargetItemOverride = Object.prototype.hasOwnProperty.call(comparisonOverrides, 'targetItem');
  const hasDuplicateItemOverride = Object.prototype.hasOwnProperty.call(comparisonOverrides, 'duplicateItem');
  const hasApprovedItemOverride = Object.prototype.hasOwnProperty.call(comparisonOverrides, 'approvedItem');
  const effectiveTargetCatalogId =
    normalizeNullableText(targetCatalogId) || row.target_catalog_id || row.approved_catalog_id || null;

  const [resolvedTargetItem, resolvedDuplicateItem, resolvedApprovedItem] = await Promise.all([
    hasTargetItemOverride
      ? Promise.resolve(comparisonOverrides.targetItem || null)
      : getCatalogRouteForClient(client, effectiveTargetCatalogId),
    hasDuplicateItemOverride
      ? Promise.resolve(comparisonOverrides.duplicateItem || null)
      : getCatalogRouteForClient(client, row.duplicate_catalog_id),
    hasApprovedItemOverride
      ? Promise.resolve(comparisonOverrides.approvedItem || null)
      : getCatalogRouteForClient(client, row.approved_catalog_id),
  ]);

  if (resolvedTargetItem) {
    return {
      effectiveTargetCatalogId,
      targetItem: resolvedTargetItem,
      duplicateItem: resolvedDuplicateItem,
      approvedItem: resolvedApprovedItem,
      comparisonMode: 'target_catalog',
      comparisonItem: resolvedTargetItem,
      comparisonCatalogId: resolvedTargetItem.id,
    };
  }

  if (resolvedDuplicateItem) {
    return {
      effectiveTargetCatalogId,
      targetItem: resolvedTargetItem,
      duplicateItem: resolvedDuplicateItem,
      approvedItem: resolvedApprovedItem,
      comparisonMode: 'duplicate_candidate',
      comparisonItem: resolvedDuplicateItem,
      comparisonCatalogId: resolvedDuplicateItem.id,
    };
  }

  if (resolvedApprovedItem) {
    return {
      effectiveTargetCatalogId,
      targetItem: resolvedTargetItem,
      duplicateItem: resolvedDuplicateItem,
      approvedItem: resolvedApprovedItem,
      comparisonMode: 'approved_catalog',
      comparisonItem: resolvedApprovedItem,
      comparisonCatalogId: resolvedApprovedItem.id,
    };
  }

  return {
    effectiveTargetCatalogId,
    targetItem: resolvedTargetItem,
    duplicateItem: resolvedDuplicateItem,
    approvedItem: resolvedApprovedItem,
    comparisonMode: 'new_submission',
    comparisonItem: null,
    comparisonCatalogId: null,
  };
}

function buildSubmissionComparisonPreview(payload, comparison = {}) {
  const diff = buildSubmissionDiff(payload, comparison.comparisonItem || null);
  return {
    targetCatalogId: comparison.effectiveTargetCatalogId || null,
    targetItem: comparison.targetItem || null,
    duplicateItem: comparison.duplicateItem || null,
    approvedItem: comparison.approvedItem || null,
    comparisonMode: comparison.comparisonMode || 'new_submission',
    comparisonCatalogId: comparison.comparisonCatalogId || null,
    comparisonItem: comparison.comparisonItem || null,
    diff,
    suggestedReviewFieldCodes: diff.filter((entry) => entry.changed).map((entry) => entry.fieldCode),
  };
}

function buildSubmissionPreview(payload, comparison = {}, fieldCodes = []) {
  const comparisonPreview = buildSubmissionComparisonPreview(payload, comparison);
  return {
    ...comparisonPreview,
    mergePreview: buildSubmissionMergePreview({
      payload,
      comparison,
      fieldCodes,
    }),
  };
}

async function findReusableSubmission(client, userId, routeId) {
  const result = await client.query(
    `
      SELECT *
      FROM pending_catalog_submissions
      WHERE user_id = $1
        AND payload_json->'route'->>'id' = $2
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

async function getReviewerSummary(client, reviewerId) {
  if (typeof reviewerId !== 'string' || !reviewerId.trim()) {
    return null;
  }

  const executor = client || { query };
  const result = await executor.query(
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

async function getSubmissionRevisionRows(submissionId, client = null) {
  if (typeof submissionId !== 'string' || !submissionId.trim()) {
    return [];
  }

  const executor = client || { query };
  const result = await executor.query(
    `
      SELECT *
      FROM pending_catalog_submission_revisions
      WHERE submission_id = $1
      ORDER BY revision_number DESC, submitted_at DESC
    `,
    [submissionId.trim()]
  );

  return result.rows;
}

async function getSubmissionReviewRows(submissionId, client = null) {
  if (typeof submissionId !== 'string' || !submissionId.trim()) {
    return [];
  }

  const executor = client || { query };
  const result = await executor.query(
    `
      SELECT *
      FROM pending_catalog_submission_reviews
      WHERE submission_id = $1
      ORDER BY created_at DESC
    `,
    [submissionId.trim()]
  );

  return result.rows;
}

async function mapSubmissionRevisionRows(rows, client = null) {
  const revisions = await Promise.all(
    rows.map(async (row) => {
      const [targetItem, duplicateItem] = await Promise.all([
        getCatalogRouteForClient(client, row.target_catalog_id),
        getCatalogRouteForClient(client, row.duplicate_catalog_id),
      ]);
      return {
        id: row.id,
        revisionNumber: Number(row.revision_number || 1),
        routeLocalId: row.route_local_id || '',
        submittedAt: toIsoString(row.submitted_at),
        targetCatalogId: row.target_catalog_id || null,
        duplicateCatalogId: row.duplicate_catalog_id || null,
        targetItem,
        duplicateItem,
        payload: row.payload_json || {},
      };
    })
  );

  return revisions.map((revision, index) => {
    const previousRevision = revisions[index + 1] || null;
    const diffFromPrevious = buildRevisionDiff(revision, previousRevision);
    const comparisonPreview = buildSubmissionComparisonPreview(revision.payload || {}, {
      effectiveTargetCatalogId: revision.targetCatalogId || null,
      targetItem: revision.targetItem || null,
      duplicateItem: revision.duplicateItem || null,
      approvedItem: null,
      comparisonMode: revision.targetItem
        ? 'target_catalog'
        : revision.duplicateItem
          ? 'duplicate_candidate'
          : 'new_submission',
      comparisonCatalogId: revision.targetItem?.id || revision.duplicateItem?.id || null,
      comparisonItem: revision.targetItem || revision.duplicateItem || null,
    });
    return {
      ...revision,
      previousRevisionNumber: previousRevision?.revisionNumber || null,
      comparisonMode: comparisonPreview.comparisonMode,
      comparisonCatalogId: comparisonPreview.comparisonCatalogId,
      comparisonItem: comparisonPreview.comparisonItem,
      diffAgainstCatalog: comparisonPreview.diff,
      diffFromPrevious,
      changedFieldCodes: diffFromPrevious.map((entry) => entry.fieldCode),
      changedFieldCount: diffFromPrevious.length,
    };
  });
}

async function mapSubmissionReviewRows(rows, client = null) {
  return Promise.all(
    rows.map(async (row) => {
      const reviewer = await getReviewerSummary(client, row.reviewer_admin_id);
      return {
        id: row.id,
        action: row.action,
        outcome: normalizeReviewOutcomeValue(row.outcome),
        comment: row.comment || null,
        fieldCodes: normalizeReviewFieldCodes(row.field_codes || []),
        targetCatalogId: row.target_catalog_id || null,
        approvedCatalogId: row.approved_catalog_id || null,
        reviewerId: row.reviewer_admin_id || null,
        reviewerName: reviewer?.name || null,
        createdAt: toIsoString(row.created_at),
      };
    })
  );
}

async function recordSubmissionRevision(
  client,
  submissionRow,
  { routeLocalId, payload, targetCatalogId = null, duplicateCatalogId = null } = {}
) {
  await client.query(
    `
      INSERT INTO pending_catalog_submission_revisions (
        id,
        submission_id,
        revision_number,
        route_local_id,
        payload_json,
        submitted_at,
        submitter_user_id,
        target_catalog_id,
        duplicate_catalog_id
      )
      VALUES ($1, $2, $3, $4, $5, NOW(), $6, $7, $8)
      ON CONFLICT (submission_id, revision_number)
      DO UPDATE SET
        route_local_id = EXCLUDED.route_local_id,
        payload_json = EXCLUDED.payload_json,
        submitted_at = EXCLUDED.submitted_at,
        submitter_user_id = EXCLUDED.submitter_user_id,
        target_catalog_id = EXCLUDED.target_catalog_id,
        duplicate_catalog_id = EXCLUDED.duplicate_catalog_id
    `,
    [
      createEntityId('submission-revision'),
      submissionRow.id,
      Number(submissionRow.revision_number || 1),
      routeLocalId,
      payload,
      submissionRow.user_id,
      targetCatalogId,
      duplicateCatalogId,
    ]
  );
}

async function recordSubmissionReview(
  client,
  submissionRow,
  { action, outcome, reviewerId, comment = null, fieldCodes = [], targetCatalogId = null, approvedCatalogId = null } = {}
) {
  await client.query(
    `
      INSERT INTO pending_catalog_submission_reviews (
        id,
        submission_id,
        revision_number,
        reviewer_admin_id,
        action,
        outcome,
        comment,
        field_codes,
        target_catalog_id,
        approved_catalog_id,
        created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
    `,
    [
      createEntityId('submission-review'),
      submissionRow.id,
      Number(submissionRow.revision_number || 1),
      reviewerId,
      action,
      outcome,
      comment,
      JSON.stringify(normalizeReviewFieldCodes(fieldCodes)),
      targetCatalogId,
      approvedCatalogId,
    ]
  );
}

function buildSubmissionDiff(payload, comparisonItem) {
  const comparisonPayload = comparisonItem
    ? {
        area: comparisonItem.area || null,
        crag: comparisonItem.crag || null,
        sector: comparisonItem.sector || null,
        route: comparisonItem.route || null,
      }
    : null;

  return buildBundleDiff(comparisonPayload, payload);
}

function buildApprovedCatalogInput({ payload, existingItem, fieldCodes = [], ownerUserId = null } = {}) {
  const normalizedFieldCodes = normalizeReviewFieldCodes(fieldCodes);
  if (!existingItem || normalizedFieldCodes.length === 0) {
    return {
      ...payload,
      owner_user_id: ownerUserId,
    };
  }

  const merged = cloneValue(existingItem);
  merged.source = payload?.source || merged.source;
  merged.source_url = payload?.source_url || merged.source_url;

  for (const fieldCode of normalizedFieldCodes) {
    applyApprovedSubmissionField(merged, payload, fieldCode);
  }

  return {
    ...merged,
    owner_user_id: ownerUserId,
  };
}

function buildSubmissionMergePreview({ payload, comparison = {}, fieldCodes = [] } = {}) {
  const normalizedFieldCodes = normalizeReviewFieldCodes(fieldCodes);
  const targetItem = comparison?.targetItem || null;
  const duplicateItem = comparison?.duplicateItem || null;
  const hasTargetItem = Boolean(targetItem);
  const mode = !hasTargetItem
    ? 'new_catalog_entry'
    : normalizedFieldCodes.length > 0
      ? 'selected_fields'
      : 'full_revision';
  const mergedItem = hasTargetItem
    ? buildApprovedCatalogInput({
        payload,
        existingItem: targetItem,
        fieldCodes: normalizedFieldCodes,
        ownerUserId: null,
      })
    : cloneValue(payload || {});
  const diff = hasTargetItem
    ? buildBundleDiff(targetItem, mergedItem)
    : buildBundleDiff(null, mergedItem);

  return {
    mode,
    appliedFieldCodes: normalizedFieldCodes,
    hasTargetItem,
    targetCatalogId: targetItem?.id || null,
    duplicateCatalogId: duplicateItem?.id || null,
    item: mergedItem,
    diff,
  };
}

function applyApprovedSubmissionField(targetItem, payload, fieldCode) {
  if (!targetItem || !payload) {
    return;
  }

  if (fieldCode === 'route_name') {
    targetItem.route = {
      ...targetItem.route,
      name: payload.route?.name || targetItem.route?.name || '',
    };
    return;
  }

  if (fieldCode === 'route_grade') {
    targetItem.route = {
      ...targetItem.route,
      grade: payload.route?.grade || '',
      grade_system: payload.route?.grade_system || '',
      grade_index: payload.route?.grade_index ?? null,
    };
    return;
  }

  if (fieldCode === 'route_type') {
    targetItem.route = {
      ...targetItem.route,
      type: payload.route?.type || targetItem.route?.type || '',
      rock_type: payload.route?.rock_type || '',
      indoor_color: payload.route?.indoor_color || '',
    };
    return;
  }

  if (fieldCode === 'route_status') {
    targetItem.route = {
      ...targetItem.route,
      route_status: payload.route?.route_status || '',
    };
    return;
  }

  if (fieldCode === 'location') {
    targetItem.area = cloneValue(payload.area || targetItem.area || null);
    targetItem.crag = payload.crag ? cloneValue(payload.crag) : null;
    targetItem.sector = payload.sector ? cloneValue(payload.sector) : null;
    targetItem.route = {
      ...targetItem.route,
      area_id: payload.area?.id || null,
      crag_id: payload.crag?.id || null,
      sector_id: payload.sector?.id || null,
    };
    return;
  }

  if (fieldCode === 'description') {
    targetItem.route = {
      ...targetItem.route,
      description: payload.route?.description || '',
    };
    return;
  }

  if (fieldCode === 'author_name') {
    targetItem.route = {
      ...targetItem.route,
      author_name: payload.route?.author_name || '',
    };
    return;
  }

  if (fieldCode === 'uploaded_by') {
    targetItem.route = {
      ...targetItem.route,
      uploaded_by_name: payload.route?.uploaded_by_name || '',
    };
    return;
  }

  if (fieldCode === 'coordinates') {
    targetItem.route = {
      ...targetItem.route,
      latitude: payload.route?.latitude ?? null,
      longitude: payload.route?.longitude ?? null,
    };
  }
}

function buildRevisionDiff(revision, previousRevision) {
  if (!revision || !previousRevision) {
    return [];
  }

  return [
    buildDiffEntry(
      'target_catalog',
      'Target katalog',
      buildCatalogReferenceText(previousRevision.targetItem, previousRevision.targetCatalogId),
      buildCatalogReferenceText(revision.targetItem, revision.targetCatalogId)
    ),
    buildDiffEntry(
      'duplicate_candidate',
      'Duplicate kandidát',
      buildCatalogReferenceText(previousRevision.duplicateItem, previousRevision.duplicateCatalogId),
      buildCatalogReferenceText(revision.duplicateItem, revision.duplicateCatalogId)
    ),
    ...buildBundleDiff(previousRevision.payload || {}, revision.payload || {}),
  ].filter((entry) => entry.changed);
}

function buildBundleDiff(currentBundleLike, proposedBundleLike) {
  return [
    buildDiffEntry('route_name', 'Nazev cesty', currentBundleLike?.route?.name, proposedBundleLike?.route?.name),
    buildDiffEntry('route_grade', 'Obtiznost', currentBundleLike?.route?.grade, proposedBundleLike?.route?.grade),
    buildDiffEntry('route_type', 'Typ cesty', currentBundleLike?.route?.type, proposedBundleLike?.route?.type),
    buildDiffEntry(
      'route_status',
      'Stav cesty',
      formatRouteStatusLabel(currentBundleLike?.route?.route_status),
      formatRouteStatusLabel(proposedBundleLike?.route?.route_status)
    ),
    buildDiffEntry('location', 'Lokace', buildLocationLabel(currentBundleLike), buildLocationLabel(proposedBundleLike)),
    buildDiffEntry('description', 'Popis', currentBundleLike?.route?.description, proposedBundleLike?.route?.description),
    buildDiffEntry('author_name', 'Autor cesty', currentBundleLike?.route?.author_name, proposedBundleLike?.route?.author_name),
    buildDiffEntry('uploaded_by', 'Nahral do aplikace', currentBundleLike?.route?.uploaded_by_name, proposedBundleLike?.route?.uploaded_by_name),
    buildDiffEntry(
      'coordinates',
      'GPS souradnice',
      buildCoordinateLabel(currentBundleLike?.route),
      buildCoordinateLabel(proposedBundleLike?.route)
    ),
  ];
}

function buildDiffEntry(fieldCode, label, currentValue, proposedValue) {
  const normalizedCurrent = normalizeComparableValue(currentValue);
  const normalizedProposed = normalizeComparableValue(proposedValue);
  return {
    fieldCode,
    label,
    currentValue: normalizedCurrent,
    proposedValue: normalizedProposed,
    changed: normalizedCurrent !== normalizedProposed,
  };
}

function buildCatalogReferenceText(item, fallbackId) {
  if (item?.route?.name) {
    return fallbackId ? `${item.route.name} (${fallbackId})` : item.route.name;
  }
  return normalizeNullableText(fallbackId);
}

function buildLocationLabel(bundleLike) {
  const parts = [bundleLike?.area?.name, bundleLike?.crag?.name, bundleLike?.sector?.name].filter(
    (value) => typeof value === 'string' && value.trim()
  );
  return parts.length > 0 ? parts.join(' > ') : null;
}

function buildCoordinateLabel(routeLike) {
  if (
    !routeLike ||
    routeLike.latitude === null ||
    routeLike.latitude === undefined ||
    routeLike.longitude === null ||
    routeLike.longitude === undefined
  ) {
    return null;
  }

  return `${Number(routeLike.latitude).toFixed(5)}, ${Number(routeLike.longitude).toFixed(5)}`;
}

function formatRouteStatusLabel(value) {
  if (value === 'wishlist') {
    return 'Wishlist';
  }
  if (value === 'project') {
    return 'Projekt';
  }
  if (value === 'sent') {
    return 'Vylezeno';
  }
  if (value === 'retired') {
    return 'Retired';
  }
  return normalizeNullableText(value);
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
      route_status: typeof item.route?.route_status === 'string' ? item.route.route_status : '',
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

function createEntityId(prefix) {
  return `${prefix}-xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function requireSubmissionId(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PendingSubmissionError('Submission id musi byt neprazdny string.', 400);
  }
  return value.trim();
}

function requireReviewerId(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PendingSubmissionError('Chybi reviewer admin id.', 400);
  }
  return value.trim();
}

function requireReviewAction(value) {
  if (!REVIEW_ACTIONS.has(value)) {
    throw new PendingSubmissionError('Review action musi byt approve, changes_requested nebo reject.', 400);
  }
  return value;
}

function resolveReviewOutcome({ action, outcome, targetCatalogId = null, duplicateCatalogId = null } = {}) {
  const normalizedOutcome = normalizeReviewOutcomeValue(outcome);
  if (action === 'approve') {
    const fallback = targetCatalogId || duplicateCatalogId ? 'merged_into_existing' : 'approved';
    const resolved = normalizedOutcome || fallback;
    if (resolved !== 'approved' && resolved !== 'merged_into_existing') {
      throw new PendingSubmissionError('Approve muze pouzit jen outcome approved nebo merged_into_existing.', 400);
    }
    return resolved;
  }

  if (action === 'changes_requested') {
    const fallback = duplicateCatalogId ? 'duplicate_confirmed' : 'changes_requested';
    const resolved = normalizedOutcome || fallback;
    if (resolved !== 'changes_requested' && resolved !== 'duplicate_confirmed') {
      throw new PendingSubmissionError(
        'Vrácení k úpravě může použít jen outcome changes_requested nebo duplicate_confirmed.',
        400
      );
    }
    return resolved;
  }

  const resolved = normalizedOutcome || 'rejected_invalid';
  if (resolved !== 'rejected_invalid' && resolved !== 'rejected') {
    throw new PendingSubmissionError('Reject muze pouzit jen outcome rejected_invalid nebo rejected.', 400);
  }
  return resolved;
}

function normalizeReviewOutcomeValue(value) {
  return typeof value === 'string' && REVIEW_OUTCOMES.has(value.trim()) ? value.trim() : null;
}

function normalizeReviewFieldCodes(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return Array.from(
    new Set(
      value
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => REVIEW_FIELD_CODES.has(item))
    )
  );
}

function normalizeListStatus(value) {
  return typeof value === 'string' && LIST_STATUSES.has(value.trim()) ? value.trim() : 'pending';
}

function normalizeNullableText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeComparableValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value).trim();
  return text || null;
}

function stableSerialize(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

function toIsoString(value) {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

/**
 * Ověří, že návrh existuje a patří danému uživateli.
 *
 * Používá se před nahráním fotky k návrhu: bez téhle kontroly by šlo přilepit
 * fotku k cizímu návrhu ve frontě a moderátor by ji schválil spolu s ním.
 */
async function assertSubmissionBelongsToUser(submissionId, userId) {
  const normalizedId = typeof submissionId === 'string' ? submissionId.trim() : '';
  if (!normalizedId) {
    throw new PendingSubmissionError('Chybí ID návrhu.', 400);
  }

  const result = await query(
    `SELECT user_id FROM pending_catalog_submissions WHERE id = $1 LIMIT 1`,
    [normalizedId]
  );
  const row = result.rows[0];
  if (!row) {
    throw new PendingSubmissionError(`Návrh "${normalizedId}" nebyl nalezen.`, 404);
  }
  if (String(row.user_id).toLowerCase() !== String(userId).toLowerCase()) {
    throw new PendingSubmissionError('K cizímu návrhu nelze přidávat fotky.', 403);
  }
}

module.exports = {
  assertSubmissionBelongsToUser,
  PendingSubmissionError,
  REVIEW_FIELD_LABELS,
  approvePendingCatalogSubmission,
  bulkReviewPendingCatalogSubmissions,
  createPendingCatalogSubmission,
  listPendingCatalogSubmissions,
  previewPendingCatalogSubmissionComparison,
  rejectPendingCatalogSubmission,
  requestChangesForPendingCatalogSubmission,
  reviewPendingCatalogSubmission,
};
