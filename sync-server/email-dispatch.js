const { randomUUID } = require('node:crypto');
const { query } = require('./db');
const { createId } = require('./auth-crypto');

/**
 * O13: e-mailove notifikace.
 *
 * Posilani ma dva kroky: `enqueueEmail` zapise e-mail do `email_queue`
 * (i kdyz provider jeste nastaveny neni, aby se nic neztratilo), a sweep
 * `runEmailQueueSweep` ho predava provideru s retry a backoffem.
 *
 * Provider se vybira podle `EMAIL_PROVIDER`:
 * - `resend` - produkcni cesta, potrebuje `EMAIL_API_KEY` a `EMAIL_FROM`
 * - `log` - vypise e-mail do logu, uzitecne pro vyvoj
 * - nic / neznamy - fronta se neodesila a zaznamy zustavaji `pending`
 */

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
/** Strop na uzivatele za hodinu, aby chyba v emitoru nezaplavila inbox. */
const PER_USER_HOURLY_LIMIT = 10;
const DIGEST_WINDOW_DAYS = 7;

class EmailDispatchError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'EmailDispatchError';
    this.statusCode = statusCode;
  }
}

function getEmailConfig() {
  const provider = String(process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const apiKey = String(process.env.EMAIL_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || '').trim();
  const appUrl = String(process.env.SYNC_PUBLIC_URL || '').trim();

  if (provider === 'resend') {
    return {
      provider,
      apiKey,
      from,
      appUrl,
      configured: Boolean(apiKey && from),
      reason: apiKey ? (from ? null : 'Chybí EMAIL_FROM.') : 'Chybí EMAIL_API_KEY.',
    };
  }

  if (provider === 'log') {
    return {
      provider,
      apiKey: '',
      from: from || 'noreply@localhost',
      appUrl,
      configured: true,
      reason: null,
    };
  }

  return {
    provider: provider || 'none',
    apiKey: '',
    from: '',
    appUrl,
    configured: false,
    reason: 'EMAIL_PROVIDER není nastavený (podporované: resend, log).',
  };
}

function getQueueIntervalMinutes() {
  const raw = process.env.SYNC_EMAIL_QUEUE_INTERVAL_MINUTES;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return 5;
  }
  const parsed = Number.parseInt(String(raw).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Zaradi e-mail do fronty. Respektuje preference i hodinovy strop; kdyz se
 * posilat nema, vrati `null` a nic nezapise.
 */
async function enqueueEmail({ userId, kind = 'transactional', subject, bodyText, bodyHtml, notificationId = null }) {
  const normalizedUserId = normalizeUserId(userId);
  const recipient = await getRecipient(normalizedUserId);
  if (!recipient || !recipient.email) {
    return null;
  }
  if (!recipient.emailEnabled) {
    return null;
  }
  if (kind === 'digest' && !recipient.emailWeeklyDigest) {
    return null;
  }

  const recentResult = await query(
    `
      SELECT COUNT(*)::INTEGER AS recent_count
      FROM email_queue
      WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '1 hour'
    `,
    [normalizedUserId]
  );
  if (Number(recentResult.rows[0]?.recent_count || 0) >= PER_USER_HOURLY_LIMIT) {
    console.warn(`[email] hodinový strop e-mailů pro ${normalizedUserId} vyčerpán, přeskakuji`);
    return null;
  }

  const unsubscribeToken = await ensureUnsubscribeToken(normalizedUserId);
  const config = getEmailConfig();
  const unsubscribeUrl = buildUnsubscribeUrl(config.appUrl, unsubscribeToken);

  const id = createId('email');
  const result = await query(
    `
      INSERT INTO email_queue (
        id, user_id, to_email, kind, subject, body_text, body_html, notification_id,
        status, attempts, scheduled_at, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', 0, NOW(), NOW(), NOW())
      RETURNING *
    `,
    [
      id,
      normalizedUserId,
      recipient.email,
      kind,
      subject,
      appendUnsubscribeText(bodyText, unsubscribeUrl),
      appendUnsubscribeHtml(bodyHtml, unsubscribeUrl),
      notificationId,
    ]
  );

  return mapQueueRow(result.rows[0]);
}

/** Z notifikace postavi transakcni e-mail. Volano z `notifications.js`. */
async function enqueueNotificationEmail(notification) {
  if (!notification) {
    return null;
  }

  return enqueueEmail({
    userId: notification.userId,
    kind: 'transactional',
    subject: notification.title,
    bodyText: buildNotificationText(notification),
    bodyHtml: buildNotificationHtml(notification),
    notificationId: notification.id,
  });
}

/** Jeden pruchod frontou. Bez nastaveneho provideru nic neposila. */
async function runEmailQueueSweep() {
  const config = getEmailConfig();
  if (!config.configured) {
    return { configured: false, sentCount: 0, failedCount: 0, reason: config.reason };
  }

  const pending = await query(
    `
      SELECT *
      FROM email_queue
      WHERE status = 'pending' AND attempts < $1 AND scheduled_at <= NOW()
      ORDER BY created_at ASC
      LIMIT $2
    `,
    [MAX_ATTEMPTS, BATCH_SIZE]
  );

  let sentCount = 0;
  let failedCount = 0;

  for (const row of pending.rows) {
    try {
      await sendViaProvider(config, mapQueueRow(row));
      await query(
        `UPDATE email_queue SET status = 'sent', sent_at = NOW(), attempts = attempts + 1, updated_at = NOW() WHERE id = $1`,
        [row.id]
      );
      sentCount += 1;
    } catch (error) {
      const attempts = Number(row.attempts || 0) + 1;
      const exhausted = attempts >= MAX_ATTEMPTS;
      // Backoff v minutach: 5, 10, 20, 40 - pri vycerpanych pokusech `failed`.
      const delayMinutes = Math.min(5 * 2 ** (attempts - 1), 60);
      await query(
        `
          UPDATE email_queue
          SET
            status = $2,
            attempts = $3,
            last_error = $4,
            scheduled_at = NOW() + ($5 || ' minutes')::INTERVAL,
            updated_at = NOW()
          WHERE id = $1
        `,
        [row.id, exhausted ? 'failed' : 'pending', attempts, error.message, String(delayMinutes)]
      );
      failedCount += 1;
      console.error(`[email] odeslání ${row.id} selhalo (pokus ${attempts}): ${error.message}`);
    }
  }

  return { configured: true, sentCount, failedCount, reason: null };
}

/**
 * Tydenni souhrn novych tras ve sledovanych oblastech. Posila se jen
 * uzivatelum s `email_enabled` a `email_weekly_digest`.
 */
async function runWeeklyEmailDigestSweep() {
  const candidates = await query(
    `
      SELECT user_id, email_digest_sent_at
      FROM notification_preferences
      WHERE email_enabled = TRUE AND email_weekly_digest = TRUE
        AND (
          email_digest_sent_at IS NULL
          OR email_digest_sent_at < NOW() - ($1 || ' days')::INTERVAL
        )
    `,
    [String(DIGEST_WINDOW_DAYS)]
  );

  let queuedCount = 0;

  for (const candidate of candidates.rows) {
    try {
      const routes = await listNewRoutesInWatchedAreas(candidate.user_id, candidate.email_digest_sent_at);
      if (routes.length === 0) {
        continue;
      }

      const queued = await enqueueEmail({
        userId: candidate.user_id,
        kind: 'digest',
        subject: `Nové cesty ve sledovaných oblastech (${routes.length})`,
        bodyText: buildDigestText(routes),
        bodyHtml: buildDigestHtml(routes),
      });

      if (queued) {
        queuedCount += 1;
        await query(
          `UPDATE notification_preferences SET email_digest_sent_at = NOW(), updated_at = NOW() WHERE user_id = $1`,
          [candidate.user_id]
        );
      }
    } catch (error) {
      console.error(`[email] souhrn pro ${candidate.user_id} selhal: ${error.message}`);
    }
  }

  return { candidateCount: candidates.rowCount, queuedCount };
}

async function listNewRoutesInWatchedAreas(userId, since) {
  const sinceDate =
    since instanceof Date
      ? since
      : since
        ? new Date(since)
        : new Date(Date.now() - DIGEST_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const result = await query(
    `
      SELECT
        route.id,
        route.name AS route_name,
        route.grade,
        area.name AS area_name,
        route.created_at
      FROM catalog_routes route
      INNER JOIN catalog_areas area ON area.id = route.area_id
      WHERE route.created_at >= $2
        AND (
          EXISTS (
            SELECT 1
            FROM watchlist_items w
            WHERE w.user_id = $1
              AND (
                (w.entity_type = 'area' AND w.entity_id = route.area_id)
                OR (w.entity_type = 'crag' AND w.entity_id = route.crag_id)
                OR (w.entity_type = 'sector' AND w.entity_id = route.sector_id)
                OR (w.entity_type = 'route' AND w.entity_id = route.id)
              )
          )
          OR EXISTS (
            SELECT 1
            FROM app_user_watched_areas a
            WHERE a.user_id = $1 AND a.area_id = route.area_id
          )
        )
      ORDER BY route.created_at DESC
      LIMIT 50
    `,
    [normalizeUserId(userId), sinceDate]
  );

  return result.rows.map((row) => ({
    id: row.id,
    routeName: row.route_name || row.id,
    grade: row.grade || '',
    areaName: row.area_name || '',
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  }));
}

/**
 * Odhlaseni z e-mailu podle tokenu z odkazu. Vypne `email_enabled`, ostatni
 * kanaly necha byt.
 */
async function unsubscribeByToken(token) {
  const normalized = typeof token === 'string' ? token.trim() : '';
  if (!normalized) {
    throw new EmailDispatchError('Chybí token pro odhlášení.', 400);
  }

  const result = await query(
    `
      UPDATE notification_preferences
      SET email_enabled = FALSE, email_weekly_digest = FALSE, updated_at = NOW()
      WHERE email_unsubscribe_token = $1
      RETURNING user_id
    `,
    [normalized]
  );

  if (result.rowCount === 0) {
    throw new EmailDispatchError('Odkaz na odhlášení je neplatný nebo už byl použitý.', 404);
  }

  return { userId: result.rows[0].user_id, unsubscribed: true };
}

async function getEmailQueueStats() {
  const result = await query(
    `
      SELECT status, COUNT(*)::INTEGER AS count
      FROM email_queue
      GROUP BY status
    `
  );

  const stats = { pending: 0, sent: 0, failed: 0, skipped: 0 };
  result.rows.forEach((row) => {
    if (row.status in stats) {
      stats[row.status] = Number(row.count || 0);
    }
  });

  const config = getEmailConfig();
  return {
    provider: config.provider,
    configured: config.configured,
    reason: config.reason,
    ...stats,
  };
}

async function getRecipient(userId) {
  const result = await query(
    `
      SELECT
        u.user_id,
        u.email,
        COALESCE(prefs.email_enabled, FALSE) AS email_enabled,
        COALESCE(prefs.email_weekly_digest, TRUE) AS email_weekly_digest
      FROM app_users u
      LEFT JOIN notification_preferences prefs ON prefs.user_id = u.user_id
      WHERE u.user_id = $1
      LIMIT 1
    `,
    [userId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    userId: row.user_id,
    email: row.email || null,
    emailEnabled: Boolean(row.email_enabled),
    emailWeeklyDigest: Boolean(row.email_weekly_digest),
  };
}

async function ensureUnsubscribeToken(userId) {
  const existing = await query(
    `SELECT email_unsubscribe_token FROM notification_preferences WHERE user_id = $1`,
    [userId]
  );
  const current = existing.rows[0]?.email_unsubscribe_token || null;
  if (current) {
    return current;
  }

  const token = randomUUID().replace(/-/g, '');
  await query(
    `
      INSERT INTO notification_preferences (user_id, email_unsubscribe_token, created_at, updated_at)
      VALUES ($1, $2, NOW(), NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        email_unsubscribe_token = COALESCE(notification_preferences.email_unsubscribe_token, EXCLUDED.email_unsubscribe_token),
        updated_at = NOW()
      RETURNING email_unsubscribe_token
    `,
    [userId, token]
  );

  const stored = await query(
    `SELECT email_unsubscribe_token FROM notification_preferences WHERE user_id = $1`,
    [userId]
  );
  return stored.rows[0]?.email_unsubscribe_token || token;
}

function buildUnsubscribeUrl(appUrl, token) {
  const base = appUrl ? appUrl.replace(/\/+$/, '') : '';
  return `${base}/unsubscribe?token=${encodeURIComponent(token)}`;
}

function appendUnsubscribeText(bodyText, unsubscribeUrl) {
  return `${bodyText}\n\n---\nOdhlásit e-mailové notifikace: ${unsubscribeUrl}`;
}

function appendUnsubscribeHtml(bodyHtml, unsubscribeUrl) {
  return `${bodyHtml}
<hr />
<p style="font-size:12px;color:#777">
  <a href="${escapeHtml(unsubscribeUrl)}">Odhlásit e-mailové notifikace</a>
</p>`;
}

function buildNotificationText(notification) {
  const lines = [notification.title];
  if (notification.body) {
    lines.push('', notification.body);
  }
  if (notification.payload?.routeName) {
    lines.push('', `Cesta: ${notification.payload.routeName}`);
  }
  return lines.join('\n');
}

function buildNotificationHtml(notification) {
  return `
<h2 style="font-family:system-ui,sans-serif">${escapeHtml(notification.title)}</h2>
${notification.body ? `<p style="font-family:system-ui,sans-serif">${escapeHtml(notification.body)}</p>` : ''}
${
  notification.payload?.routeName
    ? `<p style="font-family:system-ui,sans-serif"><strong>Cesta:</strong> ${escapeHtml(notification.payload.routeName)}</p>`
    : ''
}`.trim();
}

function buildDigestText(routes) {
  const lines = ['Nové cesty ve sledovaných oblastech:', ''];
  routes.forEach((route) => {
    lines.push(`- ${route.routeName}${route.grade ? ` (${route.grade})` : ''} - ${route.areaName}`);
  });
  return lines.join('\n');
}

function buildDigestHtml(routes) {
  const items = routes
    .map(
      (route) =>
        `<li>${escapeHtml(route.routeName)}${route.grade ? ` (${escapeHtml(route.grade)})` : ''} - ${escapeHtml(route.areaName)}</li>`
    )
    .join('');
  return `
<h2 style="font-family:system-ui,sans-serif">Nové cesty ve sledovaných oblastech</h2>
<ul style="font-family:system-ui,sans-serif">${items}</ul>`.trim();
}

async function sendViaProvider(config, email) {
  if (config.provider === 'log') {
    console.log(
      `[email:log] -> ${email.toEmail} | ${email.subject}\n${email.bodyText}`
    );
    return;
  }

  if (config.provider === 'resend') {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.from,
        to: [email.toEmail],
        subject: email.subject,
        text: email.bodyText,
        html: email.bodyHtml,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Resend HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }
    return;
  }

  throw new Error(`Neznámý e-mailový provider: ${config.provider}`);
}

function mapQueueRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    toEmail: row.to_email,
    kind: row.kind,
    subject: row.subject,
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    notificationId: row.notification_id || null,
    status: row.status,
    attempts: Number(row.attempts || 0),
    lastError: row.last_error || null,
    scheduledAt: row.scheduled_at?.toISOString?.() || row.scheduled_at,
    sentAt: row.sent_at?.toISOString?.() || row.sent_at || null,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new EmailDispatchError('Chybí userId.', 400);
  }
  return normalized;
}

/** Periodicky sweep fronty i tydenniho souhrnu. */
function startEmailScheduler() {
  const intervalMinutes = getQueueIntervalMinutes();
  if (intervalMinutes <= 0) {
    return null;
  }

  const config = getEmailConfig();
  if (!config.configured) {
    console.log(`[email] provider není nastavený (${config.reason}), fronta se neodesílá`);
    return null;
  }

  let digestTickCounter = 0;
  const ticksPerDay = Math.max(1, Math.round((24 * 60) / intervalMinutes));

  const timer = setInterval(() => {
    runEmailQueueSweep()
      .then((result) => {
        if (result.sentCount > 0 || result.failedCount > 0) {
          console.log(`[email] odesláno: ${result.sentCount}, selhalo: ${result.failedCount}`);
        }
      })
      .catch((error) => {
        console.error(`[email] sweep selhal: ${error.message}`);
      });

    digestTickCounter += 1;
    if (digestTickCounter >= ticksPerDay) {
      digestTickCounter = 0;
      runWeeklyEmailDigestSweep()
        .then((result) => {
          if (result.queuedCount > 0) {
            console.log(`[email] týdenní souhrn zařazen pro ${result.queuedCount} uživatelů`);
          }
        })
        .catch((error) => {
          console.error(`[email] týdenní souhrn selhal: ${error.message}`);
        });
    }
  }, intervalMinutes * 60 * 1000);

  timer.unref?.();
  return timer;
}

module.exports = {
  EmailDispatchError,
  MAX_ATTEMPTS,
  PER_USER_HOURLY_LIMIT,
  enqueueEmail,
  enqueueNotificationEmail,
  getEmailConfig,
  getEmailQueueStats,
  getQueueIntervalMinutes,
  runEmailQueueSweep,
  runWeeklyEmailDigestSweep,
  startEmailScheduler,
  unsubscribeByToken,
};
