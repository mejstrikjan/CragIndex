const { query, withTransaction } = require('./db');
const { createId } = require('./auth-crypto');
const { sendPushNotificationToUser } = require('./push-devices');
const { enqueueNotificationEmail } = require('./email-dispatch');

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
  'submission_flagged',
  'high_priority_report',
  'moderator_digest',
  'admin_message',
  'announcement',
  'maintenance',
  // Přátelé. Bez přepínače v nastavení: přijdou jen od lidí, kterým uživatel
  // sám dal svůj kód, a pozvánku by bez nich neměl jak zjistit.
  'friend_added',
  'session_invite',
];

/**
 * Zprávy od správce. Nemají přepínač v nastavení schválně.
 *
 * Informace o plánované údržbě nebo o nové verzi je provozní sdělení, ne
 * marketing - uživatel, který by si ho vypnul, by se pak divil, proč mu
 * aplikace přestala fungovat. Push se ale pořád řídí `pushEnabled`, takže
 * kdo nechce vyskakovat upozornění, dostane zprávu jen do schránky.
 */
const BROADCAST_NOTIFICATION_TYPES = ['admin_message', 'announcement', 'maintenance'];

/** Typy, které míří na moderátory, ne na běžného uživatele (O12). */
const MODERATOR_NOTIFICATION_TYPES = [
  'new_submission_pending',
  'new_report',
  'submission_flagged',
  'high_priority_report',
  'moderator_digest',
];

const MODERATOR_FREQUENCIES = ['immediate', 'daily', 'off'];

const NOTIFICATION_COLUMNS = `
  id,
  user_id,
  type,
  title,
  body,
  payload,
  read,
  read_at,
  clicked_at,
  archived_at,
  created_at
`;

class NotificationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'NotificationError';
    this.statusCode = statusCode;
  }
}

async function listNotifications(userId, options = {}) {
  const { limit = 50, offset = 0, unreadOnly = false, audience = 'all' } = options;
  const normalizedUserId = normalizeUserId(userId);

  let sql = `
    SELECT ${NOTIFICATION_COLUMNS}
    FROM notifications
    WHERE user_id = $1 AND archived_at IS NULL
  `;
  const params = [normalizedUserId];

  if (unreadOnly) {
    sql += ` AND read = FALSE`;
  }

  // O12: moderátor chce vidět buď jen frontu, nebo jen svoje vlastní věci.
  if (audience === 'moderator') {
    sql += ` AND type = ANY($${params.length + 1})`;
    params.push(MODERATOR_NOTIFICATION_TYPES);
  } else if (audience === 'user') {
    sql += ` AND NOT (type = ANY($${params.length + 1}))`;
    params.push(MODERATOR_NOTIFICATION_TYPES);
  }

  sql += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(limit, offset);

  const result = await query(sql, params);
  return result.rows.map(mapNotificationRow);
}

async function getUnreadCount(userId, options = {}) {
  const { audience = 'all' } = options;
  const normalizedUserId = normalizeUserId(userId);
  const params = [normalizedUserId];
  let sql = `
    SELECT COUNT(*)::INTEGER AS count
    FROM notifications
    WHERE user_id = $1 AND read = FALSE AND archived_at IS NULL
  `;

  if (audience === 'moderator') {
    sql += ` AND type = ANY($2)`;
    params.push(MODERATOR_NOTIFICATION_TYPES);
  } else if (audience === 'user') {
    sql += ` AND NOT (type = ANY($2))`;
    params.push(MODERATOR_NOTIFICATION_TYPES);
  }

  const result = await query(sql, params);
  return Number(result.rows[0]?.count || 0);
}

