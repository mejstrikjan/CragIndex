const { query } = require('./db');
const { createId } = require('./auth-crypto');

class NotificationDeviceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'NotificationDeviceError';
    this.statusCode = statusCode;
  }
}

async function registerNotificationDevice({ userId, expoPushToken, platform = null, deviceName = null, appVersion = null }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedToken = normalizeExpoPushToken(expoPushToken);
  const normalizedPlatform = normalizePlatform(platform);
  const normalizedDeviceName = normalizeOptionalText(deviceName, 120);
  const normalizedAppVersion = normalizeOptionalText(appVersion, 40);
  const id = createId('notif-device');

  const result = await query(
    `
      INSERT INTO notification_devices (
        id,
        user_id,
        expo_push_token,
        platform,
        device_name,
        app_version,
        created_at,
        updated_at,
        last_seen_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), NOW())
      ON CONFLICT (expo_push_token) DO UPDATE SET
        user_id = EXCLUDED.user_id,
        platform = EXCLUDED.platform,
        device_name = EXCLUDED.device_name,
        app_version = EXCLUDED.app_version,
        updated_at = NOW(),
        last_seen_at = NOW()
      RETURNING id, user_id, expo_push_token, platform, device_name, app_version, created_at, updated_at, last_seen_at
    `,
    [id, normalizedUserId, normalizedToken, normalizedPlatform, normalizedDeviceName, normalizedAppVersion]
  );

  return mapNotificationDeviceRow(result.rows[0]);
}

async function unregisterNotificationDevice({ userId, expoPushToken }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedToken = normalizeExpoPushToken(expoPushToken);

  const result = await query(
    `
      DELETE FROM notification_devices
      WHERE user_id = $1 AND expo_push_token = $2
    `,
    [normalizedUserId, normalizedToken]
  );

  return {
    removed: result.rowCount > 0,
  };
}

async function listNotificationDevicesForUser(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT id, user_id, expo_push_token, platform, device_name, app_version, created_at, updated_at, last_seen_at
      FROM notification_devices
      WHERE user_id = $1
      ORDER BY updated_at DESC, created_at DESC
    `,
    [normalizedUserId]
  );

  return result.rows.map(mapNotificationDeviceRow);
}

async function deleteNotificationDeviceByToken(expoPushToken) {
  const normalizedToken = normalizeExpoPushToken(expoPushToken);
  await query(
    `
      DELETE FROM notification_devices
      WHERE expo_push_token = $1
    `,
    [normalizedToken]
  );
}

async function sendPushNotificationToUser(userId, message) {
  const devices = await listNotificationDevicesForUser(userId);
  if (devices.length === 0) {
    return { sent: 0, removed: 0 };
  }

  const messages = devices.map((device) => ({
    to: device.expoPushToken,
    title: message.title,
    body: message.body || undefined,
    data: message.data || undefined,
    sound: 'default',
  }));

  return sendExpoPushMessages(messages);
}

async function sendExpoPushMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { sent: 0, removed: 0 };
  }

  if (typeof fetch !== 'function') {
    throw new NotificationDeviceError('Node runtime nepodporuje fetch potřebný pro Expo push.', 500);
  }

  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(messages),
  });

  if (!response.ok) {
    throw new NotificationDeviceError(`Expo push endpoint returned ${response.status}.`, 502);
  }

  const payload = await response.json().catch(() => null);
  const tickets = Array.isArray(payload?.data) ? payload.data : [];
  const invalidTokens = [];

  tickets.forEach((ticket, index) => {
    if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') {
      invalidTokens.push(messages[index]?.to);
    }
  });

  await Promise.all(
    invalidTokens
      .filter((token) => typeof token === 'string' && token.trim())
      .map((token) =>
        deleteNotificationDeviceByToken(token).catch((error) => {
          console.error('[push-devices] failed to delete invalid token:', error.message);
        })
      )
  );

  return {
    sent: messages.length,
    removed: invalidTokens.length,
  };
}

function mapNotificationDeviceRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    expoPushToken: row.expo_push_token,
    platform: row.platform || null,
    deviceName: row.device_name || null,
    appVersion: row.app_version || null,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
    lastSeenAt: row.last_seen_at?.toISOString?.() || row.last_seen_at,
  };
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new NotificationDeviceError('Chybí userId.', 400);
  }
  return normalized;
}

function normalizeExpoPushToken(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    throw new NotificationDeviceError('Chybí expoPushToken.', 400);
  }

  const isValid =
    /^ExpoPushToken\[[^\]]+\]$/.test(normalized) ||
    /^ExponentPushToken\[[^\]]+\]$/.test(normalized);

  if (!isValid) {
    throw new NotificationDeviceError('Neplatný Expo push token.', 400);
  }

  return normalized;
}

function normalizePlatform(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    return null;
  }
  if (!['ios', 'android'].includes(normalized)) {
    throw new NotificationDeviceError('Neplatná platforma zařízení.', 400);
  }
  return normalized;
}

function normalizeOptionalText(value, maxLength) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    return null;
  }
  return normalized.slice(0, maxLength);
}

module.exports = {
  NotificationDeviceError,
  registerNotificationDevice,
  unregisterNotificationDevice,
  sendPushNotificationToUser,
};
