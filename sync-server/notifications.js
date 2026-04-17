const { query, withTransaction } = require('./db');
const { createId } = require('./auth-crypto');
const { sendPushNotificationToUser } = require('./push-devices');

const NOTIFICATION_TYPES = [
  'submission_approved',
  'submission_rejected',
  'submission_changes_requested',
  'new_route_in_watched_area',
  'route_updated',
  'report_resolved',
  'mention',
  'new_submission_pending',
  'new_report',
];

class NotificationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'NotificationError';
    this.statusCode = statusCode;
  }
}

async function listNotifications(userId, options = {}) {
  const { limit = 50, offset = 0, unreadOnly = false } = options;
  const normalizedUserId = normalizeUserId(userId);

  let sql = `
    SELECT id, user_id, type, title, body, payload, read, created_at
    FROM notifications
    WHERE user_id = $1
  `;
  const params = [normalizedUserId];

  if (unreadOnly) {
    sql += ` AND read = FALSE`;
  }

  sql += ` ORDER BY created_at DESC LIMIT $2 OFFSET $3`;
  params.push(limit, offset);

  const result = await query(sql, params);
  return result.rows.map(mapNotificationRow);
}

async function getUnreadCount(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `SELECT COUNT(*)::INTEGER AS count FROM notifications WHERE user_id = $1 AND read = FALSE`,
    [normalizedUserId]
  );
  return Number(result.rows[0]?.count || 0);
}

async function markAsRead(userId, notificationId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      UPDATE notifications
      SET read = TRUE
      WHERE id = $1 AND user_id = $2
      RETURNING id, user_id, type, title, body, payload, read, created_at
    `,
    [notificationId, normalizedUserId]
  );

  if (result.rowCount === 0) {
    throw new NotificationError('Notifikace nebyla nalezena.', 404);
  }

  return mapNotificationRow(result.rows[0]);
}

async function markAllAsRead(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `UPDATE notifications SET read = TRUE WHERE user_id = $1 AND read = FALSE`,
    [normalizedUserId]
  );
  return { marked: result.rowCount };
}

async function createNotification({ userId, type, title, body, payload }) {
  const normalizedUserId = normalizeUserId(userId);

  if (!NOTIFICATION_TYPES.includes(type)) {
    throw new NotificationError(`Neplatný typ notifikace: ${type}`);
  }

  const preferences = await getNotificationPreferences(normalizedUserId);
  const preferenceKey = getPreferenceKeyForNotificationType(type);
  if (preferenceKey && preferences && preferences[preferenceKey] === false) {
    return null;
  }

  const id = createId('notif');
  const result = await query(
    `
      INSERT INTO notifications (id, user_id, type, title, body, payload, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      RETURNING id, user_id, type, title, body, payload, read, created_at
    `,
    [id, normalizedUserId, type, title, body || null, payload ? JSON.stringify(payload) : null]
  );

  const notification = mapNotificationRow(result.rows[0]);

  if (preferences?.pushEnabled) {
    try {
      await sendPushNotificationToUser(normalizedUserId, {
        title: notification.title,
        body: notification.body || notification.title,
        data: buildPushPayload(notification),
      });
    } catch (error) {
      console.error('[notifications] failed to send push notification:', error.message);
    }
  }

  return notification;
}

async function createNotificationBatch(notifications) {
  if (!Array.isArray(notifications) || notifications.length === 0) {
    return [];
  }

  const results = [];
  for (const notification of notifications) {
    try {
      const created = await createNotification(notification);
      if (created) {
        results.push(created);
      }
    } catch (error) {
      console.error('[notifications] failed to create notification:', error.message);
    }
  }
  return results;
}

async function getNotificationPreferences(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `SELECT * FROM notification_preferences WHERE user_id = $1`,
    [normalizedUserId]
  );

  if (result.rowCount === 0) {
    return getDefaultPreferences(normalizedUserId);
  }

  return mapPreferencesRow(result.rows[0]);
}

async function updateNotificationPreferences(userId, updates) {
  const normalizedUserId = normalizeUserId(userId);

  const allowedFields = [
    'submission_approved',
    'submission_rejected',
    'submission_changes_requested',
    'new_route_in_watched_area',
    'route_updated',
    'report_resolved',
    'mention',
    'push_enabled',
    'email_enabled',
  ];

  const setClause = [];
  const params = [normalizedUserId];
  let paramIndex = 2;

  for (const field of allowedFields) {
    if (typeof updates[field] === 'boolean') {
      setClause.push(`${field} = $${paramIndex}`);
      params.push(updates[field]);
      paramIndex++;
    }
  }

  if (setClause.length === 0) {
    return getNotificationPreferences(normalizedUserId);
  }

  const result = await query(
    `
      INSERT INTO notification_preferences (user_id, ${allowedFields.join(', ')}, created_at, updated_at)
      VALUES ($1, ${allowedFields.map(() => 'TRUE').join(', ')}, NOW(), NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        ${setClause.join(', ')},
        updated_at = NOW()
      RETURNING *
    `,
    params
  );

  return mapPreferencesRow(result.rows[0]);
}

async function deleteNotification(userId, notificationId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `DELETE FROM notifications WHERE id = $1 AND user_id = $2`,
    [notificationId, normalizedUserId]
  );

  if (result.rowCount === 0) {
    throw new NotificationError('Notifikace nebyla nalezena.', 404);
  }

  return { deleted: true };
}

async function deleteAllNotifications(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `DELETE FROM notifications WHERE user_id = $1`,
    [normalizedUserId]
  );
  return { deleted: result.rowCount };
}

function mapNotificationRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body || null,
    payload: row.payload || null,
    read: Boolean(row.read),
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  };
}

function mapPreferencesRow(row) {
  return {
    userId: row.user_id,
    submissionApproved: Boolean(row.submission_approved),
    submissionRejected: Boolean(row.submission_rejected),
    submissionChangesRequested: Boolean(row.submission_changes_requested),
    newRouteInWatchedArea: Boolean(row.new_route_in_watched_area),
    routeUpdated: Boolean(row.route_updated),
    reportResolved: Boolean(row.report_resolved),
    mention: Boolean(row.mention),
    pushEnabled: Boolean(row.push_enabled),
    emailEnabled: Boolean(row.email_enabled),
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function getDefaultPreferences(userId) {
  return {
    userId,
    submissionApproved: true,
    submissionRejected: true,
    submissionChangesRequested: true,
    newRouteInWatchedArea: true,
    routeUpdated: true,
    reportResolved: true,
    mention: true,
    pushEnabled: false,
    emailEnabled: false,
    createdAt: null,
    updatedAt: null,
  };
}

function buildPushPayload(notification) {
  return {
    notificationId: notification.id,
    type: notification.type,
    ...notification.payload,
  };
}

function getPreferenceKeyForNotificationType(type) {
  const map = {
    submission_approved: 'submissionApproved',
    submission_rejected: 'submissionRejected',
    submission_changes_requested: 'submissionChangesRequested',
    new_route_in_watched_area: 'newRouteInWatchedArea',
    route_updated: 'routeUpdated',
    report_resolved: 'reportResolved',
    mention: 'mention',
  };
  return map[type] || null;
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new NotificationError('Chybí userId.', 400);
  }
  return normalized;
}

module.exports = {
  NotificationError,
  NOTIFICATION_TYPES,
  createNotification,
  createNotificationBatch,
  deleteAllNotifications,
  deleteNotification,
  getNotificationPreferences,
  getUnreadCount,
  listNotifications,
  markAllAsRead,
  markAsRead,
  updateNotificationPreferences,
};
