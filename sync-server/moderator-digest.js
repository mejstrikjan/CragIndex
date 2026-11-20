const { query } = require('./db');
const { createNotification } = require('./notifications');

/**
 * O12: denní souhrn pro moderátory.
 *
 * Moderátor s `moderator_frequency = 'daily'` nedostává notifikaci na každou
 * položku ve frontě, ale jeden souhrn za okno. Okno se počítá od poslední
 * odeslané dávky (`moderator_digest_sent_at`), při prvním běhu od `now - 24 h`.
 */

const DIGEST_WINDOW_HOURS = 24;

/** Jak často se má sweep pouštět. 0 (nebo neplatná hodnota) ho vypne. */
function getDigestIntervalMinutes() {
  const raw = process.env.SYNC_MODERATOR_DIGEST_INTERVAL_MINUTES;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return 60;
  }
  const parsed = Number.parseInt(String(raw).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Projde moderátory v denním režimu a pošle jim souhrn, pokud od posledního
 * okna něco přibylo. Vrací počet odeslaných souhrnů a detail pro log.
 */
async function runModeratorDigestSweep() {
  const recipients = await listDailyDigestRecipients();
  const results = [];

  for (const recipient of recipients) {
    try {
      const summary = await buildDigestSummary(recipient);
      if (summary.total === 0) {
        results.push({ userId: recipient.userId, sent: false, total: 0 });
        continue;
      }

      const notification = await createNotification({
        userId: recipient.userId,
        type: 'moderator_digest',
        title: 'Souhrn moderátorské fronty',
        body: buildDigestBody(summary),
        payload: {
          pendingSubmissionCount: summary.pendingSubmissionCount,
          openReportCount: summary.openReportCount,
          highPriorityReportCount: summary.highPriorityReportCount,
          since: summary.since,
        },
      });

      await markDigestSent(recipient.userId);
      results.push({
        userId: recipient.userId,
        sent: Boolean(notification),
        total: summary.total,
      });
    } catch (error) {
      console.error(
        `[moderator-digest] souhrn pro ${recipient.userId} se nepovedlo poslat: ${error.message}`
      );
      results.push({ userId: recipient.userId, sent: false, error: error.message });
    }
  }

  return {
    recipientCount: recipients.length,
    sentCount: results.filter((item) => item.sent).length,
    results,
  };
}

async function listDailyDigestRecipients() {
  const result = await query(
    `
      SELECT DISTINCT
        u.user_id,
        prefs.moderator_digest_sent_at
      FROM admin_users au
      INNER JOIN app_users u ON LOWER(u.email) = LOWER(au.email)
      INNER JOIN notification_preferences prefs ON prefs.user_id = u.user_id
      WHERE au.role IN ('admin', 'moderator')
        AND au.active = TRUE
        AND prefs.moderator_frequency = 'daily'
        AND prefs.moderator_digest = TRUE
    `
  );

  return result.rows.map((row) => ({
    userId: row.user_id,
    digestSentAt: row.moderator_digest_sent_at || null,
  }));
}

async function buildDigestSummary(recipient) {
  const since =
    recipient.digestSentAt instanceof Date
      ? recipient.digestSentAt
      : recipient.digestSentAt
        ? new Date(recipient.digestSentAt)
        : new Date(Date.now() - DIGEST_WINDOW_HOURS * 60 * 60 * 1000);

  const [submissions, reports] = await Promise.all([
    query(
      `
        SELECT COUNT(*)::INTEGER AS pending_count
        FROM pending_catalog_submissions
        WHERE submission_status = 'pending' AND updated_at >= $1
      `,
      [since]
    ),
    query(
      `
        SELECT
          COUNT(*)::INTEGER AS open_count,
          COUNT(*) FILTER (WHERE reason_code IN ('unsafe', 'closed'))::INTEGER AS high_priority_count
        FROM catalog_route_reports
        WHERE status IN ('open', 'reviewing') AND created_at >= $1
      `,
      [since]
    ),
  ]);

  const pendingSubmissionCount = Number(submissions.rows[0]?.pending_count || 0);
  const openReportCount = Number(reports.rows[0]?.open_count || 0);
  const highPriorityReportCount = Number(reports.rows[0]?.high_priority_count || 0);

  return {
    since: since.toISOString(),
    pendingSubmissionCount,
    openReportCount,
    highPriorityReportCount,
    total: pendingSubmissionCount + openReportCount,
  };
}

function buildDigestBody(summary) {
  const parts = [];

  if (summary.pendingSubmissionCount > 0) {
    parts.push(
      summary.pendingSubmissionCount === 1
        ? '1 návrh čeká na review'
        : `${summary.pendingSubmissionCount} návrhů čeká na review`
    );
  }
  if (summary.openReportCount > 0) {
    parts.push(
      summary.openReportCount === 1
        ? '1 otevřené nahlášení'
        : `${summary.openReportCount} otevřených nahlášení`
    );
  }
  if (summary.highPriorityReportCount > 0) {
    parts.push(`z toho ${summary.highPriorityReportCount} s vysokou prioritou`);
  }

  return parts.join(' · ');
}

async function markDigestSent(userId) {
  await query(
    `UPDATE notification_preferences SET moderator_digest_sent_at = NOW(), updated_at = NOW() WHERE user_id = $1`,
    [userId]
  );
}

/**
 * Spustí periodický sweep. Timer je `unref`ovaný, aby nedržel proces naživu,
 * a první běh je odložený, ať nekoliduje se startem serveru.
 */
function startModeratorDigestScheduler() {
  const intervalMinutes = getDigestIntervalMinutes();
  if (intervalMinutes <= 0) {
    return null;
  }

  const intervalMs = intervalMinutes * 60 * 1000;
  const timer = setInterval(() => {
    runModeratorDigestSweep()
      .then((result) => {
        if (result.sentCount > 0) {
          console.log(
            `[moderator-digest] odesláno souhrnů: ${result.sentCount}/${result.recipientCount}`
          );
        }
      })
      .catch((error) => {
        console.error(`[moderator-digest] sweep selhal: ${error.message}`);
      });
  }, intervalMs);

  timer.unref?.();
  return timer;
}

module.exports = {
  DIGEST_WINDOW_HOURS,
  buildDigestBody,
  getDigestIntervalMinutes,
  runModeratorDigestSweep,
  startModeratorDigestScheduler,
};
