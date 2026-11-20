const { query } = require('./db');

/**
 * O14: retence notifikací.
 *
 * Přečtená běžná notifikace se po `ARCHIVE_AFTER_DAYS` přesune do archivu
 * (zůstane v historii, zmizí z inboxu) a po `DELETE_AFTER_DAYS` se smaže.
 * Důležité typy mají delší lhůtu, aby zůstala dohledatelná moderace.
 */

const ARCHIVE_AFTER_DAYS = 90;
const DELETE_AFTER_DAYS = 365;

/** Typy, u kterých se drží roční historie místo tří měsíců. */
const IMPORTANT_NOTIFICATION_TYPES = [
  'submission_approved',
  'submission_rejected',
  'submission_changes_requested',
  'report_resolved',
  'high_priority_report',
  'submission_flagged',
];

function getRetentionIntervalHours() {
  const raw = process.env.SYNC_NOTIFICATION_RETENTION_INTERVAL_HOURS;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return 24;
  }
  const parsed = Number.parseInt(String(raw).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Jeden průchod retencí. Vrací, kolik notifikací se archivovalo a smazalo,
 * aby to šlo zalogovat i zkontrolovat z adminu.
 */
async function runNotificationRetentionSweep() {
  const archived = await query(
    `
      UPDATE notifications
      SET archived_at = NOW()
      WHERE archived_at IS NULL
        AND read = TRUE
        AND COALESCE(read_at, created_at) < NOW() - ($1 || ' days')::INTERVAL
        AND NOT (type = ANY($2))
    `,
    [String(ARCHIVE_AFTER_DAYS), IMPORTANT_NOTIFICATION_TYPES]
  );

  const deleted = await query(
    `
      DELETE FROM notifications
      WHERE archived_at IS NOT NULL
        AND archived_at < NOW() - ($1 || ' days')::INTERVAL
    `,
    [String(DELETE_AFTER_DAYS)]
  );

  // Důležité typy se archivují až po roce a nemažou se automaticky vůbec -
  // o jejich smazání rozhoduje uživatel nebo smazání účtu.
  const archivedImportant = await query(
    `
      UPDATE notifications
      SET archived_at = NOW()
      WHERE archived_at IS NULL
        AND read = TRUE
        AND type = ANY($1)
        AND COALESCE(read_at, created_at) < NOW() - ($2 || ' days')::INTERVAL
    `,
    [IMPORTANT_NOTIFICATION_TYPES, String(DELETE_AFTER_DAYS)]
  );

  return {
    archivedCount: archived.rowCount + archivedImportant.rowCount,
    deletedCount: deleted.rowCount,
  };
}

/** Periodický sweep. Timer je `unref`ovaný, aby nedržel proces naživu. */
function startNotificationRetentionScheduler() {
  const intervalHours = getRetentionIntervalHours();
  if (intervalHours <= 0) {
    return null;
  }

  const timer = setInterval(() => {
    runNotificationRetentionSweep()
      .then((result) => {
        if (result.archivedCount > 0 || result.deletedCount > 0) {
          console.log(
            `[notification-retention] archivováno: ${result.archivedCount}, smazáno: ${result.deletedCount}`
          );
        }
      })
      .catch((error) => {
        console.error(`[notification-retention] sweep selhal: ${error.message}`);
      });
  }, intervalHours * 60 * 60 * 1000);

  timer.unref?.();
  return timer;
}

module.exports = {
  ARCHIVE_AFTER_DAYS,
  DELETE_AFTER_DAYS,
  IMPORTANT_NOTIFICATION_TYPES,
  getRetentionIntervalHours,
  runNotificationRetentionSweep,
  startNotificationRetentionScheduler,
};
