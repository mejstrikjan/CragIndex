const { query, withTransaction } = require('./db');

/** Kolik oblastí smí jeden uživatel za den zveřejnit. Brzda proti zaplavení katalogu. */
const MAX_PUBLISHED_AREAS_PER_USER_PER_DAY = 30;
const MAX_AREA_NAME_LENGTH = 120;
const MAX_AREA_ID_LENGTH = 200;
const AREA_TYPES = ['boulder', 'sport', 'trad', 'indoor'];

async function listCatalogAreas() {
  // LEFT JOIN: oblast se zveřejňuje hned při založení, takže v katalogu může
  // být i bez jediné cesty.
  const result = await query(
    `
      SELECT
        area.id,
        area.name,
        area.type,
        area.preview_uri,
        COUNT(route.id)::INTEGER AS route_count
      FROM catalog_areas area
      LEFT JOIN catalog_routes route ON route.area_id = area.id
      GROUP BY area.id, area.name, area.type, area.preview_uri
      ORDER BY
        LOWER(area.name) ASC,
        area.id ASC
    `
  );

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name || '',
    type: row.type || '',
    previewUri: row.preview_uri || null,
    routeCount: Number(row.route_count || 0),
  }));
}

/**
 * Zveřejní oblast samotnou, bez cesty.
 *
 * Volá se po založení oblasti v aplikaci. Tři výsledky:
 * - `created`: oblast v katalogu nebyla a teď je
 * - `updated`: oblast pod tímhle ID už v katalogu je. Jméno a typ se přepíšou
 *   jen tomu, kdo ji založil, a jen dokud je prázdná; jinak se pouze doplní
 *   chybějící ikona a souřadnice. Cizí zařízení tak nepřejmenuje oblast,
 *   ve které už jsou cesty jiných lidí.
 * - `duplicate`: v katalogu je oblast stejného jména pod jiným ID. Druhá se
 *   nezakládá, katalog by pak nabízel dvě nerozlišitelné položky.
 */
async function publishCatalogArea({ userId, area }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalized = normalizePublishedArea(area);

  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `
        SELECT
          area.id,
          area.created_by_user_id,
          EXISTS (SELECT 1 FROM catalog_routes route WHERE route.area_id = area.id) AS has_routes
        FROM catalog_areas area
        WHERE area.id = $1
        FOR UPDATE OF area
      `,
      [normalized.id]
    );
    const existing = existingResult.rows[0] || null;

    if (existing) {
      const mayRename = existing.created_by_user_id === normalizedUserId && !existing.has_routes;
      await client.query(
        `
          UPDATE catalog_areas
          SET
            name = CASE WHEN $2 THEN $3 ELSE name END,
            type = CASE WHEN $2 THEN $4 ELSE type END,
            preview_uri = COALESCE(NULLIF(preview_uri, ''), $5),
            latitude = COALESCE(latitude, $6),
            longitude = COALESCE(longitude, $7),
            updated_at = NOW()
          WHERE id = $1
        `,
        [
          normalized.id,
          mayRename,
          normalized.name,
          normalized.type,
          normalized.preview_uri,
          normalized.latitude,
          normalized.longitude,
        ]
      );
      return { mode: 'updated', areaId: normalized.id };
    }

    const sameNameResult = await client.query(
      `
        SELECT id
        FROM catalog_areas
        WHERE LOWER(BTRIM(name)) = LOWER($1)
        ORDER BY created_at ASC
        LIMIT 1
      `,
      [normalized.name]
    );
    if (sameNameResult.rows[0]) {
      return { mode: 'duplicate', areaId: normalized.id, existingAreaId: sameNameResult.rows[0].id };
    }

    const dailyResult = await client.query(
      `
        SELECT COUNT(*)::INTEGER AS count
        FROM catalog_areas
        WHERE created_by_user_id = $1
          AND created_at >= NOW() - INTERVAL '24 hours'
      `,
      [normalizedUserId]
    );
    if (Number(dailyResult.rows[0]?.count || 0) >= MAX_PUBLISHED_AREAS_PER_USER_PER_DAY) {
      throw new CatalogWatchlistError(
        `Denní limit ${MAX_PUBLISHED_AREAS_PER_USER_PER_DAY} zveřejněných oblastí je vyčerpaný. Zkuste to zítra.`,
        429
      );
    }

    await client.query(
      `
        INSERT INTO catalog_areas (
          id, name, type, favorite, preview_uri, latitude, longitude,
          created_at, updated_at, synced, created_by_user_id
        )
        VALUES ($1, $2, $3, FALSE, $4, $5, $6, NOW(), NOW(), TRUE, $7)
      `,
      [
        normalized.id,
        normalized.name,
        normalized.type,
        normalized.preview_uri,
        normalized.latitude,
        normalized.longitude,
        normalizedUserId,
      ]
    );
    return { mode: 'created', areaId: normalized.id };
  });
}

/**
 * Stáhne z katalogu prázdnou oblast, kterou uživatel sám založil a teď ji
 * u sebe smazal. Oblast s cestami nebo cizí oblast nechá být. Běží uvnitř
 * transakce synchronizace, proto dostává klienta zvenku.
 */
