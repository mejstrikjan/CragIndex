const crypto = require('crypto');
const { verifyGoogleIdToken } = require('./google-auth');
const {
  createId,
  createOpaqueToken,
  createPasswordHash,
  hashSessionToken,
  verifyPasswordHash,
} = require('./auth-crypto');
const { query, withTransaction } = require('./db');

const DEFAULT_SESSION_DAYS = Number(process.env.SYNC_ADMIN_SESSION_DAYS || 14);

class AdminAuthError extends Error {
  constructor(message, statusCode = 401) {
    super(message);
    this.name = 'AdminAuthError';
    this.statusCode = statusCode;
  }
}

async function loginAdmin({ email, password }) {
  const normalizedEmail = requireEmail(email);
  const normalizedPassword = requirePassword(password);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const userResult = await client.query(
      `
        SELECT id, email, name, role, password_hash, active, created_at, updated_at
        FROM admin_users
        WHERE LOWER(email) = LOWER($1)
      `,
      [normalizedEmail]
    );

    const user = userResult.rows[0];
    if (!user || !user.active || !verifyPasswordHash(normalizedPassword, user.password_hash)) {
      throw new AdminAuthError('Neplatný e-mail nebo heslo.', 401);
    }

    const sessionToken = createOpaqueToken();
    const sessionId = createId('session');
    const expiresAt = new Date(Date.now() + DEFAULT_SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

    await client.query(
      `
        INSERT INTO admin_sessions (id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, $4)
      `,
      [sessionId, user.id, hashSessionToken(sessionToken), expiresAt]
    );

    return {
      token: sessionToken,
      tokenType: 'Bearer',
      expiresAt,
      user: sanitizeAdminUserRow(user),
    };
  });
}

/**
 * Přihlášení do adminu Google účtem.
 *
 * Záměrně **nezakládá** admin účty. Google tu jen prokazuje, že jsi vlastník
 * e-mailu; jestli ten e-mail něco smí, rozhoduje dál tabulka `admin_users`,
 * kam se dostaneš jen přes jiného admina nebo `make-admin.js`. Kdyby se účty
 * zakládaly samy, stačilo by k adminu mít Google účet.
 *
 * Heslo zůstává funkční: tohle je druhá cesta dovnitř, ne náhrada.
 */
async function loginAdminWithGoogle({ idToken }) {
  const profile = await verifyGoogleIdToken(idToken);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const userResult = await client.query(
      `
        SELECT id, email, name, role, password_hash, active, created_at, updated_at
        FROM admin_users
        WHERE LOWER(email) = LOWER($1)
      `,
      [profile.email]
    );

    const user = userResult.rows[0];
    // Stejná hláška pro „účet neexistuje" i „je zablokovaný". Jinak by šlo
    // přes přihlašovací formulář zjišťovat, kdo je v projektu admin.
    if (!user || !user.active) {
      throw new AdminAuthError(
        `Účet "${profile.email}" nemá přístup do administrace.`,
        403
      );
    }

    const sessionToken = createOpaqueToken();
    const sessionId = createId('session');
    const expiresAt = new Date(Date.now() + DEFAULT_SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

    await client.query(
      `
        INSERT INTO admin_sessions (id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, $4)
      `,
      [sessionId, user.id, hashSessionToken(sessionToken), expiresAt]
    );

    return {
      token: sessionToken,
      tokenType: 'Bearer',
      expiresAt,
      user: sanitizeAdminUserRow(user),
    };
  });
}

/**
 * Udělí admin roli uživateli aplikace.
 *
 * Řeší přesně ten případ, kvůli kterému dřív musel admin do konzole: člověk
 * už má účet v aplikaci a má se z něj stát moderátor. Páruje se e-mailem,
 * stejně jako všechno ostatní mezi oběma světy.
 *
 * Heslo nikdo nezadává, protože `admin_users.password_hash` je povinný a
 * vymýšlet za uživatele heslo je horší než mu ho vygenerovat. Vrací se jednou
 * a dál se nedá zjistit; kdo má Google login, nepotřebuje ho vůbec.
 *
 * Už existujícímu admin účtu se jen upraví role a heslo zůstane.
 */
