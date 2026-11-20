const { query, withTransaction } = require('./db');

/** Signály, které jde u veřejné cesty potvrdit nebo rozporovat. */
const VALIDATION_SIGNALS = ['existence', 'grade', 'location'];
const VALIDATION_VERDICTS = ['confirm', 'dispute'];
const NOTE_MAX_LENGTH = 400;

class CatalogRouteValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogRouteValidationError';
    this.statusCode = statusCode;
  }
}

function normalizeId(value, label) {
  const normalized = typeof value === 'string' && value.trim() ? value.trim() : null;
  if (!normalized) {
    throw new CatalogRouteValidationError(`${label} musí být neprázdný text.`, 400);
  }
  return normalized;
}

function normalizeUserId(value) {
  return normalizeId(value, 'userId').toLowerCase();
}

function normalizeSignal(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!VALIDATION_SIGNALS.includes(normalized)) {
    throw new CatalogRouteValidationError(
      `Neznámý signál "${value}". Povolené jsou: ${VALIDATION_SIGNALS.join(', ')}.`,
      400
    );
  }
  return normalized;
}

function normalizeVerdict(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!VALIDATION_VERDICTS.includes(normalized)) {
    throw new CatalogRouteValidationError(
      `Neznámý verdikt "${value}". Povolené jsou: ${VALIDATION_VERDICTS.join(', ')}.`,
      400
    );
  }
  return normalized;
}

function normalizeNote(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new CatalogRouteValidationError('Poznámka musí být text.', 400);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > NOTE_MAX_LENGTH) {
    throw new CatalogRouteValidationError(
      `Poznámka může mít nejvýš ${NOTE_MAX_LENGTH} znaků.`,
      400
    );
  }
  return trimmed;
}

async function assertCatalogRouteExists(executor, catalogRouteId) {
  const result = await executor.query(
    `SELECT id FROM catalog_routes WHERE id = $1 LIMIT 1`,
    [catalogRouteId]
  );
  if (result.rowCount === 0) {
    throw new CatalogRouteValidationError(
      `Katalogová cesta "${catalogRouteId}" nebyla nalezena.`,
      404
    );
  }
}

/**
 * Uloží (nebo přepíše) komunitní signál jednoho uživatele u jedné cesty.
 */
async function setCatalogRouteValidation(client, { catalogRouteId, userId, signal, verdict, note }) {
  const normalizedRouteId = normalizeId(catalogRouteId, 'catalogRouteId');
  const normalizedUserId = normalizeUserId(userId);
  const normalizedSignal = normalizeSignal(signal);
  const normalizedVerdict = normalizeVerdict(verdict);
  const normalizedNote = normalizeNote(note);

  await assertCatalogRouteExists(client, normalizedRouteId);

  await client.query(
    `
      INSERT INTO catalog_route_validations (
        catalog_route_id,
        user_id,
        signal,
        verdict,
        note,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
      ON CONFLICT (catalog_route_id, user_id, signal)
      DO UPDATE SET
        verdict = EXCLUDED.verdict,
        note = EXCLUDED.note,
        updated_at = NOW()
    `,
    [normalizedRouteId, normalizedUserId, normalizedSignal, normalizedVerdict, normalizedNote]
  );
}

/** Odebere vlastní hlas uživatele u jednoho signálu. */
async function clearCatalogRouteValidation(client, { catalogRouteId, userId, signal }) {
  const normalizedRouteId = normalizeId(catalogRouteId, 'catalogRouteId');
  const normalizedUserId = normalizeUserId(userId);
  const normalizedSignal = normalizeSignal(signal);

  await assertCatalogRouteExists(client, normalizedRouteId);

  await client.query(
    `
      DELETE FROM catalog_route_validations
      WHERE catalog_route_id = $1 AND user_id = $2 AND signal = $3
    `,
    [normalizedRouteId, normalizedUserId, normalizedSignal]
  );
}

/**
 * Souhrn komunitních signálů jedné cesty. `userId` je volitelný - když je,
 * přibalí se i vlastní hlasy, aby mobil nemusel dělat druhý request.
 */