async function removeOwnEmptyCatalogArea(client, { userId, areaId }) {
  const normalizedUserId = typeof userId === 'string' ? userId.trim().toLowerCase() : '';
  const normalizedAreaId = typeof areaId === 'string' ? areaId.trim() : '';
  if (!normalizedUserId || !normalizedAreaId) {
    return false;
  }
  const result = await client.query(
    `
      DELETE FROM catalog_areas
      WHERE id = $1
        AND created_by_user_id = $2
        AND NOT EXISTS (SELECT 1 FROM catalog_routes WHERE area_id = $1)
        AND NOT EXISTS (SELECT 1 FROM catalog_crags WHERE area_id = $1)
        AND NOT EXISTS (SELECT 1 FROM catalog_sectors WHERE area_id = $1)
    `,
    [normalizedAreaId, normalizedUserId]
  );
  return result.rowCount > 0;
}

/** Ověří a očistí oblast poslanou ke zveřejnění. Čistá funkce kvůli testům. */
function normalizePublishedArea(area) {
  if (!area || typeof area !== 'object' || Array.isArray(area)) {
    throw new CatalogWatchlistError('Chybí data oblasti.', 400);
  }

  const id = typeof area.id === 'string' ? area.id.trim() : '';
  if (!id) {
    throw new CatalogWatchlistError('Chybí ID oblasti.', 400);
  }
  if (id.length > MAX_AREA_ID_LENGTH) {
    throw new CatalogWatchlistError('ID oblasti je příliš dlouhé.', 400);
  }

  const name = typeof area.name === 'string' ? area.name.trim().replace(/\s+/g, ' ') : '';
  if (!name) {
    throw new CatalogWatchlistError('Chybí název oblasti.', 400);
  }
  if (name.length > MAX_AREA_NAME_LENGTH) {
    throw new CatalogWatchlistError(`Název oblasti může mít nejvýš ${MAX_AREA_NAME_LENGTH} znaků.`, 400);
  }

  const type = typeof area.type === 'string' ? area.type.trim() : '';
  if (!AREA_TYPES.includes(type)) {
    throw new CatalogWatchlistError('Neznámý typ oblasti.', 400);
  }

  // Jen veřejná adresa. Cesta k souboru v telefonu ostatním k ničemu není.
  const previewRaw = typeof area.preview_uri === 'string' ? area.preview_uri.trim() : '';
  const preview_uri = /^https?:\/\//i.test(previewRaw) && previewRaw.length <= 2000 ? previewRaw : null;

  const latitude = normalizeCoordinate(area.latitude, 90);
  const longitude = normalizeCoordinate(area.longitude, 180);
  const hasBoth = latitude !== null && longitude !== null;

  return {
    id,
    name,
    type,
    preview_uri,
    latitude: hasBoth ? latitude : null,
    longitude: hasBoth ? longitude : null,
  };
}

function normalizeCoordinate(value, limit) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

async function listUserWatchedAreaIds(userId) {
  const normalizedUserId = normalizeUserId(userId);
  const result = await query(
    `
      SELECT area_id
      FROM app_user_watched_areas
      WHERE user_id = $1
      ORDER BY created_at ASC, area_id ASC
    `,
    [normalizedUserId]
  );
  return result.rows.map((row) => row.area_id);
}

async function watchCatalogArea({ userId, areaId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedAreaId = normalizeAreaId(areaId);
  await ensureCatalogAreaExists(normalizedAreaId);
  await query(
    `
      INSERT INTO app_user_watched_areas (user_id, area_id, created_at)
      VALUES ($1, $2, NOW())
      ON CONFLICT (user_id, area_id) DO NOTHING
    `,
    [normalizedUserId, normalizedAreaId]
  );
  return {
    userId: normalizedUserId,
    areaId: normalizedAreaId,
    watched: true,
  };
}

async function unwatchCatalogArea({ userId, areaId }) {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedAreaId = normalizeAreaId(areaId);
  await query(
    `
      DELETE FROM app_user_watched_areas
      WHERE user_id = $1 AND area_id = $2
    `,
    [normalizedUserId, normalizedAreaId]
  );
  return {
    userId: normalizedUserId,
    areaId: normalizedAreaId,
    watched: false,
  };
}

async function ensureCatalogAreaExists(areaId) {
  const result = await query(
    `
      SELECT id
      FROM catalog_areas
      WHERE id = $1
      LIMIT 1
    `,
    [areaId]
  );
  if (result.rowCount === 0) {
    throw new CatalogWatchlistError(`Oblast "${areaId}" nebyla nalezena.`, 404);
  }
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized) {
    throw new CatalogWatchlistError('Chybí userId.', 400);
  }
  return normalized;
}

function normalizeAreaId(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    throw new CatalogWatchlistError('Chybí areaId.', 400);
  }
  return normalized;
}

class CatalogWatchlistError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogWatchlistError';
    this.statusCode = statusCode;
  }
}

module.exports = {
  CatalogWatchlistError,
  MAX_PUBLISHED_AREAS_PER_USER_PER_DAY,
  listCatalogAreas,
  normalizePublishedArea,
  publishCatalogArea,
  removeOwnEmptyCatalogArea,
  listUserWatchedAreaIds,
  watchCatalogArea,
  unwatchCatalogArea,
};
