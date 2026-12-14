const { randomInt } = require('node:crypto');
const { query, withTransaction } = require('./db');
const { createId } = require('./auth-crypto');
const { createNotification } = require('./notifications');
const { createFeedback } = require('./feedback');

/**
 * Přátelé a propojené session.
 *
 * Tohle je jediné místo na serveru, kde jeden uživatel čte data z deníku
 * druhého. Proto platí, že každá funkce, která něco cizího vrací, si
 * oprávnění ověřuje sama v SQL (přátelství + účast ve skupině) a nespoléhá
 * na to, že to zkontroloval volající.
 */

/** Bez 0/O, 1/I/L - kód se opisuje z cizího displeje pod skálou. */
const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const FRIEND_CODE_LENGTH = 8;
/** Předpona v QR kódu, ať se dá poznat, že nejde o náhodný text. */
const FRIEND_QR_PREFIX = 'cragindex:friend:';

const MAX_FRIENDS = 200;
const MAX_GROUP_MEMBERS = 12;
const MAX_REPORT_REASON_LENGTH = 500;

class FriendsError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'FriendsError';
    this.statusCode = statusCode;
  }
}

function generateFriendCode() {
  let code = '';
  for (let index = 0; index < FRIEND_CODE_LENGTH; index += 1) {
    code += FRIEND_CODE_ALPHABET[randomInt(FRIEND_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Kód z ručního zadání nebo z QR. Vrací čistý kód, nebo `null`.
 *
 * Bere i text QR kódu s předponou, mezery a pomlčky (kód se zobrazuje jako
 * `ABCD-EFGH`, ať se dá přečíst nahlas) a malá písmena.
 */
function normalizeFriendCode(value) {
  if (typeof value !== 'string') {
    return null;
  }

  let normalized = value.trim();
  if (normalized.toLowerCase().startsWith(FRIEND_QR_PREFIX)) {
    normalized = normalized.slice(FRIEND_QR_PREFIX.length);
  }
  normalized = normalized.replace(/[\s-]/g, '').toUpperCase();

  if (normalized.length !== FRIEND_CODE_LENGTH) {
    return null;
  }
  for (const character of normalized) {
    if (!FRIEND_CODE_ALPHABET.includes(character)) {
      return null;
    }
  }
  return normalized;
}

/** Přátelství se ukládá jednou, s menším ID vlevo. */
function orderFriendPair(left, right) {
  return left < right ? [left, right] : [right, left];
}

function normalizeUserId(value, label = 'userId') {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new FriendsError(`Chybí ${label}.`, 400);
  }
  return normalized;
}

function normalizeSessionId(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized || normalized.length > 100) {
    throw new FriendsError('Chybí ID session.', 400);
  }
  return normalized;
}

function normalizeGroupId(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized || normalized.length > 100) {
    throw new FriendsError('Chybí ID společné session.', 400);
  }
  return normalized;
}

/** SQLite na klientu ukládá pravdivostní hodnoty jako 0/1, JSON je nese dál. */
function readJsonBoolean(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

// ---------------------------------------------------------------- kód

async function getOrCreateFriendCode(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const existing = await query(
    `SELECT code FROM app_user_friend_codes WHERE user_id = $1`,
    [normalizedUserId]
  );
  if (existing.rowCount > 0) {
    return existing.rows[0].code;
  }
  return assignFriendCode(normalizedUserId);
}

/** Vymění kód. Starý přestane platit, stávající přátelství zůstávají. */
async function regenerateFriendCode(userId) {
  return assignFriendCode(normalizeUserId(userId));
}

async function assignFriendCode(userId) {
  // Kolize je při 31^8 kombinacích prakticky vyloučená, ale unikátní index
  // by ji proměnil v pětistovku, tak se to zkusí znovu.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateFriendCode();
    try {
      await query(
        `
          INSERT INTO app_user_friend_codes (user_id, code, created_at)
          VALUES ($1, $2, NOW())
          ON CONFLICT (user_id) DO UPDATE SET code = EXCLUDED.code, created_at = NOW()
        `,
        [userId, code]
      );
      return code;
    } catch (error) {
      if (error?.code !== '23505') {
        throw error;
      }
    }
  }
  throw new FriendsError('Kód se nepovedlo vytvořit. Zkuste to prosím znovu.', 500);
}

// ------------------------------------------------------------ přátelé

async function listFriends(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT friend.user_id, friend.username, friendship.created_at
      FROM app_user_friendships friendship
      INNER JOIN app_users friend
        ON friend.user_id = CASE
          WHEN friendship.user_a = $1 THEN friendship.user_b
          ELSE friendship.user_a
        END
      WHERE (friendship.user_a = $1 OR friendship.user_b = $1)
        AND friend.active = TRUE
      ORDER BY LOWER(friend.username) ASC, friend.user_id ASC
    `,
    [normalizedUserId]
  );
  return result.rows.map((row) => ({
    userId: row.user_id,
    username: row.username || '',
    since: toIso(row.created_at),
  }));
}

async function listBlockedUsers(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT blocked.user_id, blocked.username, block.created_at
      FROM app_user_blocks block
      INNER JOIN app_users blocked ON blocked.user_id = block.blocked_id
      WHERE block.blocker_id = $1
      ORDER BY LOWER(blocked.username) ASC, blocked.user_id ASC
    `,
    [normalizedUserId]
  );
  return result.rows.map((row) => ({
    userId: row.user_id,
    username: row.username || '',
    since: toIso(row.created_at),
  }));
}

