const { query } = require('./db');
const { createId } = require('./auth-crypto');

/**
 * Zpětná vazba a hlášení chyb z aplikace.
 *
 * Záměrně to jde i bez přihlášení: kdo narazí na chybu, nemá kvůli jejímu
 * nahlášení nejdřív zakládat účet. Proti zaplavení serveru tu je limit na IP
 * a strop na délku textu.
 */

const KINDS = new Set(['bug', 'idea', 'other']);
const STATUSES = new Set(['new', 'triaged', 'resolved', 'rejected']);

const MAX_MESSAGE_LENGTH = 4000;
const MIN_MESSAGE_LENGTH = 5;
const MAX_EMAIL_LENGTH = 254;
const MAX_META_LENGTH = 120;
const MAX_NOTE_LENGTH = 2000;

/** Kolik hlášení unese jedna IP za hodinu. */
const MAX_PER_IP_PER_HOUR = 10;
/** A kolik jeden přihlášený uživatel, ať mu limit neukradne někdo za NATem. */
const MAX_PER_USER_PER_HOUR = 20;

class FeedbackError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'FeedbackError';
    this.statusCode = statusCode;
  }
}

function normalizeKind(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return KINDS.has(normalized) ? normalized : 'bug';
}

function normalizeMessage(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (normalized.length < MIN_MESSAGE_LENGTH) {
    throw new FeedbackError('Napište prosím, co se stalo — aspoň pár slov.', 400);
  }
  if (normalized.length > MAX_MESSAGE_LENGTH) {
    throw new FeedbackError(`Text může mít nejvýš ${MAX_MESSAGE_LENGTH} znaků.`, 400);
  }
  return normalized;
}

/**
 * Kontakt je nepovinný. Když ho uživatel vyplní špatně, není důvod hlášení
 * zahodit — jen se neuloží, protože stejně k ničemu není.
 */
function normalizeContactEmail(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized || normalized.length > MAX_EMAIL_LENGTH) {
    return '';
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized.toLowerCase() : '';
}

function normalizeMeta(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return normalized.slice(0, MAX_META_LENGTH);
}

function normalizeNote(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (normalized.length > MAX_NOTE_LENGTH) {
    throw new FeedbackError(`Poznámka může mít nejvýš ${MAX_NOTE_LENGTH} znaků.`, 400);
  }
  return normalized;
}

