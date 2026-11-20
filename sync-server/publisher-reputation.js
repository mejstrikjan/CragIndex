const { query } = require('./db');

/**
 * O8: reputace publishera.
 *
 * Reputace se nikam neuklada - pocita se z toho, co uz v DB je (navrhy,
 * vlastnene katalogove cesty, komunitni signaly). Jeden zdroj pravdy tak
 * zustava fronta navrhu a nemuze se rozejit s ulozenym skore.
 */

/** Prahy pro urovne. Zamerne nizke - jde o motivaci, ne o gamifikaci. */
const LEVEL_THRESHOLDS = [
  { level: 'newcomer', label: 'Začátečník', minApproved: 0 },
  { level: 'contributor', label: 'Přispěvatel', minApproved: 3 },
  { level: 'trusted', label: 'Důvěryhodný', minApproved: 10 },
];

/** Od kolika schvalenych navrhu se doporucuje overeni. */
const VERIFICATION_RECOMMENDATION_MIN_APPROVED = 5;
/** Nad timto podilem zamitnutych se overeni nedoporucuje. */
const VERIFICATION_RECOMMENDATION_MAX_REJECTION_RATE = 0.25;

class PublisherReputationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'PublisherReputationError';
    this.statusCode = statusCode;
  }
}

/** Reputace jednoho uzivatele. */
async function getPublisherReputation(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const rows = await loadReputationRows({ userId: normalizedUserId });
  if (rows.length === 0) {
    throw new PublisherReputationError(`Uživatel "${normalizedUserId}" nebyl nalezen.`, 404);
  }
  return rows[0];
}

/**
 * Reputace vsech publisheru. `recommendedOnly` zuzi seznam na ty, u kterych
 * ma smysl zvazit overeni - to je presne ten seznam, ktery chce moderator.
 */
async function listPublisherReputations({ recommendedOnly = false, limit = 50 } = {}) {
  const rows = await loadReputationRows({ limit });
  return recommendedOnly ? rows.filter((row) => row.recommendation.recommended) : rows;
}

async function loadReputationRows({ userId = null, limit = 200 } = {}) {
  const params = [];
  let userFilter = '';
  if (userId) {
    params.push(userId);
    userFilter = `WHERE u.user_id = $${params.length}`;
  }
  params.push(normalizeLimit(limit));

  const result = await query(
    `
      SELECT
        u.user_id,
        u.username,
        u.email,
        u.verification_status,
        u.verified_at,
        COALESCE(subs.approved_count, 0) AS approved_count,
        COALESCE(subs.rejected_count, 0) AS rejected_count,
        COALESCE(subs.changes_requested_count, 0) AS changes_requested_count,
        COALESCE(subs.pending_count, 0) AS pending_count,
        COALESCE(subs.last_submission_at, NULL) AS last_submission_at,
        COALESCE(routes.owned_count, 0) AS owned_route_count,
        COALESCE(routes.described_count, 0) AS described_route_count,
        COALESCE(signals.confirm_count, 0) AS community_confirm_count,
        COALESCE(signals.dispute_count, 0) AS community_dispute_count,
        COALESCE(reports.open_report_count, 0) AS open_report_count
      FROM app_users u
      LEFT JOIN (
        SELECT
          user_id,
          COUNT(*) FILTER (WHERE submission_status = 'approved')::INTEGER AS approved_count,
          COUNT(*) FILTER (WHERE submission_status = 'rejected')::INTEGER AS rejected_count,
          COUNT(*) FILTER (WHERE submission_status = 'changes_requested')::INTEGER AS changes_requested_count,
          COUNT(*) FILTER (WHERE submission_status = 'pending')::INTEGER AS pending_count,
          MAX(created_at) AS last_submission_at
        FROM pending_catalog_submissions
        GROUP BY user_id
      ) subs ON subs.user_id = u.user_id
      LEFT JOIN (
        SELECT
          owner_user_id,
          COUNT(*)::INTEGER AS owned_count,
          COUNT(*) FILTER (WHERE description IS NOT NULL AND TRIM(description) <> '')::INTEGER AS described_count
        FROM catalog_routes
        WHERE owner_user_id IS NOT NULL
        GROUP BY owner_user_id
      ) routes ON routes.owner_user_id = u.user_id
      LEFT JOIN (
        SELECT
          route.owner_user_id,
          COUNT(*) FILTER (WHERE v.verdict = 'confirm')::INTEGER AS confirm_count,
          COUNT(*) FILTER (WHERE v.verdict = 'dispute')::INTEGER AS dispute_count
        FROM catalog_route_validations v
        INNER JOIN catalog_routes route ON route.id = v.catalog_route_id
        WHERE route.owner_user_id IS NOT NULL
        GROUP BY route.owner_user_id
      ) signals ON signals.owner_user_id = u.user_id
      LEFT JOIN (
        SELECT
          route.owner_user_id,
          COUNT(*)::INTEGER AS open_report_count
        FROM catalog_route_reports r
        INNER JOIN catalog_routes route ON route.id = r.catalog_route_id
        WHERE route.owner_user_id IS NOT NULL AND r.status IN ('open', 'reviewing')
        GROUP BY route.owner_user_id
      ) reports ON reports.owner_user_id = u.user_id
      ${userFilter}
      ORDER BY COALESCE(subs.approved_count, 0) DESC, u.user_id ASC
      LIMIT $${params.length}
    `,
    params
  );

  return result.rows.map(mapReputationRow);
}