/** Všechno, co potřebuje obrazovka Přátelé, jedním dotazem z aplikace. */
async function getFriendsOverview(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const [code, friends, blocked, invites] = await Promise.all([
    getOrCreateFriendCode(normalizedUserId),
    listFriends(normalizedUserId),
    listBlockedUsers(normalizedUserId),
    listSessionInvites(normalizedUserId),
  ]);
  return { code, qrPayload: `${FRIEND_QR_PREFIX}${code}`, friends, blocked, invites };
}

/**
 * Přidá přítele podle jeho kódu.
 *
 * Potvrzení z druhé strany se nevyžaduje schválně: kód si lidé předávají
 * osobně, takže jeho předání je souhlas. Kdyby kód unikl, majitel ho vymění
 * a nechtěného přítele odebere nebo zablokuje. Samo přátelství navíc nic
 * z deníku neodhalí.
 */
async function addFriendByCode({ userId, code }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedCode = normalizeFriendCode(code);
  // Neplatný tvar, neexistující kód i blokace končí stejnou hláškou, aby se
  // z odpovědi nedalo poznat, které kódy existují a kdo koho blokuje.
  const notFound = () => new FriendsError('Tenhle kód nikomu nepatří. Zkontrolujte ho prosím.', 404);
  if (!normalizedCode) {
    throw notFound();
  }

  const ownerResult = await query(
    `
      SELECT owner.user_id, owner.username
      FROM app_user_friend_codes code
      INNER JOIN app_users owner ON owner.user_id = code.user_id
      WHERE code.code = $1 AND owner.active = TRUE
    `,
    [normalizedCode]
  );
  const owner = ownerResult.rows[0];
  if (!owner) {
    throw notFound();
  }
  if (owner.user_id === normalizedUserId) {
    throw new FriendsError('To je váš vlastní kód.', 400);
  }

  const blockResult = await query(
    `
      SELECT blocker_id
      FROM app_user_blocks
      WHERE (blocker_id = $1 AND blocked_id = $2)
         OR (blocker_id = $2 AND blocked_id = $1)
    `,
    [normalizedUserId, owner.user_id]
  );
  if (blockResult.rows.some((row) => row.blocker_id === normalizedUserId)) {
    throw new FriendsError('Tohoto uživatele máte zablokovaného. Nejdřív ho odblokujte.', 409);
  }
  if (blockResult.rowCount > 0) {
    throw notFound();
  }

  const countResult = await query(
    `
      SELECT user_a, user_b
      FROM app_user_friendships
      WHERE user_a IN ($1, $2) OR user_b IN ($1, $2)
    `,
    [normalizedUserId, owner.user_id]
  );
  const countFor = (id) =>
    countResult.rows.filter((row) => row.user_a === id || row.user_b === id).length;
  if (countFor(normalizedUserId) >= MAX_FRIENDS) {
    throw new FriendsError(`Přátel může být nejvýš ${MAX_FRIENDS}.`, 409);
  }
  if (countFor(owner.user_id) >= MAX_FRIENDS) {
    throw new FriendsError('Tento uživatel už má plný seznam přátel.', 409);
  }

  const [userA, userB] = orderFriendPair(normalizedUserId, owner.user_id);
  const insertResult = await query(
    `
      INSERT INTO app_user_friendships (user_a, user_b, created_at)
      VALUES ($1, $2, NOW())
      ON CONFLICT (user_a, user_b) DO NOTHING
    `,
    [userA, userB]
  );
  const created = insertResult.rowCount > 0;

  if (created) {
    const meResult = await query(`SELECT username FROM app_users WHERE user_id = $1`, [
      normalizedUserId,
    ]);
    const myName = meResult.rows[0]?.username || 'Někdo';
    await notifySafely({
      userId: owner.user_id,
      type: 'friend_added',
      title: 'Nový přítel',
      body: `${myName} si vás přidal(a) mezi přátele vaším kódem.`,
      payload: { friendUserId: normalizedUserId, friendName: myName },
    });
  }

  return {
    created,
    friend: { userId: owner.user_id, username: owner.username || '' },
  };
}

