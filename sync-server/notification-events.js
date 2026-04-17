const { query } = require('./db');
const { createNotification, createNotificationBatch } = require('./notifications');

async function notifySubmissionApproved({ userId, submissionId, routeName, catalogRouteId }) {
  return createNotification({
    userId,
    type: 'submission_approved',
    title: 'Návrh schválen',
    body: `Váš návrh pro cestu "${routeName}" byl schválen a je nyní součástí veřejného katalogu.`,
    payload: {
      submissionId,
      catalogRouteId,
      routeName,
    },
  });
}

async function notifySubmissionRejected({ userId, submissionId, routeName, reason }) {
  return createNotification({
    userId,
    type: 'submission_rejected',
    title: 'Návrh zamítnut',
    body: `Váš návrh pro cestu "${routeName}" byl zamítnut.${reason ? ` Důvod: ${reason}` : ''}`,
    payload: {
      submissionId,
      routeName,
      reason,
    },
  });
}

async function notifySubmissionChangesRequested({ userId, submissionId, routeName, comment }) {
  return createNotification({
    userId,
    type: 'submission_changes_requested',
    title: 'Požadovány změny',
    body: `U vašeho návrhu pro cestu "${routeName}" moderátor požaduje úpravy.${comment ? ` Komentář: ${comment}` : ''}`,
    payload: {
      submissionId,
      routeName,
      comment,
    },
  });
}

async function notifyNewRouteInWatchedArea({ areaId, areaName, cragId = null, sectorId = null, catalogRouteId, routeName }) {
  const watchers = await getNewRouteWatchers({ areaId, cragId, sectorId });
  if (watchers.length === 0) {
    return [];
  }

  const notifications = watchers.map((watcher) => ({
    userId: watcher.userId,
    type: 'new_route_in_watched_area',
    title: 'Nová cesta ve sledované oblasti',
    body: `V oblasti "${areaName}" byla přidána nová cesta "${routeName}".`,
    payload: {
      areaId,
      areaName,
      catalogRouteId,
      routeName,
    },
  }));

  return createNotificationBatch(notifications);
}

async function notifyRouteUpdated({ catalogRouteId, routeName, changeDescription }) {
  const watchers = await getRouteWatchers(catalogRouteId);
  if (watchers.length === 0) {
    return [];
  }

  const notifications = watchers.map((watcher) => ({
    userId: watcher.userId,
    type: 'route_updated',
    title: 'Sledovaná cesta aktualizována',
    body: `Cesta "${routeName}" byla aktualizována.${changeDescription ? ` ${changeDescription}` : ''}`,
    payload: {
      catalogRouteId,
      routeName,
      changeDescription,
    },
  }));

  return createNotificationBatch(notifications);
}

async function notifyReportResolved({ userId, reportId, catalogRouteId, routeName, status, resolutionNote }) {
  return createNotification({
    userId,
    type: 'report_resolved',
    title: 'Nahlášení vyřešeno',
    body: `Vaše nahlášení cesty "${routeName}" bylo vyřešeno se stavem: ${formatReportStatus(status)}.`,
    payload: {
      reportId,
      catalogRouteId,
      routeName,
      status,
      resolutionNote,
    },
  });
}

async function notifyMention({ userId, mentionedBy, catalogRouteId, routeName, commentId }) {
  return createNotification({
    userId,
    type: 'mention',
    title: 'Zmínka v komentáři',
    body: `${mentionedBy} vás zmínil/a v komentáři u cesty "${routeName}".`,
    payload: {
      mentionedBy,
      catalogRouteId,
      routeName,
      commentId,
    },
  });
}

async function notifyNewSubmissionPending({ moderatorUserIds, submissionId, routeName, submitterName }) {
  if (!Array.isArray(moderatorUserIds) || moderatorUserIds.length === 0) {
    return [];
  }

  const notifications = moderatorUserIds.map((userId) => ({
    userId,
    type: 'new_submission_pending',
    title: 'Nový návrh čeká na review',
    body: `Uživatel ${submitterName} podal návrh na cestu "${routeName}".`,
    payload: {
      submissionId,
      routeName,
      submitterName,
    },
  }));

  return createNotificationBatch(notifications);
}

async function notifyNewReport({ moderatorUserIds, reportId, catalogRouteId, routeName, reasonCode }) {
  if (!Array.isArray(moderatorUserIds) || moderatorUserIds.length === 0) {
    return [];
  }

  const notifications = moderatorUserIds.map((userId) => ({
    userId,
    type: 'new_report',
    title: 'Nové nahlášení cesty',
    body: `Cesta "${routeName}" byla nahlášena. Důvod: ${formatReasonCode(reasonCode)}.`,
    payload: {
      reportId,
      catalogRouteId,
      routeName,
      reasonCode,
    },
  }));

  return createNotificationBatch(notifications);
}

async function getAreaWatchers(areaId) {
  const result = await query(
    `
      SELECT DISTINCT user_id
      FROM watchlist_items
      WHERE entity_type = 'area' AND entity_id = $1
      UNION
      SELECT DISTINCT user_id
      FROM app_user_watched_areas
      WHERE area_id = $1
    `,
    [areaId]
  );
  return result.rows.map((row) => ({ userId: row.user_id }));
}

async function getNewRouteWatchers({ areaId, cragId = null, sectorId = null }) {
  const result = await query(
    `
      WITH watched_users AS (
        SELECT DISTINCT user_id
        FROM watchlist_items
        WHERE (entity_type = 'area' AND entity_id = $1)
           OR ($2::TEXT IS NOT NULL AND entity_type = 'crag' AND entity_id = $2)
           OR ($3::TEXT IS NOT NULL AND entity_type = 'sector' AND entity_id = $3)
        UNION
        SELECT DISTINCT user_id
        FROM app_user_watched_areas
        WHERE area_id = $1
      )
      SELECT DISTINCT user_id
      FROM watched_users
    `,
    [areaId, cragId, sectorId]
  );

  return result.rows.map((row) => ({ userId: row.user_id }));
}

async function getRouteWatchers(catalogRouteId) {
  const result = await query(
    `
      SELECT DISTINCT user_id
      FROM watchlist_items
      WHERE entity_type = 'route' AND entity_id = $1
    `,
    [catalogRouteId]
  );
  return result.rows.map((row) => ({ userId: row.user_id }));
}

async function getModeratorUserIds() {
  const result = await query(
    `
      SELECT au.id
      FROM admin_users au
      INNER JOIN app_users u ON LOWER(u.email) = LOWER(au.email)
      WHERE au.role IN ('admin', 'moderator') AND au.active = TRUE
    `
  );
  return result.rows.map((row) => row.id);
}

function formatReportStatus(status) {
  const map = {
    resolved: 'vyřešeno',
    invalid: 'označeno jako neplatné',
    duplicate: 'označeno jako duplicitní',
  };
  return map[status] || status;
}

function formatReasonCode(reasonCode) {
  const map = {
    incorrect_info: 'Nesprávné informace',
    duplicate: 'Duplicita',
    inappropriate: 'Nevhodný obsah',
    outdated: 'Zastaralé informace',
    spam: 'Spam',
    other: 'Jiný důvod',
  };
  return map[reasonCode] || reasonCode;
}

module.exports = {
  getModeratorUserIds,
  notifyMention,
  notifyNewReport,
  notifyNewRouteInWatchedArea,
  notifyNewSubmissionPending,
  notifyReportResolved,
  notifyRouteUpdated,
  notifySubmissionApproved,
  notifySubmissionChangesRequested,
  notifySubmissionRejected,
};
