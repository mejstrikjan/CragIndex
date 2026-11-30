const {
  createId,
  createOpaqueToken,
  createPasswordHash,
  hashSessionToken,
  verifyPasswordHash,
} = require('./auth-crypto');
const { anonymizeFeedbackForUser } = require('./feedback');
const { verifyGoogleIdToken } = require('./google-auth');
const { nextMutationId, query, withTransaction } = require('./db');

const DEFAULT_SESSION_DAYS = Number(process.env.SYNC_USER_SESSION_DAYS || 365);

const USER_COLUMNS = `
  user_id,
  email,
  username,
  password_hash,
  google_sub,
  avatar_url,
  active,
  verification_status,
  verified_at,
  verified_by_admin_id,
  created_at,
  updated_at
`;

class UserAuthError extends Error {
  constructor(message, statusCode = 401) {
    super(message);
    this.name = 'UserAuthError';
    this.statusCode = statusCode;
  }
}

async function registerUser({ email, username, password }) {
  const normalizedEmail = requireEmail(email);
  const normalizedUsername = requireUsername(username);
  const normalizedPassword = requirePassword(password);
  const userId = normalizedEmail;

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const existingResult = await client.query(
      `
        SELECT user_id
        FROM app_users
        WHERE LOWER(email) = LOWER($1)
      `,
      [normalizedEmail]
    );

    if (existingResult.rowCount > 0) {
      throw new UserAuthError(`Účet s e-mailem "${normalizedEmail}" už existuje.`, 409);
    }

    const userResult = await client.query(
      `
        INSERT INTO app_users (user_id, email, username, password_hash, active)
        VALUES ($1, $2, $3, $4, TRUE)
        RETURNING
          user_id,
          email,
          username,
          password_hash,
          google_sub,
          avatar_url,
          active,
          verification_status,
          verified_at,
          verified_by_admin_id,
          created_at,
          updated_at
      `,
      [userId, normalizedEmail, normalizedUsername, createPasswordHash(normalizedPassword)]
    );

    const user = userResult.rows[0];
    await upsertUserProfileSyncRecord(client, user);
    return createUserSessionResponse(client, user);
  });
}

async function loginUser({ email, password }) {
  const normalizedEmail = requireEmail(email);
  const normalizedPassword = requirePasswordValue(password);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const userResult = await client.query(
      `
        SELECT
          user_id,
          email,
          username,
          password_hash,
          google_sub,
          avatar_url,
          active,
          verification_status,
          verified_at,
          verified_by_admin_id,
          created_at,
          updated_at
        FROM app_users
        WHERE LOWER(email) = LOWER($1)
      `,
      [normalizedEmail]
    );

    const user = userResult.rows[0];

    // Účet vytvořený přes Google heslo nemá - ať uživatel neháda, proč mu nic nefunguje.
    if (user && user.active && !user.password_hash && user.google_sub) {
      throw new UserAuthError(
        'Tento účet používá přihlášení přes Google. Přihlaste se tlačítkem "Pokračovat s Googlem".',
        409
      );
    }

    if (!user || !user.active || !verifyPasswordHash(normalizedPassword, user.password_hash)) {
      throw new UserAuthError('Neplatný e-mail nebo heslo.', 401);
    }

    await upsertUserProfileSyncRecord(client, user);
    return createUserSessionResponse(client, user);
  });
}

/**
 * Přihlášení/registrace přes Google.
 *
 * Párování účtu je dvoustupňové:
 *  1. podle `google_sub` (stabilní ID Google účtu - nemění se ani při změně e-mailu),
 *  2. podle e-mailu - tím se Google připojí k už existujícímu účtu se stejným
 *     e-mailem, protože `user_id` v celé databázi JE lowercase e-mail.
 * Linkování podle e-mailu je bezpečné jen proto, že `verifyGoogleIdToken`
 * odmítne token s neověřeným e-mailem.
 */