async function markAsRead(userId, notificationId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      UPDATE notifications
      SET read = TRUE, read_at = COALESCE(read_at, NOW())
      WHERE id = $1 AND user_id = $2
      RETURNING ${NOTIFICATION_COLUMNS}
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
    `UPDATE notifications SET read = TRUE, read_at = COALESCE(read_at, NOW()) WHERE user_id = $1 AND read = FALSE`,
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

  // O12: moderátorské události se při režimu `daily` neposílají po jedné,
  // posbírá je denní souhrn; při `off` se nepošlou vůbec.
  if (
    MODERATOR_NOTIFICATION_TYPES.includes(type) &&
    type !== 'moderator_digest' &&
    preferences?.moderatorFrequency !== 'immediate'
  ) {
    return null;
  }

  const id = createId('notif');
  const result = await query(
    `
      INSERT INTO notifications (id, user_id, type, title, body, payload, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      RETURNING ${NOTIFICATION_COLUMNS}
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

  // O13: e-mail jde do fronty, ne přímo providerovi - notifikace v DB už je
  // uložená a selhání e-mailu ji nesmí shodit.
  if (preferences?.emailEnabled) {
    try {
      await enqueueNotificationEmail(notification);
    } catch (error) {
      console.error('[notifications] failed to enqueue notification email:', error.message);
    }
  }

  return notification;
}

/**
 * Rozešle zprávu od správce do schránek uživatelů.
 *
 * Zakládá řádek per uživatel, ne jeden sdílený záznam. Je to víc dat, ale
 * uživatel si pak může zprávu označit jako přečtenou nebo archivovat stejně
 * jako cokoli jiného ve schránce, bez zvláštní větve v kódu.
 *
 * `userIds` omezí rozeslání na konkrétní lidi; bez něj jde zpráva všem
 * aktivním účtům.
 */
async function broadcastNotification({ type, title, body, payload, userIds = null, actorAdminId = null }) {
  if (!BROADCAST_NOTIFICATION_TYPES.includes(type)) {
    throw new NotificationError(`Neplatný typ zprávy: ${type}`);
  }

  const normalizedTitle = typeof title === 'string' ? title.trim() : '';
  if (!normalizedTitle) {
    throw new NotificationError('Zpráva musí mít předmět.');
  }

  let recipients = Array.isArray(userIds)
    ? userIds.map((value) => String(value).trim()).filter(Boolean)
    : null;

  if (!recipients) {
    const result = await query(`SELECT user_id FROM app_users WHERE active = TRUE`);
    recipients = result.rows.map((row) => row.user_id);
  }

  const created = await createNotificationBatch(
    recipients.map((userId) => ({
      userId,
      type,
      title: normalizedTitle,
      body: typeof body === 'string' && body.trim() ? body.trim() : null,
      payload: payload || null,
    }))
  );

  const broadcastId = createId('broadcast');
  await query(
    `
      INSERT INTO notification_broadcasts
        (id, type, title, body, audience, recipient_count, created_by_admin_id, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
    `,
    [
      broadcastId,
      type,
      normalizedTitle,
      typeof body === 'string' && body.trim() ? body.trim() : null,
      Array.isArray(userIds) ? 'selected' : 'all',
      created.length,
      actorAdminId,
    ]
  );

  return { id: broadcastId, type, title: normalizedTitle, recipientCount: created.length };
}

/** Co už se rozeslalo. Chrání před tím, aby správce poslal totéž dvakrát. */
async function listNotificationBroadcasts({ limit = 30 } = {}) {
  const normalizedLimit = Math.min(Math.max(Number(limit) || 30, 1), 200);
  const result = await query(
    `
      SELECT b.id, b.type, b.title, b.body, b.audience, b.recipient_count,
             b.created_at, admin_user.name AS created_by_name
      FROM notification_broadcasts b
      LEFT JOIN admin_users admin_user ON admin_user.id = b.created_by_admin_id
      ORDER BY b.created_at DESC
      LIMIT $1
    `,
    [normalizedLimit]
  );

  return result.rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    audience: row.audience,
    recipientCount: Number(row.recipient_count || 0),
    createdAt: row.created_at,
    createdByName: row.created_by_name,
  }));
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
    'new_submission_pending',
    'new_report',
    'submission_flagged',
    'high_priority_report',
    'moderator_digest',
    'push_enabled',
    'email_enabled',
    'email_weekly_digest',
  ];

  // Zapisují se jen předané hodnoty, a to i při prvním zápisu. Dřív se
  // při neexistujícím řádku vložily všechny příznaky jako TRUE a změna se
  // zahodila, protože `DO UPDATE` při insertu neproběhne.
  const changedFields = [];
  const params = [normalizedUserId];

  for (const field of allowedFields) {
    if (typeof updates[field] === 'boolean') {
      changedFields.push(field);
      params.push(updates[field]);
    }
  }

  if (MODERATOR_FREQUENCIES.includes(updates.moderator_frequency)) {
    changedFields.push('moderator_frequency');
    params.push(updates.moderator_frequency);
  } else if (updates.moderator_frequency !== undefined) {
    throw new NotificationError(
      `Neplatná frekvence moderátorských notifikací: ${updates.moderator_frequency}`,
      400
    );
  }

  if (changedFields.length === 0) {
    return getNotificationPreferences(normalizedUserId);
  }

  const placeholders = changedFields.map((_, index) => `$${index + 2}`);
  const result = await query(
    `
      INSERT INTO notification_preferences (user_id, ${changedFields.join(', ')}, created_at, updated_at)
      VALUES ($1, ${placeholders.join(', ')}, NOW(), NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        ${changedFields.map((field) => `${field} = EXCLUDED.${field}`).join(', ')},
        updated_at = NOW()
      RETURNING *
    `,
    params
  );

  return mapPreferencesRow(result.rows[0]);
}

/**
 * O14: historie notifikací včetně přečtených a archivovaných.
 *
 * `status` filtruje `all | unread | read | archived`, `type` je jeden typ,
 * `from`/`to` jsou ISO data. Vrací i `total`, aby mobil věděl, jestli má smysl
 * nabízet "načíst starší".
 */
async function listNotificationHistory(userId, options = {}) {
  const normalizedUserId = normalizeUserId(userId);
  const {
    limit = 50,
    offset = 0,
    status = 'all',
    type = null,
    from = null,
    to = null,
    audience = 'all',
    queryText = '',
  } = options;

  const clauses = ['user_id = $1'];
  const params = [normalizedUserId];

  if (status === 'unread') {
    clauses.push('read = FALSE');
  } else if (status === 'read') {
    clauses.push('read = TRUE');
  } else if (status === 'archived') {
    clauses.push('archived_at IS NOT NULL');
  } else if (status === 'inbox') {
    clauses.push('archived_at IS NULL');
  }

  if (type) {
    if (!NOTIFICATION_TYPES.includes(type)) {
      throw new NotificationError(`Neplatný typ notifikace: ${type}`, 400);
    }
    params.push(type);
    clauses.push(`type = $${params.length}`);
  }

  if (audience === 'moderator') {
    params.push(MODERATOR_NOTIFICATION_TYPES);
    clauses.push(`type = ANY($${params.length})`);
  } else if (audience === 'user') {
    params.push(MODERATOR_NOTIFICATION_TYPES);
    clauses.push(`NOT (type = ANY($${params.length}))`);
  }

  if (from) {
    params.push(parseDateFilter(from, 'from'));
    clauses.push(`created_at >= $${params.length}`);
  }
  if (to) {
    params.push(parseDateFilter(to, 'to'));
    clauses.push(`created_at <= $${params.length}`);
  }

  if (typeof queryText === 'string' && queryText.trim()) {
    params.push(`%${queryText.trim()}%`);
    clauses.push(`(title ILIKE $${params.length} OR body ILIKE $${params.length})`);
  }

  const whereClause = clauses.join(' AND ');
  const totalResult = await query(
    `SELECT COUNT(*)::INTEGER AS total FROM notifications WHERE ${whereClause}`,
    params
  );

  const pageParams = [...params, normalizeLimit(limit), normalizeOffset(offset)];
  const result = await query(
    `
      SELECT ${NOTIFICATION_COLUMNS}
      FROM notifications
      WHERE ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}
    `,
    pageParams
  );

  return {
    items: result.rows.map(mapNotificationRow),
    total: Number(totalResult.rows[0]?.total || 0),
  };
}

/** Zaznamená, že uživatel notifikaci otevřel. Slouží jako audit doručení. */
async function markAsClicked(userId, notificationId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      UPDATE notifications
      SET read = TRUE, read_at = COALESCE(read_at, NOW()), clicked_at = COALESCE(clicked_at, NOW())
      WHERE id = $1 AND user_id = $2
      RETURNING ${NOTIFICATION_COLUMNS}
    `,
    [notificationId, normalizedUserId]
  );

  if (result.rowCount === 0) {
    throw new NotificationError('Notifikace nebyla nalezena.', 404);
  }

  return mapNotificationRow(result.rows[0]);
}

/** Přesune notifikaci do archivu (nebo ji z něj vrátí). */
async function setNotificationArchived(userId, notificationId, archived = true) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      UPDATE notifications
      SET archived_at = ${archived ? 'COALESCE(archived_at, NOW())' : 'NULL'}
      WHERE id = $1 AND user_id = $2
      RETURNING ${NOTIFICATION_COLUMNS}
    `,
    [notificationId, normalizedUserId]
  );

  if (result.rowCount === 0) {
    throw new NotificationError('Notifikace nebyla nalezena.', 404);
  }

  return mapNotificationRow(result.rows[0]);
}

function parseDateFilter(value, label) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new NotificationError(`Neplatné datum ve filtru "${label}": ${value}`, 400);
  }
  return parsed;
}

function normalizeLimit(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 200) : 50;
}

function normalizeOffset(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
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
    readAt: row.read_at?.toISOString?.() || row.read_at || null,
    clickedAt: row.clicked_at?.toISOString?.() || row.clicked_at || null,
    archivedAt: row.archived_at?.toISOString?.() || row.archived_at || null,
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
    newSubmissionPending: Boolean(row.new_submission_pending),
    newReport: Boolean(row.new_report),
    submissionFlagged: Boolean(row.submission_flagged),
    highPriorityReport: Boolean(row.high_priority_report),
    moderatorDigest: Boolean(row.moderator_digest),
    moderatorFrequency: MODERATOR_FREQUENCIES.includes(row.moderator_frequency)
      ? row.moderator_frequency
      : 'immediate',
    moderatorDigestSentAt:
      row.moderator_digest_sent_at?.toISOString?.() || row.moderator_digest_sent_at || null,
    pushEnabled: Boolean(row.push_enabled),
    emailEnabled: Boolean(row.email_enabled),
    emailWeeklyDigest: row.email_weekly_digest === undefined ? true : Boolean(row.email_weekly_digest),
    emailDigestSentAt: row.email_digest_sent_at?.toISOString?.() || row.email_digest_sent_at || null,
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
    newSubmissionPending: true,
    newReport: true,
    submissionFlagged: true,
    highPriorityReport: true,
    moderatorDigest: true,
    moderatorFrequency: 'immediate',
    moderatorDigestSentAt: null,
    pushEnabled: false,
    emailEnabled: false,
    emailWeeklyDigest: true,
    emailDigestSentAt: null,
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
    new_submission_pending: 'newSubmissionPending',
    new_report: 'newReport',
    submission_flagged: 'submissionFlagged',
    high_priority_report: 'highPriorityReport',
    moderator_digest: 'moderatorDigest',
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
  BROADCAST_NOTIFICATION_TYPES,
  broadcastNotification,
  listNotificationBroadcasts,
  NotificationError,
  MODERATOR_FREQUENCIES,
  MODERATOR_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
  createNotification,
  createNotificationBatch,
  deleteAllNotifications,
  deleteNotification,
  getNotificationPreferences,
  getUnreadCount,
  listNotifications,
  listNotificationHistory,
  markAllAsRead,
  markAsClicked,
  markAsRead,
  setNotificationArchived,
  updateNotificationPreferences,
};