async function removeFriend({ userId, friendUserId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedFriendId = normalizeUserId(friendUserId, 'ID přítele');
  const [userA, userB] = orderFriendPair(normalizedUserId, normalizedFriendId);
  const result = await query(
    `DELETE FROM app_user_friendships WHERE user_a = $1 AND user_b = $2`,
    [userA, userB]
  );
  return { removed: result.rowCount > 0, userId: normalizedFriendId };
}

/** Zablokuje uživatele a zruší přátelství i čekající pozvánky mezi nimi. */
async function blockUser({ userId, blockedUserId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedBlockedId = normalizeUserId(blockedUserId, 'ID uživatele');
  if (normalizedUserId === normalizedBlockedId) {
    throw new FriendsError('Sami sebe zablokovat nejde.', 400);
  }

  const exists = await query(`SELECT 1 FROM app_users WHERE user_id = $1`, [normalizedBlockedId]);
  if (exists.rowCount === 0) {
    throw new FriendsError('Uživatel nebyl nalezen.', 404);
  }

  const [userA, userB] = orderFriendPair(normalizedUserId, normalizedBlockedId);
  await withTransaction(async (client) => {
    await client.query(
      `
        INSERT INTO app_user_blocks (blocker_id, blocked_id, created_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (blocker_id, blocked_id) DO NOTHING
      `,
      [normalizedUserId, normalizedBlockedId]
    );
    await client.query(`DELETE FROM app_user_friendships WHERE user_a = $1 AND user_b = $2`, [
      userA,
      userB,
    ]);
    await client.query(
      `
        DELETE FROM linked_session_members
        WHERE status = 'invited'
          AND ((user_id = $1 AND invited_by = $2) OR (user_id = $2 AND invited_by = $1))
      `,
      [normalizedUserId, normalizedBlockedId]
    );
  });

  return { blocked: true, userId: normalizedBlockedId };
}

async function unblockUser({ userId, blockedUserId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedBlockedId = normalizeUserId(blockedUserId, 'ID uživatele');
  await query(`DELETE FROM app_user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [
    normalizedUserId,
    normalizedBlockedId,
  ]);
  return { blocked: false, userId: normalizedBlockedId };
}

/**
 * Nahlášení uživatele. Padá do stejné fronty jako zpětná vazba, kterou už
 * moderátoři v aplikaci i v administraci čtou - druhá fronta by znamenala
 * druhé místo, kam se nikdo nedívá.
 */
async function reportUser({ userId, reportedUserId, reason, appVersion = '' }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedReportedId = normalizeUserId(reportedUserId, 'ID uživatele');
  if (normalizedUserId === normalizedReportedId) {
    throw new FriendsError('Sami sebe nahlásit nejde.', 400);
  }
  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
  if (normalizedReason.length < 5) {
    throw new FriendsError('Napište prosím pár slov, co se stalo.', 400);
  }
  if (normalizedReason.length > MAX_REPORT_REASON_LENGTH) {
    throw new FriendsError(`Text může mít nejvýš ${MAX_REPORT_REASON_LENGTH} znaků.`, 400);
  }

  const users = await query(
    `SELECT user_id, username FROM app_users WHERE user_id IN ($1, $2)`,
    [normalizedUserId, normalizedReportedId]
  );
  const reporter = users.rows.find((row) => row.user_id === normalizedUserId);
  const reported = users.rows.find((row) => row.user_id === normalizedReportedId);
  if (!reported) {
    throw new FriendsError('Uživatel nebyl nalezen.', 404);
  }

  await createFeedback({
    kind: 'other',
    message: `Nahlášení uživatele „${reported.username}“ (${reported.user_id}): ${normalizedReason}`,
    contactEmail: '',
    userId: normalizedUserId,
    username: reporter?.username || '',
    appVersion,
    appScreen: 'friends-report',
  });

  return { reported: true, userId: normalizedReportedId };
}

// ------------------------------------------------- propojené session

/** Pozvánky, které na uživatele čekají. */
async function listSessionInvites(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT member.group_id, member.created_at, inviter.user_id AS inviter_id,
             inviter.username AS inviter_name
      FROM linked_session_members member
      INNER JOIN app_users inviter ON inviter.user_id = member.invited_by
      WHERE member.user_id = $1
        AND member.status = 'invited'
        AND ${friendshipExistsSql('member.user_id', 'member.invited_by')}
      ORDER BY member.created_at DESC
    `,
    [normalizedUserId]
  );
  return result.rows.map((row) => ({
    groupId: row.group_id,
    invitedAt: toIso(row.created_at),
    invitedBy: { userId: row.inviter_id, username: row.inviter_name || '' },
  }));
}

/**
 * Propojí vlastní session s přáteli.
 *
 * Když session ještě v žádné skupině není, skupina vznikne. Pozvat jde jen
 * vlastní přátele; cizí ID se tiše přeskočí, aby se odpovědí nedalo zkoušet,
 * kdo na serveru existuje.
 */
async function inviteFriendsToSession({ userId, sessionId, friendUserIds }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedSessionId = normalizeSessionId(sessionId);
  const requestedIds = Array.isArray(friendUserIds)
    ? [...new Set(friendUserIds.filter((id) => typeof id === 'string').map((id) => id.trim().toLowerCase()))]
        .filter((id) => id && id !== normalizedUserId)
    : [];
  if (requestedIds.length === 0) {
    throw new FriendsError('Vyberte aspoň jednoho přítele.', 400);
  }

  const friends = await listFriends(normalizedUserId);
  const friendIds = new Set(friends.map((friend) => friend.userId));
  const inviteIds = requestedIds.filter((id) => friendIds.has(id));
  if (inviteIds.length === 0) {
    throw new FriendsError('Pozvat jde jen vlastní přátele.', 403);
  }

  const outcome = await withTransaction(async (client) => {
    const existing = await client.query(
      `
        SELECT group_id
        FROM linked_session_members
        WHERE user_id = $1 AND session_id = $2 AND status = 'joined'
      `,
      [normalizedUserId, normalizedSessionId]
    );

    let groupId = existing.rows[0]?.group_id || null;
    if (!groupId) {
      groupId = createId('lsg');
      await client.query(
        `INSERT INTO linked_session_groups (id, created_by, created_at) VALUES ($1, $2, NOW())`,
        [groupId, normalizedUserId]
      );
      await client.query(
        `
          INSERT INTO linked_session_members
            (group_id, user_id, session_id, status, invited_by, created_at, joined_at)
          VALUES ($1, $2, $3, 'joined', NULL, NOW(), NOW())
        `,
        [groupId, normalizedUserId, normalizedSessionId]
      );
    }

    const countResult = await client.query(
      `SELECT COUNT(*)::INTEGER AS count FROM linked_session_members WHERE group_id = $1`,
      [groupId]
    );
    let memberCount = Number(countResult.rows[0]?.count || 0);

    const invited = [];
    for (const friendId of inviteIds) {
      if (memberCount >= MAX_GROUP_MEMBERS) {
        break;
      }
      const insertResult = await client.query(
        `
          INSERT INTO linked_session_members
            (group_id, user_id, session_id, status, invited_by, created_at)
          VALUES ($1, $2, NULL, 'invited', $3, NOW())
          ON CONFLICT (group_id, user_id) DO NOTHING
        `,
        [groupId, friendId, normalizedUserId]
      );
      if (insertResult.rowCount > 0) {
        invited.push(friendId);
        memberCount += 1;
      }
    }

    return { groupId, invited };
  });

  if (outcome.invited.length > 0) {
    const myName = (await query(`SELECT username FROM app_users WHERE user_id = $1`, [normalizedUserId]))
      .rows[0]?.username || 'Přítel';
    await Promise.all(
      outcome.invited.map((friendId) =>
        notifySafely({
          userId: friendId,
          type: 'session_invite',
          title: 'Pozvánka do společné session',
          body: `${myName} vás zve, abyste propojili dnešní lezení.`,
          payload: { groupId: outcome.groupId, friendUserId: normalizedUserId, friendName: myName },
        })
      )
    );
  }

  return { groupId: outcome.groupId, invitedUserIds: outcome.invited };
}

/** Přijme pozvánku tím, že do skupiny přihlásí vlastní session. */
async function joinLinkedSession({ userId, groupId, sessionId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedGroupId = normalizeGroupId(groupId);
  const normalizedSessionId = normalizeSessionId(sessionId);

  const inviteResult = await query(
    `
      SELECT member.status
      FROM linked_session_members member
      WHERE member.group_id = $1
        AND member.user_id = $2
        AND (
          member.status = 'joined'
          OR ${friendshipExistsSql('member.user_id', 'member.invited_by')}
        )
    `,
    [normalizedGroupId, normalizedUserId]
  );
  if (inviteResult.rowCount === 0) {
    throw new FriendsError('Pozvánka už neplatí.', 404);
  }

  try {
    await query(
      `
        UPDATE linked_session_members
        SET status = 'joined', session_id = $3, joined_at = COALESCE(joined_at, NOW())
        WHERE group_id = $1 AND user_id = $2
      `,
      [normalizedGroupId, normalizedUserId, normalizedSessionId]
    );
  } catch (error) {
    if (error?.code === '23505') {
      throw new FriendsError('Tahle session už je propojená s jinou skupinou.', 409);
    }
    throw error;
  }

  return { groupId: normalizedGroupId, sessionId: normalizedSessionId, status: 'joined' };
}

/** Odmítnutí pozvánky i odchod ze skupiny. Prázdná skupina se smaže. */
async function leaveLinkedSession({ userId, groupId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedGroupId = normalizeGroupId(groupId);

  await withTransaction(async (client) => {
    await client.query(
      `DELETE FROM linked_session_members WHERE group_id = $1 AND user_id = $2`,
      [normalizedGroupId, normalizedUserId]
    );
    await client.query(
      `
        DELETE FROM linked_session_groups grp
        WHERE grp.id = $1
          AND NOT EXISTS (
            SELECT 1 FROM linked_session_members member
            WHERE member.group_id = grp.id AND member.status = 'joined'
          )
      `,
      [normalizedGroupId]
    );
  });

  return { groupId: normalizedGroupId, left: true };
}

/** Skupiny, do kterých má uživatel přihlášenou session. */
async function listLinkedSessions(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT mine.group_id, mine.session_id, mine.joined_at,
             (
               SELECT COUNT(*)::INTEGER
               FROM linked_session_members other
               WHERE other.group_id = mine.group_id
                 AND other.user_id <> mine.user_id
                 AND other.status = 'joined'
                 AND ${friendshipExistsSql('mine.user_id', 'other.user_id')}
             ) AS friend_count
      FROM linked_session_members mine
      WHERE mine.user_id = $1 AND mine.status = 'joined'
      ORDER BY mine.joined_at DESC
      LIMIT 100
    `,
    [normalizedUserId]
  );
  return result.rows.map((row) => ({
    groupId: row.group_id,
    sessionId: row.session_id,
    joinedAt: toIso(row.joined_at),
    friendCount: Number(row.friend_count || 0),
  }));
}

/**
 * Detail společné session: účastníci a jejich výstupy.
 *
 * Výstupy cizího účastníka se vrátí jen tehdy, když
 *   - tazatel má ve skupině přihlášenou vlastní session (`joined`),
 *   - účastník ji má přihlášenou taky,
 *   - a oba jsou pořád přátelé.
 * Účastníci, kteří tazatelovými přáteli nejsou (pozval je někdo jiný), se
 * nevrací vůbec, jen jejich počet. Poznámky k výstupům ani k session se
 * neposílají nikdy - jsou psané pro vlastní potřebu.
 */
async function getLinkedSessionDetail({ userId, groupId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedGroupId = normalizeGroupId(groupId);

  const membersResult = await query(
    `
      SELECT member.user_id, member.session_id, member.status, member.joined_at,
             account.username,
             (
               member.user_id = $2
               OR ${friendshipExistsSql('member.user_id', '$2')}
             ) AS visible
      FROM linked_session_members member
      INNER JOIN app_users account ON account.user_id = member.user_id
      WHERE member.group_id = $1
      ORDER BY member.joined_at ASC NULLS LAST, member.created_at ASC
    `,
    [normalizedGroupId, normalizedUserId]
  );

  const me = membersResult.rows.find((row) => row.user_id === normalizedUserId);
  if (!me || me.status !== 'joined') {
    // Stejná odpověď pro cizí i neexistující skupinu.
    throw new FriendsError('Společná session nebyla nalezena.', 404);
  }

  const visibleRows = membersResult.rows.filter((row) => row.visible);
  const hiddenMemberCount = membersResult.rows.filter(
    (row) => !row.visible && row.status === 'joined'
  ).length;

  const members = [];
  for (const row of visibleRows) {
    const joined = row.status === 'joined' && Boolean(row.session_id);
    const shared = joined
      ? await readSharedSession({ ownerId: row.user_id, sessionId: row.session_id })
      : { session: null, ascents: [] };
    members.push({
      userId: row.user_id,
      username: row.username || '',
      isMe: row.user_id === normalizedUserId,
      status: row.status,
      joinedAt: toIso(row.joined_at),
      session: shared.session,
      ascents: shared.ascents,
    });
  }

  return { groupId: normalizedGroupId, members, hiddenMemberCount };
}

/**
 * Session a její výstupy ze `sync_records` vlastníka.
 *
 * Záměrně úzký výběr polí. Když session na server ještě nedorazila
 * (vlastník je bez signálu), vrátí se `session: null` a prázdný seznam.
 */
async function readSharedSession({ ownerId, sessionId }) {
  const sessionResult = await query(
    `
      SELECT session.record_json AS session_json, area.record_json AS area_json
      FROM sync_records session
      LEFT JOIN sync_records area
        ON area.user_id = session.user_id
       AND area.entity_name = 'areas'
       AND area.id = session.record_json->>'area_id'
       AND area.deleted_at IS NULL
      WHERE session.user_id = $1
        AND session.entity_name = 'sessions'
        AND session.id = $2
        AND session.deleted_at IS NULL
    `,
    [ownerId, sessionId]
  );
  const sessionJson = sessionResult.rows[0]?.session_json || null;
  if (!sessionJson) {
    return { session: null, ascents: [] };
  }

  const ascentsResult = await query(
    `
      SELECT ascent.id, ascent.record_json AS ascent_json, route.record_json AS route_json
      FROM sync_records ascent
      LEFT JOIN sync_records route
        ON route.user_id = ascent.user_id
       AND route.entity_name = 'routes'
       AND route.id = ascent.record_json->>'route_id'
       AND route.deleted_at IS NULL
      WHERE ascent.user_id = $1
        AND ascent.entity_name = 'ascents'
        AND ascent.deleted_at IS NULL
        AND ascent.record_json->>'session_id' = $2
      ORDER BY ascent.record_json->>'created_at' ASC, ascent.id ASC
      LIMIT 300
    `,
    [ownerId, sessionId]
  );

  return {
    session: mapSharedSession(sessionJson, sessionResult.rows[0]?.area_json || null),
    ascents: ascentsResult.rows.map((row) => mapSharedAscent(row.id, row.ascent_json, row.route_json)),
  };
}

function mapSharedSession(sessionJson, areaJson) {
  return {
    name: readString(sessionJson.name),
    date: readString(sessionJson.date),
    areaName: readString(areaJson?.name),
    startedAt: readString(sessionJson.started_at) || null,
    endedAt: readString(sessionJson.ended_at) || null,
    active: readJsonBoolean(sessionJson.active),
  };
}

function mapSharedAscent(id, ascentJson, routeJson) {
  return {
    id,
    routeName: readString(routeJson?.name),
    grade: readString(routeJson?.grade),
    gradeSystem: readString(routeJson?.grade_system),
    routeType: readString(routeJson?.type),
    style: readString(ascentJson?.style),
    success: readJsonBoolean(ascentJson?.success),
    date: readString(ascentJson?.date),
    createdAt: readString(ascentJson?.created_at) || null,
  };
}

// ------------------------------------------------------------- pomocné

/**
 * Podmínka „tihle dva jsou přátelé“. Oba výrazy jsou názvy sloupců nebo
 * zástupné parametry z kódu, nikdy vstup od uživatele.
 */
function friendshipExistsSql(leftExpression, rightExpression) {
  return `EXISTS (
    SELECT 1 FROM app_user_friendships friendship
    WHERE friendship.user_a = LEAST(${leftExpression}, ${rightExpression})
      AND friendship.user_b = GREATEST(${leftExpression}, ${rightExpression})
  )`;
}

/** Notifikace je doplněk. Její selhání nesmí shodit akci, která už proběhla. */
async function notifySafely(notification) {
  try {
    await createNotification(notification);
  } catch (error) {
    console.error('[friends] failed to create notification:', error?.message || error);
  }
}

function readString(value) {
  return typeof value === 'string' ? value : '';
}

function toIso(value) {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

module.exports = {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  FRIEND_QR_PREFIX,
  FriendsError,
  addFriendByCode,
  blockUser,
  generateFriendCode,
  getFriendsOverview,
  getLinkedSessionDetail,
  inviteFriendsToSession,
  joinLinkedSession,
  leaveLinkedSession,
  listLinkedSessions,
  mapSharedAscent,
  mapSharedSession,
  normalizeFriendCode,
  orderFriendPair,
  readJsonBoolean,
  regenerateFriendCode,
  removeFriend,
  reportUser,
  unblockUser,
};