async function assertFeedbackQuota({ userId, requestIp }) {
  if (userId) {
    const userResult = await query(
      `
        SELECT COUNT(*)::INTEGER AS count
        FROM app_feedback
        WHERE user_id = $1
          AND created_at >= NOW() - INTERVAL '1 hour'
      `,
      [userId]
    );
    if (Number(userResult.rows[0]?.count || 0) >= MAX_PER_USER_PER_HOUR) {
      throw new FeedbackError('Zpráv je za poslední hodinu moc. Zkuste to prosím později.', 429);
    }
    return;
  }

  if (!requestIp) {
    return;
  }

  // Anonymní hlášení nemá uživatele, tak se limituje aspoň podle IP. IP se
  // neukládá, počítá se jen proti hashovanému sloupci v paměti procesu.
  const anonymousCount = anonymousSubmissions.get(requestIp);
  const now = Date.now();

  if (!anonymousCount || now >= anonymousCount.resetAt) {
    anonymousSubmissions.set(requestIp, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return;
  }

  if (anonymousCount.count >= MAX_PER_IP_PER_HOUR) {
    throw new FeedbackError('Zpráv je za poslední hodinu moc. Zkuste to prosím později.', 429);
  }

  anonymousCount.count += 1;
}

const anonymousSubmissions = new Map();

async function createFeedback({
  kind,
  message,
  contactEmail,
  userId = null,
  username = '',
  appVersion = '',
  platform = '',
  osVersion = '',
  deviceModel = '',
  appScreen = '',
  requestIp = null,
}) {
  const normalizedUserId =
    typeof userId === 'string' && userId.trim() ? userId.trim().toLowerCase() : null;
  const normalizedKind = normalizeKind(kind);
  const normalizedMessage = normalizeMessage(message);

  await assertFeedbackQuota({ userId: normalizedUserId, requestIp });

  const id = createId('feedback');
  await query(
    `
      INSERT INTO app_feedback (
        id,
        kind,
        message,
        contact_email,
        user_id,
        username,
        app_version,
        platform,
        os_version,
        device_model,
        app_screen,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
    `,
    [
      id,
      normalizedKind,
      normalizedMessage,
      normalizeContactEmail(contactEmail),
      normalizedUserId,
      normalizeMeta(username),
      normalizeMeta(appVersion),
      normalizeMeta(platform),
      normalizeMeta(osVersion),
      normalizeMeta(deviceModel),
      normalizeMeta(appScreen),
    ]
  );

  return { id, kind: normalizedKind, status: 'new' };
}

async function listFeedback({ status = 'new', queryText = '', limit = 200 } = {}) {
  const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : 'new';
  const normalizedQuery = typeof queryText === 'string' ? queryText.trim() : '';
  const normalizedLimit = Math.min(Math.max(Number(limit) || 200, 1), 500);

  const conditions = [];
  const params = [];

  if (normalizedStatus && normalizedStatus !== 'all') {
    if (!STATUSES.has(normalizedStatus)) {
      throw new FeedbackError(`Neznámý stav "${normalizedStatus}".`, 400);
    }
    params.push(normalizedStatus);
    conditions.push(`feedback.status = $${params.length}`);
  }

  if (normalizedQuery) {
    params.push(`%${normalizedQuery}%`);
    const placeholder = `$${params.length}`;
    conditions.push(`(
      feedback.message ILIKE ${placeholder}
      OR feedback.username ILIKE ${placeholder}
      OR feedback.contact_email ILIKE ${placeholder}
      OR COALESCE(feedback.user_id, '') ILIKE ${placeholder}
      OR feedback.app_version ILIKE ${placeholder}
    )`);
  }

  params.push(normalizedLimit);

  const result = await query(
    `
      SELECT
        feedback.*,
        admin_user.name AS resolved_by_admin_name
      FROM app_feedback feedback
      LEFT JOIN admin_users admin_user ON admin_user.id = feedback.resolved_by_admin_id
      ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY feedback.created_at DESC, feedback.id ASC
      LIMIT $${params.length}
    `,
    params
  );

  return result.rows.map(mapFeedbackRow);
}

async function updateFeedbackStatus({ feedbackId, status, adminNote, actorAdminId = null }) {
  const normalizedId =
    typeof feedbackId === 'string' && feedbackId.trim() ? feedbackId.trim() : null;
  if (!normalizedId) {
    throw new FeedbackError('Chybí ID zpětné vazby.', 400);
  }

  const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
  if (!STATUSES.has(normalizedStatus)) {
    throw new FeedbackError(`Neznámý stav "${status}".`, 400);
  }

  const isClosed = normalizedStatus === 'resolved' || normalizedStatus === 'rejected';
  const result = await query(
    `
      UPDATE app_feedback
      SET status = $2,
          admin_note = $3,
          resolved_at = CASE WHEN $4::BOOLEAN THEN NOW() ELSE NULL END,
          resolved_by_admin_id = CASE WHEN $4::BOOLEAN THEN $5 ELSE NULL END,
          updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [normalizedId, normalizedStatus, normalizeNote(adminNote), isClosed, actorAdminId]
  );

  if (result.rowCount === 0) {
    throw new FeedbackError(`Zpětná vazba "${normalizedId}" nebyla nalezena.`, 404);
  }

  const items = await listFeedback({ status: 'all', limit: 500 });
  return items.find((item) => item.id === normalizedId) || null;
}

/** Počty pro přehled v adminu. */
async function getFeedbackStats() {
  const result = await query(`
    SELECT
      COUNT(*)::INTEGER AS total,
      COUNT(*) FILTER (WHERE status = 'new')::INTEGER AS new_count,
      COUNT(*) FILTER (WHERE status = 'triaged')::INTEGER AS triaged_count,
      COUNT(*) FILTER (WHERE kind = 'bug' AND status IN ('new', 'triaged'))::INTEGER AS open_bug_count
    FROM app_feedback
  `);

  const row = result.rows[0] || {};
  return {
    total: Number(row.total || 0),
    newCount: Number(row.new_count || 0),
    triagedCount: Number(row.triaged_count || 0),
    openBugCount: Number(row.open_bug_count || 0),
  };
}

/**
 * Odpojí zpětnou vazbu od mazaného účtu a smaže kontaktní e-mail.
 *
 * Cizí klíč sám `user_id` vynuluje, ale `contact_email` je taky osobní údaj
 * a po smazání účtu v DB nemá co dělat. Text hlášení zůstává — je to
 * provozní záznam o chybě, ne profil uživatele.
 */
async function anonymizeFeedbackForUser(client, userId) {
  const normalizedUserId =
    typeof userId === 'string' && userId.trim() ? userId.trim().toLowerCase() : null;
  if (!normalizedUserId) {
    return;
  }

  const executor = client || { query };
  await executor.query(
    `
      UPDATE app_feedback
      SET contact_email = '',
          username = '',
          updated_at = NOW()
      WHERE user_id = $1
    `,
    [normalizedUserId]
  );
}

function mapFeedbackRow(row) {
  return {
    id: row.id,
    kind: row.kind,
    message: row.message || '',
    contactEmail: row.contact_email || '',
    userId: row.user_id || null,
    username: row.username || '',
    appVersion: row.app_version || '',
    platform: row.platform || '',
    osVersion: row.os_version || '',
    deviceModel: row.device_model || '',
    appScreen: row.app_screen || '',
    status: row.status,
    adminNote: row.admin_note || '',
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    resolvedAt: toIsoString(row.resolved_at),
    resolvedByAdminId: row.resolved_by_admin_id || null,
    resolvedByAdminName: row.resolved_by_admin_name || '',
  };
}

function toIsoString(value) {
  if (!value) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

module.exports = {
  FeedbackError,
  MAX_MESSAGE_LENGTH,
  anonymizeFeedbackForUser,
  createFeedback,
  getFeedbackStats,
  listFeedback,
  updateFeedbackStatus,
};