async function grantAdminRoleToEmail({ email, name, role }) {
  const normalizedEmail = requireEmail(email);
  const normalizedRole = requireRole(role);

  const existing = await query(
    `SELECT id, email, name, role, active FROM admin_users WHERE LOWER(email) = LOWER($1)`,
    [normalizedEmail]
  );

  if (existing.rowCount > 0) {
    const row = existing.rows[0];
    const updated = await updateAdminUser(row.id, { role: normalizedRole, active: true });
    return { user: updated, generatedPassword: null, created: false };
  }

  // 18 bajtů v base64url je 24 znaků bez znaků, co se pletou při přepisu.
  const generatedPassword = crypto.randomBytes(18).toString('base64url');
  const created = await createAdminUser({
    email: normalizedEmail,
    name: (typeof name === 'string' && name.trim()) || normalizedEmail.split('@')[0],
    role: normalizedRole,
    password: generatedPassword,
  });

  return { user: created, generatedPassword, created: true };
}

async function getAdminSession(token, { touch = true } = {}) {
  const normalizedToken = requireToken(token);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const sessionResult = await client.query(
      `
        SELECT
          session.id AS session_id,
          session.expires_at,
          session.created_at AS session_created_at,
          session.last_seen_at,
          admin_user.id AS user_id,
          admin_user.email,
          admin_user.name,
          admin_user.role,
          admin_user.active,
          admin_user.created_at AS user_created_at,
          admin_user.updated_at AS user_updated_at
        FROM admin_sessions session
        INNER JOIN admin_users admin_user ON admin_user.id = session.user_id
        WHERE session.token_hash = $1
          AND session.expires_at > NOW()
      `,
      [hashSessionToken(normalizedToken)]
    );

    const row = sessionResult.rows[0];
    if (!row || !row.active) {
      return null;
    }

    if (touch) {
      await client.query(
        `
          UPDATE admin_sessions
          SET last_seen_at = NOW()
          WHERE id = $1
        `,
        [row.session_id]
      );
    }

    return {
      id: row.session_id,
      expiresAt: toIsoString(row.expires_at),
      createdAt: toIsoString(row.session_created_at),
      lastSeenAt: toIsoString(row.last_seen_at),
      user: {
        id: row.user_id,
        email: row.email,
        name: row.name,
        role: row.role,
        active: Boolean(row.active),
        createdAt: toIsoString(row.user_created_at),
        updatedAt: toIsoString(row.user_updated_at),
      },
    };
  });
}

async function logoutAdmin(token) {
  const normalizedToken = requireToken(token);

  const result = await query(
    `
      DELETE FROM admin_sessions
      WHERE token_hash = $1
    `,
    [hashSessionToken(normalizedToken)]
  );

  return {
    revoked: result.rowCount > 0,
  };
}

async function listAdminUsers() {
  const result = await query(`
    SELECT
      admin_user.id,
      admin_user.email,
      admin_user.name,
      admin_user.role,
      admin_user.active,
      admin_user.created_at,
      admin_user.updated_at,
      MAX(session.last_seen_at) AS last_seen_at,
      COUNT(session.id)::INTEGER AS active_session_count
    FROM admin_users admin_user
    LEFT JOIN admin_sessions session
      ON session.user_id = admin_user.id
      AND session.expires_at > NOW()
    GROUP BY
      admin_user.id,
      admin_user.email,
      admin_user.name,
      admin_user.role,
      admin_user.active,
      admin_user.created_at,
      admin_user.updated_at
    ORDER BY admin_user.created_at DESC, admin_user.email ASC
  `);

  return result.rows.map((row) => ({
    ...sanitizeAdminUserRow(row),
    lastSeenAt: toIsoString(row.last_seen_at),
    activeSessionCount: Number(row.active_session_count || 0),
  }));
}

async function createAdminUser({ email, name, role, password, active = true }) {
  const normalizedEmail = requireEmail(email);
  const normalizedName = requireName(name);
  const normalizedRole = requireRole(role);
  const normalizedPassword = requirePassword(password);

  return withTransaction(async (client) => {
    const existing = await client.query(
      `
        SELECT id
        FROM admin_users
        WHERE LOWER(email) = LOWER($1)
      `,
      [normalizedEmail]
    );

    if (existing.rowCount > 0) {
      throw new AdminAuthError(`Admin uživatel s e-mailem "${normalizedEmail}" už existuje.`, 409);
    }

    const result = await client.query(
      `
        INSERT INTO admin_users (id, email, name, role, password_hash, active)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id, email, name, role, active, created_at, updated_at
      `,
      [
        createId('admin-user'),
        normalizedEmail,
        normalizedName,
        normalizedRole,
        createPasswordHash(normalizedPassword),
        Boolean(active),
      ]
    );

    return sanitizeAdminUserRow(result.rows[0]);
  });
}