async function getCatalogRouteValidationSummary(catalogRouteId, { userId = null, client = null } = {}) {
  const normalizedRouteId = normalizeId(catalogRouteId, 'catalogRouteId');
  const normalizedUserId =
    typeof userId === 'string' && userId.trim() ? userId.trim().toLowerCase() : null;
  const executor = client || { query };

  const result = await executor.query(
    `
      SELECT signal, verdict, COUNT(*)::INTEGER AS votes
      FROM catalog_route_validations
      WHERE catalog_route_id = $1
      GROUP BY signal, verdict
    `,
    [normalizedRouteId]
  );

  const mine = {};
  if (normalizedUserId) {
    const mineResult = await executor.query(
      `
        SELECT signal, verdict, note
        FROM catalog_route_validations
        WHERE catalog_route_id = $1 AND user_id = $2
      `,
      [normalizedRouteId, normalizedUserId]
    );
    mineResult.rows.forEach((row) => {
      mine[row.signal] = { verdict: row.verdict, note: row.note || null };
    });
  }

  return buildValidationSummary(result.rows, mine);
}

/** Z řádků `(signal, verdict, votes)` postaví souhrn pro API i pro admin. */
function buildValidationSummary(rows, mine = {}) {
  const counts = {};
  VALIDATION_SIGNALS.forEach((signal) => {
    counts[signal] = {
      confirm_count: 0,
      dispute_count: 0,
      my_verdict: mine[signal]?.verdict || null,
      my_note: mine[signal]?.note || null,
    };
  });

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const signal = typeof row.signal === 'string' ? row.signal : '';
    if (!counts[signal]) {
      return;
    }
    const votes = Number(row.votes) || 0;
    if (row.verdict === 'confirm') {
      counts[signal].confirm_count += votes;
    } else if (row.verdict === 'dispute') {
      counts[signal].dispute_count += votes;
    }
  });

  const confirmTotal = VALIDATION_SIGNALS.reduce(
    (total, signal) => total + counts[signal].confirm_count,
    0
  );
  const disputeTotal = VALIDATION_SIGNALS.reduce(
    (total, signal) => total + counts[signal].dispute_count,
    0
  );

  return {
    signals: counts,
    confirm_total: confirmTotal,
    dispute_total: disputeTotal,
    /** Hlasy jsou v rozporu - stojí za pohled moderátora. */
    disputed: disputeTotal > 0 && disputeTotal >= confirmTotal,
  };
}

/** Poznámky k rozporovaným signálům. Slouží moderátorovi v adminu. */
async function listCatalogRouteValidationNotes(catalogRouteId, { limit = 20, client = null } = {}) {
  const normalizedRouteId = normalizeId(catalogRouteId, 'catalogRouteId');
  const normalizedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const executor = client || { query };

  const result = await executor.query(
    `
      SELECT
        v.signal,
        v.verdict,
        v.note,
        v.updated_at,
        v.user_id,
        u.username
      FROM catalog_route_validations v
      LEFT JOIN app_users u ON u.user_id = v.user_id
      WHERE v.catalog_route_id = $1 AND v.note IS NOT NULL
      ORDER BY v.updated_at DESC
      LIMIT $2
    `,
    [normalizedRouteId, normalizedLimit]
  );

  return result.rows.map((row) => ({
    signal: row.signal,
    verdict: row.verdict,
    note: row.note,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    userId: row.user_id,
    username: row.username || null,
  }));
}

/** Transakční varianta pro volání z HTTP vrstvy. */
async function submitCatalogRouteValidation(input) {
  return withTransaction(async (client) => {
    await setCatalogRouteValidation(client, input);
    return getCatalogRouteValidationSummary(input.catalogRouteId, {
      userId: input.userId,
      client,
    });
  });
}

async function withdrawCatalogRouteValidation(input) {
  return withTransaction(async (client) => {
    await clearCatalogRouteValidation(client, input);
    return getCatalogRouteValidationSummary(input.catalogRouteId, {
      userId: input.userId,
      client,
    });
  });
}

module.exports = {
  CatalogRouteValidationError,
  VALIDATION_SIGNALS,
  VALIDATION_VERDICTS,
  buildValidationSummary,
  clearCatalogRouteValidation,
  getCatalogRouteValidationSummary,
  listCatalogRouteValidationNotes,
  setCatalogRouteValidation,
  submitCatalogRouteValidation,
  withdrawCatalogRouteValidation,
};