async function loginWithGoogle({ idToken }) {
  const profile = await verifyGoogleIdToken(idToken);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const bySubResult = await client.query(
      `
        SELECT ${USER_COLUMNS}
        FROM app_users
        WHERE google_sub = $1
      `,
      [profile.googleSub]
    );

    let user = bySubResult.rows[0] || null;

    if (!user) {
      const byEmailResult = await client.query(
        `
          SELECT ${USER_COLUMNS}
          FROM app_users
          WHERE LOWER(email) = LOWER($1)
        `,
        [profile.email]
      );
      const existing = byEmailResult.rows[0] || null;

      if (existing && existing.google_sub && existing.google_sub !== profile.googleSub) {
        throw new UserAuthError(
          `E-mail "${profile.email}" už je propojený s jiným Google účtem.`,
          409
        );
      }

      if (existing) {
        // Připojíme Google k existujícímu účtu; heslo mu necháváme, ať se může
        // přihlásit i po starém.
        const linkedResult = await client.query(
          `
            UPDATE app_users
            SET google_sub = $2,
                avatar_url = COALESCE($3, avatar_url),
                updated_at = NOW()
            WHERE user_id = $1
            RETURNING ${USER_COLUMNS}
          `,
          [existing.user_id, profile.googleSub, profile.avatarUrl]
        );
        user = linkedResult.rows[0];
      } else {
        const createdResult = await client.query(
          `
            INSERT INTO app_users (
              user_id,
              email,
              username,
              password_hash,
              google_sub,
              avatar_url,
              active
            )
            VALUES ($1, $2, $3, NULL, $4, $5, TRUE)
            RETURNING ${USER_COLUMNS}
          `,
          [
            profile.email,
            profile.email,
            requireUsername(profile.displayName),
            profile.googleSub,
            profile.avatarUrl,
          ]
        );
        user = createdResult.rows[0];
      }
    } else if (profile.avatarUrl && profile.avatarUrl !== user.avatar_url) {
      const refreshedResult = await client.query(
        `
          UPDATE app_users
          SET avatar_url = $2,
              updated_at = NOW()
          WHERE user_id = $1
          RETURNING ${USER_COLUMNS}
        `,
        [user.user_id, profile.avatarUrl]
      );
      user = refreshedResult.rows[0];
    }

    if (!user.active) {
      throw new UserAuthError('Účet je deaktivovaný.', 403);
    }

    await upsertUserProfileSyncRecord(client, user);
    return createUserSessionResponse(client, user);
  });
}