async function updateAdminUser(id, { email, name, role, password, active }, actorUserId = null) {
  const normalizedId = requireId(id, 'Admin user id');

  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `
        SELECT id, email, name, role, password_hash, active, created_at, updated_at
        FROM admin_users
        WHERE id = $1
      `,
      [normalizedId]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      throw new AdminAuthError(`Admin uživatel "${normalizedId}" nebyl nalezen.`, 404);
    }

    const nextRole = role === undefined ? existing.role : requireRole(role);
    const nextActive = active === undefined ? Boolean(existing.active) : Boolean(active);
    const nextEmail = email === undefined ? existing.email : requireEmail(email);
    const nextName = name === undefined ? existing.name : requireName(name);

    if (actorUserId && normalizedId === actorUserId && nextActive === false) {
      throw new AdminAuthError('Nelze deaktivovat právě přihlášený admin účet.', 409);
    }

    await ensureAnotherActiveAdminRemains(client, {
      currentId: normalizedId,
      nextRole,
      nextActive,
      action: 'update',
    });

    const passwordHash =
      typeof password === 'string' && password.trim() ? createPasswordHash(password.trim()) : existing.password_hash;

    const result = await client.query(
      `
        UPDATE admin_users
        SET
          email = $2,
          name = $3,
          role = $4,
          password_hash = $5,
          active = $6,
          updated_at = NOW()
        WHERE id = $1
        RETURNING id, email, name, role, active, created_at, updated_at
      `,
      [normalizedId, nextEmail, nextName, nextRole, passwordHash, nextActive]
    );

    return sanitizeAdminUserRow(result.rows[0]);
  });
}

async function deleteAdminUser(id, actorUserId = null) {
  const normalizedId = requireId(id, 'Admin user id');

  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `
        SELECT id, role, active
        FROM admin_users
        WHERE id = $1
      `,
      [normalizedId]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      throw new AdminAuthError(`Admin uživatel "${normalizedId}" nebyl nalezen.`, 404);
    }

    if (actorUserId && normalizedId === actorUserId) {
      throw new AdminAuthError('Nelze smazat právě přihlášený admin účet.', 409);
    }

    await ensureAnotherActiveAdminRemains(client, {
      currentId: normalizedId,
      nextRole: null,
      nextActive: false,
      action: 'delete',
    });

    const result = await client.query(
      `
        DELETE FROM admin_users
        WHERE id = $1
        RETURNING id
      `,
      [normalizedId]
    );

    return {
      id: result.rows[0]?.id || normalizedId,
      deletedAt: new Date().toISOString(),
    };
  });
}

async function ensureAnotherActiveAdminRemains(client, { currentId, nextRole, nextActive, action }) {
  const isStillActiveAdmin = nextRole === 'admin' && nextActive === true;
  if (action === 'update' && isStillActiveAdmin) {
    return;
  }

  const countResult = await client.query(
    `
      SELECT COUNT(*)::INTEGER AS count
      FROM admin_users
      WHERE role = 'admin'
        AND active = TRUE
        AND id <> $1
    `,
    [currentId]
  );

  const remainingAdmins = Number(countResult.rows[0]?.count || 0);
  if (remainingAdmins === 0) {
    throw new AdminAuthError('Musí zůstat alespoň jeden aktivní admin účet.', 409);
  }
}

async function purgeExpiredSessions(client) {
  await client.query(
    `
      DELETE FROM admin_sessions
      WHERE expires_at <= NOW()
    `
  );
}

function sanitizeAdminUserRow(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    active: Boolean(row.active),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function requireEmail(email) {
  if (typeof email !== 'string' || !email.trim()) {
    throw new AdminAuthError('E-mail je povinný.', 400);
  }
  return email.trim().toLowerCase();
}

function requireName(name) {
  if (typeof name !== 'string' || !name.trim()) {
    throw new AdminAuthError('Jméno je povinné.', 400);
  }
  return name.trim();
}

function requireRole(role) {
  if (role !== 'admin' && role !== 'editor' && role !== 'moderator') {
    throw new AdminAuthError('Role musí být "admin", "editor" nebo "moderator".', 400);
  }
  return role;
}

function requirePassword(password) {
  if (typeof password !== 'string' || !password.trim()) {
    throw new AdminAuthError('Heslo je povinné.', 400);
  }
  return password.trim();
}

function requireToken(token) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new AdminAuthError('Chybí bearer token.', 401);
  }
  return token.trim();
}

function requireId(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AdminAuthError(`${label} must be a non-empty string.`, 400);
  }
  return value.trim();
}

function toIsoString(value) {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

module.exports = {
  AdminAuthError,
  createAdminUser,
  grantAdminRoleToEmail,
  loginAdminWithGoogle,
  deleteAdminUser,
  getAdminSession,
  listAdminUsers,
  loginAdmin,
  logoutAdmin,
  updateAdminUser,
};
