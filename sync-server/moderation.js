const { query } = require('./db');

/**
 * Moderace nad aplikačním účtem.
 *
 * Projekt má dva oddělené světy identit: `admin_users` + `admin_sessions`
 * (nesou roli, používá je webový admin) a `app_users` + `app_sessions` (nesou
 * data uživatele, používá je mobilní aplikace). Nepojí je cizí klíč, jen
 * shoda e-mailu.
 *
 * Mobil drží aplikační token, takže na `/admin/api/*` by vždycky dostal 401.
 * Tenhle modul proto překládá aplikační účet na jeho admin protějšek a slouží
 * jako základ pro úzký namespace `/moderation/*`.
 *
 * Proč zvlášť, a ne prostě pustit aplikační token na `/admin/api/*`:
 * aplikační session platí až 365 dní a žije v telefonu, který se ztrácí.
 * Kdyby měla stejnou váhu jako admin přihlášení, ztracený telefon by
 * znamenal přístup ke smazání účtů a resetu hesel. `/moderation/*` proto
 * vystavuje jen agendy, které dávají smysl na mobilu, a citlivá správa
 * (účty, admin uživatelé, hesla, provozní sweepy) zůstává jen na webu.
 */

class ModerationAuthError extends Error {
  constructor(message, statusCode = 403) {
    super(message);
    this.name = 'ModerationAuthError';
    this.statusCode = statusCode;
  }
}

/** Role, které smí moderovat. `editor` sem schválně nepatří. */
const MODERATION_ROLES = ['admin', 'moderator'];

/**
 * Admin protějšek aplikačního účtu, nebo `null` když žádný není.
 *
 * Párování je podle e-mailu bez ohledu na velikost písmen - stejně jako
 * u adresování moderátorských notifikací, aby se obě cesty chovaly shodně.
 */
async function getModeratorForAppUser(appUserId) {
  const normalizedId = typeof appUserId === 'string' ? appUserId.trim() : '';
  if (!normalizedId) {
    return null;
  }

  const result = await query(
    `
      SELECT au.id, au.role, au.name, au.email
      FROM app_users u
      INNER JOIN admin_users au ON LOWER(au.email) = LOWER(u.email)
      WHERE u.user_id = $1
        AND au.active = TRUE
        AND au.role = ANY($2::text[])
      LIMIT 1
    `,
    [normalizedId, MODERATION_ROLES]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    adminId: row.id,
    role: row.role,
    name: row.name,
    email: row.email,
    appUserId: normalizedId,
  };
}

/**
 * Moderátor, nebo 403.
 *
 * Záměrně nerozlišuje „nejsi moderátor" od „tvůj admin účet je neaktivní" -
 * obojí je pro volajícího totéž a podrobnější hláška by jen prozrazovala,
 * které e-maily v administraci existují.
 */
async function requireModerator(appUserId) {
  const moderator = await getModeratorForAppUser(appUserId);
  if (!moderator) {
    throw new ModerationAuthError('Tahle akce je jen pro moderátory.', 403);
  }
  return moderator;
}

/** Jen role `admin`. Používá se tam, kde moderátor nestačí. */
function assertModeratorRole(moderator, allowedRoles) {
  if (!allowedRoles.includes(moderator.role)) {
    throw new ModerationAuthError('Pro tuhle akci chybí oprávnění.', 403);
  }
}

/**
 * Počty do odznaků na mobilu.
 *
 * Jeden dotaz místo čtyř samostatných volání - mobil si ho tahá při každém
 * otevření moderace a pod skalami se každý ušetřený požadavek počítá.
 */
async function getModerationSummary() {
  const result = await query(
    `
      SELECT
        (SELECT COUNT(*) FROM pending_catalog_submissions WHERE submission_status = 'pending') AS pending_submissions,
        (SELECT COUNT(*) FROM catalog_route_reports WHERE status = 'open') AS open_reports,
        (SELECT COUNT(*) FROM catalog_route_reports WHERE status = 'open' AND reason_code IN ('unsafe', 'closed')) AS urgent_reports,
        (SELECT COUNT(*) FROM app_feedback WHERE status = 'new') AS new_feedback
    `
  );

  const row = result.rows[0] || {};
  return {
    pendingSubmissions: Number(row.pending_submissions || 0),
    openReports: Number(row.open_reports || 0),
    // Nebezpečná a zavřená cesta jsou jediné reporty, kde prodleva může
    // někomu ublížit. Proto mají vlastní číslo, ne jen pozici ve frontě.
    urgentReports: Number(row.urgent_reports || 0),
    newFeedback: Number(row.new_feedback || 0),
  };
}

module.exports = {
  MODERATION_ROLES,
  ModerationAuthError,
  assertModeratorRole,
  getModerationSummary,
  getModeratorForAppUser,
  requireModerator,
};