async function getUserSession(token, { touch = true } = {}) {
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
          app_user.user_id,
          app_user.email,
          app_user.username,
          app_user.password_hash,
          app_user.google_sub,
          app_user.avatar_url,
          app_user.active,
          app_user.verification_status,
          app_user.verified_at,
          app_user.verified_by_admin_id,
          app_user.created_at AS user_created_at,
          app_user.updated_at AS user_updated_at
        FROM app_sessions session
        INNER JOIN app_users app_user ON app_user.user_id = session.user_id
        WHERE session.token_hash = $1
          AND session.expires_at > NOW()
      `,
      [hashSessionToken(normalizedToken)]
    );

    const row = sessionResult.rows[0];
    if (!row || !row.active) {
      return null;
    }

    let nextExpiresAt = toIsoString(row.expires_at);

    if (touch) {
      nextExpiresAt = new Date(Date.now() + DEFAULT_SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
      await client.query(
        `
          UPDATE app_sessions
          SET last_seen_at = NOW(),
              expires_at = $2
          WHERE id = $1
        `,
        [row.session_id, nextExpiresAt]
      );
    }

    return {
      id: row.session_id,
      expiresAt: nextExpiresAt,
      createdAt: toIsoString(row.session_created_at),
      lastSeenAt: toIsoString(row.last_seen_at),
      user: sanitizeUserRow(row),
    };
  });
}

async function logoutUser(token) {
  const normalizedToken = requireToken(token);

  const result = await query(
    `
      DELETE FROM app_sessions
      WHERE token_hash = $1
    `,
    [hashSessionToken(normalizedToken)]
  );

  return {
    revoked: result.rowCount > 0,
  };
}

async function changeUserPassword({ userId, currentPassword, nextPassword }) {
  const normalizedUserId = requireUserId(userId);
  const normalizedCurrentPassword = requirePasswordValue(currentPassword);
  const normalizedNextPassword = requirePassword(nextPassword);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const result = await client.query(
      `
        SELECT user_id, password_hash, google_sub
        FROM app_users
        WHERE user_id = $1
      `,
      [normalizedUserId]
    );

    const user = result.rows[0];
    if (!user) {
      throw new UserAuthError('Účet nebyl nalezen.', 404);
    }

    if (!user.password_hash) {
      throw new UserAuthError(
        'Tento účet se přihlašuje přes Google a žádné heslo nemá, takže ho nelze změnit.',
        409
      );
    }

    if (!verifyPasswordHash(normalizedCurrentPassword, user.password_hash)) {
      throw new UserAuthError('Současné heslo nesouhlasí.', 401);
    }

    await client.query(
      `
        UPDATE app_users
        SET password_hash = $2,
            updated_at = NOW()
        WHERE user_id = $1
      `,
      [normalizedUserId, createPasswordHash(normalizedNextPassword)]
    );

    await client.query(
      `
        DELETE FROM app_sessions
        WHERE user_id = $1
      `,
      [normalizedUserId]
    );
  });
}

/**
 * Změna uživatelského jména.
 *
 * Zdrojem pravdy je `app_users` - odtud jméno čte session, komentáře, fotky
 * i hlášení. Zbylá dvě místa jsou kopie a přepisují se zároveň, aby se
 * nerozešla: synchronizovaný profil (ten si stahuje aplikace) a jméno u cest
 * v katalogu, které se ukládá přímo k cestě.
 *
 * Jména nejsou unikátní, účet se pozná podle e-mailu, takže se kolize neřeší.
 */
async function changeUsername({ userId, username }) {
  const normalizedUserId = requireUserId(userId);
  const nextUsername = requireNewUsername(username);

  return withTransaction((client) => applyUsernameChange(client, normalizedUserId, nextUsername));
}

/**
 * Totéž uvnitř cizí transakce - volá se i z adminu při úpravě účtu.
 * Vrací `null`, když účet nemá přihlašovací identitu (jen sync profil).
 */
async function applyUsernameChange(client, userId, username) {
  const result = await client.query(
    `
      UPDATE app_users
      SET username = $2,
          updated_at = NOW()
      WHERE user_id = $1
      RETURNING ${USER_COLUMNS}
    `,
    [userId, username]
  );

  const user = result.rows[0];
  if (!user) {
    return null;
  }

  await upsertUserProfileSyncRecord(client, user);
  await client.query(
    `
      UPDATE catalog_routes
      SET uploaded_by_name = $2
      WHERE owner_user_id = $1
        AND uploaded_by_name IS DISTINCT FROM $2
    `,
    [userId, username]
  );

  return sanitizeUserRow(user);
}

const USERNAME_MIN_LENGTH = 2;
const USERNAME_MAX_LENGTH = 40;

/**
 * Přísnější než `requireUsername`: ta jen hlídá neprázdnost a používá se i na
 * jména, která už v databázi jsou. Nové jméno, které si člověk volí sám, má
 * mít rozumnou délku a žádné řídicí znaky ani zdvojené mezery.
 */
function requireNewUsername(username) {
  if (typeof username !== 'string') {
    throw new UserAuthError('Uživatelské jméno je povinné.', 400);
  }
  const normalized = username
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const length = Array.from(normalized).length;
  if (length < USERNAME_MIN_LENGTH) {
    throw new UserAuthError(`Uživatelské jméno musí mít alespoň ${USERNAME_MIN_LENGTH} znaky.`, 400);
  }
  if (length > USERNAME_MAX_LENGTH) {
    throw new UserAuthError(`Uživatelské jméno může mít nejvýše ${USERNAME_MAX_LENGTH} znaků.`, 400);
  }
  return normalized;
}

async function adminResetUserPassword({ userId, nextPassword }) {
  const normalizedUserId = requireUserId(userId);
  const normalizedNextPassword = requirePassword(nextPassword);

  return withTransaction(async (client) => {
    await purgeExpiredSessions(client);

    const [userResult, profileResult] = await Promise.all([
      client.query(
        `
          SELECT
            user_id,
            email,
            username,
            active,
            verification_status
          FROM app_users
          WHERE user_id = $1
        `,
        [normalizedUserId]
      ),
      client.query(
        `
          SELECT record_json
          FROM sync_records
          WHERE entity_name = 'user_profile'
            AND LOWER(user_id) = LOWER($1)
            AND LOWER(id) = LOWER($1)
            AND deleted_at IS NULL
          LIMIT 1
        `,
        [normalizedUserId]
      ),
    ]);

    const existingUser = userResult.rows[0] || null;
    const profileRecord = profileResult.rows[0]?.record_json || null;
    if (!existingUser && !profileRecord) {
      throw new UserAuthError('Účet nebyl nalezen.', 404);
    }

    const nextEmail = requireEmail(profileRecord?.email || existingUser?.email || normalizedUserId);
    const nextUsername = requireUsername(profileRecord?.username || existingUser?.username || nextEmail);
    const nextVerificationStatus = requireVerificationStatus(
      profileRecord?.verification_status || existingUser?.verification_status || 'unverified'
    );
    const passwordHash = createPasswordHash(normalizedNextPassword);

    if (existingUser) {
      await client.query(
        `
          UPDATE app_users
          SET
            email = $2,
            username = $3,
            verification_status = $4,
            password_hash = $5,
            updated_at = NOW()
          WHERE user_id = $1
        `,
        [normalizedUserId, nextEmail, nextUsername, nextVerificationStatus, passwordHash]
      );
    } else {
      await client.query(
        `
          INSERT INTO app_users (
            user_id,
            email,
            username,
            password_hash,
            active,
            verification_status
          )
          VALUES ($1, $2, $3, $4, TRUE, $5)
        `,
        [normalizedUserId, nextEmail, nextUsername, passwordHash, nextVerificationStatus]
      );
    }

    const deletedSessionsResult = await client.query(
      `
        DELETE FROM app_sessions
        WHERE user_id = $1
      `,
      [normalizedUserId]
    );

    return {
      userId: normalizedUserId,
      resetAt: new Date().toISOString(),
      createdAuthIdentity: !existingUser,
      revokedSessionCount: deletedSessionsResult.rowCount,
    };
  });
}

async function setUserVerificationStatus({ userId, verificationStatus, actorAdminId = null }) {
  const normalizedUserId = requireUserId(userId);
  const normalizedStatus = requireVerificationStatus(verificationStatus);
  const normalizedActorAdminId =
    typeof actorAdminId === 'string' && actorAdminId.trim() ? actorAdminId.trim() : null;

  return withTransaction(async (client) => {
    const result = await client.query(
      `
        UPDATE app_users
        SET
          verification_status = $2,
          verified_at = CASE WHEN $2 = 'verified' THEN NOW() ELSE NULL END,
          verified_by_admin_id = CASE WHEN $2 = 'verified' THEN $3 ELSE NULL END,
          updated_at = NOW()
        WHERE user_id = $1
        RETURNING
          user_id,
          email,
          username,
          password_hash,
          google_sub,
          avatar_url,
          active,
          verification_status,
          verified_at,
          verified_by_admin_id,
          created_at,
          updated_at
      `,
      [normalizedUserId, normalizedStatus, normalizedActorAdminId]
    );

    const user = result.rows[0];
    if (!user) {
      const profile = await updateSyncOnlyUserVerificationStatus(client, {
        userId: normalizedUserId,
        verificationStatus: normalizedStatus,
        actorAdminId: normalizedActorAdminId,
      });
      if (!profile) {
        throw new UserAuthError('Účet nebyl nalezen.', 404);
      }
      return profile;
    }

    await upsertUserProfileSyncRecord(client, user);
    return sanitizeUserRow(user);
  });
}

async function updateSyncOnlyUserVerificationStatus(
  client,
  { userId, verificationStatus, actorAdminId = null } = {}
) {
  const existingResult = await client.query(
    `
      SELECT version, record_json
      FROM sync_records
      WHERE entity_name = 'user_profile'
        AND user_id = $1
        AND id = $1
    `,
    [userId]
  );

  const existing = existingResult.rows[0] || null;
  if (!existing?.record_json) {
    return null;
  }

  const now = new Date().toISOString();
  const record = {
    ...existing.record_json,
    id: userId,
    user_id: userId,
    username: requireUsername(existing.record_json.username),
    email: requireEmail(existing.record_json.email),
    verification_status: verificationStatus,
    verified_at: verificationStatus === 'verified' ? now : null,
    verified_by_admin_id: verificationStatus === 'verified' ? actorAdminId : null,
    updated_at: now,
    synced: true,
  };

  const mutationId = await nextMutationId(client);
  await client.query(
    `
      INSERT INTO sync_records (
        entity_name,
        id,
        user_id,
        record_json,
        deleted_at,
        server_updated_at,
        version,
        last_mutation_id,
        client_mutation_id
      )
      VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, NULL)
      ON CONFLICT (entity_name, id, user_id)
      DO UPDATE SET
        record_json = EXCLUDED.record_json,
        deleted_at = NULL,
        server_updated_at = EXCLUDED.server_updated_at,
        version = EXCLUDED.version,
        last_mutation_id = EXCLUDED.last_mutation_id,
        client_mutation_id = NULL
    `,
    [
      'user_profile',
      userId,
      userId,
      record,
      now,
      Number(existing.version || 0) + 1,
      mutationId,
    ]
  );

  return {
    userId,
    email: record.email,
    username: record.username,
    active: true,
    verificationStatus: record.verification_status,
    verifiedAt: record.verified_at,
    verifiedByAdminId: record.verified_by_admin_id,
    createdAt: record.created_at || null,
    updatedAt: now,
  };
}

async function deleteUserAuthIdentity(client, userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    return;
  }

  // Cizí klíč sám odpojí `user_id`, ale kontaktní e-mail a jméno u zpětné
  // vazby jsou taky osobní údaje a po smazání účtu v DB nemají co dělat.
  // Musí to proběhnout před DELETE, dokud řádky ještě ukazují na uživatele.
  await anonymizeFeedbackForUser(client, userId);

  await client.query(
    `
      DELETE FROM app_users
      WHERE user_id = $1
    `,
    [userId.trim().toLowerCase()]
  );
}

async function createUserSessionResponse(client, user) {
  const sessionToken = createOpaqueToken();
  const sessionId = createId('user-session');
  const expiresAt = new Date(Date.now() + DEFAULT_SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  await client.query(
    `
      INSERT INTO app_sessions (id, user_id, token_hash, expires_at)
      VALUES ($1, $2, $3, $4)
    `,
    [sessionId, user.user_id, hashSessionToken(sessionToken), expiresAt]
  );

  return {
    token: sessionToken,
    tokenType: 'Bearer',
    expiresAt,
    user: sanitizeUserRow(user),
  };
}

async function upsertUserProfileSyncRecord(client, user) {
  const userId = requireUserId(user.user_id);
  const now = new Date().toISOString();
  const existingResult = await client.query(
    `
      SELECT version, record_json
      FROM sync_records
      WHERE entity_name = 'user_profile'
        AND user_id = $1
        AND id = $1
    `,
    [userId]
  );

  const existing = existingResult.rows[0] || null;
  const mutationId = await nextMutationId(client);
  const record = {
    id: userId,
    username: requireUsername(user.username),
    email: requireEmail(user.email),
    verification_status: requireVerificationStatus(user.verification_status || 'unverified'),
    verified_at: toIsoString(user.verified_at),
    verified_by_admin_id: user.verified_by_admin_id || null,
    created_at: existing?.record_json?.created_at || toIsoString(user.created_at) || now,
    updated_at: now,
    synced: true,
    user_id: userId,
  };

  await client.query(
    `
      INSERT INTO sync_records (
        entity_name,
        id,
        user_id,
        record_json,
        deleted_at,
        server_updated_at,
        version,
        last_mutation_id,
        client_mutation_id
      )
      VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, NULL)
      ON CONFLICT (entity_name, id, user_id)
      DO UPDATE SET
        record_json = EXCLUDED.record_json,
        deleted_at = NULL,
        server_updated_at = EXCLUDED.server_updated_at,
        version = EXCLUDED.version,
        last_mutation_id = EXCLUDED.last_mutation_id,
        client_mutation_id = NULL
    `,
    [
      'user_profile',
      userId,
      userId,
      record,
      now,
      Number(existing?.version || 0) + 1,
      mutationId,
    ]
  );
}

async function purgeExpiredSessions(client) {
  await client.query(
    `
      DELETE FROM app_sessions
      WHERE expires_at <= NOW()
    `
  );
}

function sanitizeUserRow(row) {
  return {
    userId: requireUserId(row.user_id),
    email: requireEmail(row.email),
    username: requireUsername(row.username),
    active: Boolean(row.active),
    // Klient podle toho schovává "změnit heslo" u Google účtů.
    hasPassword: Boolean(row.password_hash),
    hasGoogleLogin: Boolean(row.google_sub),
    avatarUrl: row.avatar_url || null,
    verificationStatus: requireVerificationStatus(row.verification_status || 'unverified'),
    verifiedAt: toIsoString(row.verified_at),
    verifiedByAdminId: row.verified_by_admin_id || null,
    createdAt: toIsoString(row.created_at || row.user_created_at),
    updatedAt: toIsoString(row.updated_at || row.user_updated_at),
  };
}

function requireEmail(email) {
  if (typeof email !== 'string' || !email.trim()) {
    throw new UserAuthError('E-mail je povinný.', 400);
  }
  return email.trim().toLowerCase();
}

function requireUserId(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new UserAuthError('User id je povinné.', 400);
  }
  return userId.trim().toLowerCase();
}

function requireUsername(username) {
  if (typeof username !== 'string' || !username.trim()) {
    throw new UserAuthError('Uživatelské jméno je povinné.', 400);
  }
  return username.trim();
}

function requireVerificationStatus(value) {
  if (value !== 'verified' && value !== 'unverified') {
    throw new UserAuthError('Verification status musí být "unverified" nebo "verified".', 400);
  }
  return value;
}

function requirePassword(password) {
  const normalized = requirePasswordValue(password);
  if (normalized.length < 8) {
    throw new UserAuthError('Heslo musí mít alespoň 8 znaků.', 400);
  }
  return normalized;
}

function requirePasswordValue(password) {
  if (typeof password !== 'string' || !password.trim()) {
    throw new UserAuthError('Heslo je povinné.', 400);
  }
  return password.trim();
}

function requireToken(token) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new UserAuthError('Chybí bearer token.', 401);
  }
  return token.trim();
}

function toIsoString(value) {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

/**
 * Najde aplikační účet podle jeho ID.
 *
 * Používá se při udělování admin role: potřebujeme e-mail z `app_users`, a ne
 * ze `sync_records`, kde profil nemusí být - ten vzniká až synchronizací.
 * Uživatel, co si jen založil účet, by se tam nenašel.
 */
async function getAppUserById(userId) {
  const normalized = typeof userId === 'string' ? userId.trim() : '';
  if (!normalized) {
    return null;
  }
  const result = await query(
    `SELECT user_id, email, username, active FROM app_users WHERE LOWER(user_id) = LOWER($1)`,
    [normalized]
  );
  const row = result.rows[0];
  return row
    ? { userId: row.user_id, email: row.email, username: row.username, active: row.active }
    : null;
}

module.exports = {
  getAppUserById,
  applyUsernameChange,
  changeUsername,
  requireNewUsername,
  adminResetUserPassword,
  changeUserPassword,
  UserAuthError,
  deleteUserAuthIdentity,
  getUserSession,
  loginUser,
  loginWithGoogle,
  logoutUser,
  registerUser,
  setUserVerificationStatus,
};