function mapReputationRow(row) {
  const stats = {
    approvedCount: Number(row.approved_count || 0),
    rejectedCount: Number(row.rejected_count || 0),
    changesRequestedCount: Number(row.changes_requested_count || 0),
    pendingCount: Number(row.pending_count || 0),
    ownedRouteCount: Number(row.owned_route_count || 0),
    describedRouteCount: Number(row.described_route_count || 0),
    communityConfirmCount: Number(row.community_confirm_count || 0),
    communityDisputeCount: Number(row.community_dispute_count || 0),
    openReportCount: Number(row.open_report_count || 0),
    lastSubmissionAt: row.last_submission_at?.toISOString?.() || row.last_submission_at || null,
  };

  const reviewedCount = stats.approvedCount + stats.rejectedCount + stats.changesRequestedCount;
  const approvalRate = reviewedCount > 0 ? stats.approvedCount / reviewedCount : null;
  const rejectionRate = reviewedCount > 0 ? stats.rejectedCount / reviewedCount : null;
  const verificationStatus = row.verification_status === 'verified' ? 'verified' : 'unverified';

  return {
    userId: row.user_id,
    username: row.username || null,
    email: row.email || null,
    verificationStatus,
    verifiedAt: row.verified_at?.toISOString?.() || row.verified_at || null,
    stats: {
      ...stats,
      reviewedCount,
      approvalRate: approvalRate === null ? null : Number(approvalRate.toFixed(2)),
      rejectionRate: rejectionRate === null ? null : Number(rejectionRate.toFixed(2)),
    },
    level: buildLevel(stats, verificationStatus),
    recommendation: buildVerificationRecommendation({
      stats,
      reviewedCount,
      rejectionRate,
      verificationStatus,
    }),
    improvements: buildImprovementHints(stats, verificationStatus),
  };
}

function buildLevel(stats, verificationStatus) {
  if (verificationStatus === 'verified') {
    return { level: 'verified', label: 'Ověřený publisher', nextLevel: null, approvedToNext: 0 };
  }

  const current = [...LEVEL_THRESHOLDS]
    .reverse()
    .find((threshold) => stats.approvedCount >= threshold.minApproved);
  const next = LEVEL_THRESHOLDS.find((threshold) => threshold.minApproved > stats.approvedCount);

  return {
    level: current.level,
    label: current.label,
    nextLevel: next ? next.label : 'Ověřený publisher',
    approvedToNext: next
      ? next.minApproved - stats.approvedCount
      : Math.max(0, VERIFICATION_RECOMMENDATION_MIN_APPROVED - stats.approvedCount),
  };
}

/**
 * Doporuceni k overeni. Neni to automaticke overeni - rozhodnuti zustava na
 * moderatorovi, tohle mu jen setri hledani v seznamu uctu.
 */
function buildVerificationRecommendation({ stats, reviewedCount, rejectionRate, verificationStatus }) {
  if (verificationStatus === 'verified') {
    return { recommended: false, reasons: ['Uživatel už je ověřený.'] };
  }

  const reasons = [];
  let recommended = true;

  if (stats.approvedCount < VERIFICATION_RECOMMENDATION_MIN_APPROVED) {
    recommended = false;
    reasons.push(
      `Má ${stats.approvedCount} schválených návrhů, doporučení začíná na ${VERIFICATION_RECOMMENDATION_MIN_APPROVED}.`
    );
  }
  if (rejectionRate !== null && rejectionRate > VERIFICATION_RECOMMENDATION_MAX_REJECTION_RATE) {
    recommended = false;
    reasons.push(
      `Zamítnutých je ${Math.round(rejectionRate * 100)} % z ${reviewedCount} posouzených návrhů.`
    );
  }
  if (stats.openReportCount > 0) {
    recommended = false;
    reasons.push(`Na jeho cestách je ${stats.openReportCount} otevřených nahlášení.`);
  }
  if (stats.communityDisputeCount > stats.communityConfirmCount) {
    recommended = false;
    reasons.push('Komunita jeho cesty rozporuje častěji, než potvrzuje.');
  }

  if (recommended) {
    reasons.push(
      `${stats.approvedCount} schválených návrhů bez otevřených nahlášení a s podporou komunity.`
    );
  }

  return { recommended, reasons };
}

/** Konkretni kroky, cim si uzivatel reputaci zvedne. */
function buildImprovementHints(stats, verificationStatus) {
  const hints = [];

  if (stats.changesRequestedCount > 0) {
    hints.push('Dokončete návrhy, u kterých moderátor požádal o úpravy.');
  }
  if (stats.ownedRouteCount > stats.describedRouteCount) {
    hints.push('Doplňte popis u cest, které ho zatím nemají.');
  }
  if (stats.openReportCount > 0) {
    hints.push('Projděte nahlášení u svých cest a opravte, co nesedí.');
  }
  if (stats.communityDisputeCount > 0) {
    hints.push('Zkontrolujte cesty, u kterých komunita rozporuje obtížnost nebo lokaci.');
  }
  if (verificationStatus !== 'verified' && stats.approvedCount < VERIFICATION_RECOMMENDATION_MIN_APPROVED) {
    hints.push(
      `Pro doporučení k ověření chybí ${VERIFICATION_RECOMMENDATION_MIN_APPROVED - stats.approvedCount} schválených návrhů.`
    );
  }
  if (hints.length === 0) {
    hints.push('Nic k opravě - pokračujte v publikování nových cest.');
  }

  return hints;
}

function normalizeLimit(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 500) : 50;
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new PublisherReputationError('Chybí userId.', 400);
  }
  return normalized;
}

module.exports = {
  LEVEL_THRESHOLDS,
  PublisherReputationError,
  VERIFICATION_RECOMMENDATION_MAX_REJECTION_RATE,
  VERIFICATION_RECOMMENDATION_MIN_APPROVED,
  getPublisherReputation,
  listPublisherReputations,
};
