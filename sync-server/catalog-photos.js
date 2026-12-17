const crypto = require('node:crypto');
const { query, withTransaction } = require('./db');
const { createId } = require('./auth-crypto');

/**
 * Komunitní fotky k oblastem a cestám.
 *
 * Fotky zmenšuje a komprimuje klient (viz src/services/imageCompression.ts),
 * server je bere jako hotové JPEGy a jen hlídá, že se drží v limitech. Limity
 * jsou tu proto, že bajty leží přímo v Postgresu — bez nich by jedna oblast
 * uměla sežrat stovky MB.
 */

/** Detailní varianta: ~1440 px dlouhá hrana, q≈0.7. */
const MAX_IMAGE_BYTES = 420 * 1024;
/** Náhled do seznamů: ~400 px dlouhá hrana, q≈0.6. */
const MAX_THUMB_BYTES = 90 * 1024;
/** Pojistka proti nezmenšeným fotkám — klient cílí na 1440 px. */
const MAX_DIMENSION = 2200;
const MIN_DIMENSION = 160;
const MAX_CAPTION_LENGTH = 280;

/** Kolik fotek celkem unese jedna oblast / cesta / návrh. */
// U návrhu je limit stejný jako u cesty, protože se na ni při schválení
// přepojí - jinak by schválením vznikla cesta nad svým vlastním limitem.
const MAX_PHOTOS_PER_TARGET = { area: 12, route: 8, submission: 8 };
/** Kolik jich smí k jednomu cíli přidat jeden uživatel. */
const MAX_PHOTOS_PER_USER_PER_TARGET = 4;
/** Denní strop na uživatele, ať se nedá server zasypat. */
const MAX_UPLOADS_PER_USER_PER_DAY = 40;
/** Ikony oblastí mají vlastní strop, ať první hromadné nahrání nesní limit fotek. */
const MAX_AREA_ICONS_PER_USER_PER_DAY = 100;

const TARGET_COLUMNS = {
  area: { column: 'catalog_area_id', table: 'catalog_areas', label: 'Oblast' },
  route: { column: 'catalog_route_id', table: 'catalog_routes', label: 'Cesta' },
  // Návrh čekající na schválení. Fotka se k němu nahraje hned při zveřejnění
  // a při schválení se přepojí na vzniklou katalogovou cestu - jinak by se
  // ztratila, protože v payloadu návrhu je lokální adresa fotky vynulovaná.
  submission: {
    column: 'submission_id',
    table: 'pending_catalog_submissions',
    label: 'Návrh',
  },
};

class CatalogPhotoError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogPhotoError';
    this.statusCode = statusCode;
  }
}

function resolveTarget(targetKind) {
  const target = TARGET_COLUMNS[targetKind];
  if (!target) {
    throw new CatalogPhotoError('Fotku lze přidat jen k oblasti nebo k cestě.', 400);
  }
  return target;
}

function normalizeId(value, message) {
  const normalized = typeof value === 'string' && value.trim() ? value.trim() : null;
  if (!normalized) {
    throw new CatalogPhotoError(message, 400);
  }
  return normalized;
}

function normalizeUserId(value) {
  const normalized = typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null;
  if (!normalized) {
    throw new CatalogPhotoError('Nahrání fotky vyžaduje přihlášeného uživatele.', 401);
  }
  return normalized;
}

function normalizeCaption(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (normalized.length > MAX_CAPTION_LENGTH) {
    throw new CatalogPhotoError(`Popisek může mít nejvýš ${MAX_CAPTION_LENGTH} znaků.`, 400);
  }
  return normalized;
}

function decodeJpeg(base64Value, { label, maxBytes }) {
  const raw = typeof base64Value === 'string' ? base64Value.trim() : '';
  if (!raw) {
    throw new CatalogPhotoError(`${label} chybí.`, 400);
  }

  // Klient může poslat i plné data URI, obojí je v pohodě.
  const payload = raw.startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw;
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(payload)) {
    throw new CatalogPhotoError(`${label} není platný base64.`, 400);
  }

  const buffer = Buffer.from(payload, 'base64');
  if (buffer.byteLength === 0) {
    throw new CatalogPhotoError(`${label} je prázdný.`, 400);
  }
  if (buffer.byteLength > maxBytes) {
    throw new CatalogPhotoError(
      `${label} má ${formatBytes(buffer.byteLength)}, limit je ${formatBytes(maxBytes)}. Zmenšete fotku.`,
      413
    );
  }
  // JPEG SOI marker. Jiné formáty neberem, ať je v DB jen jeden formát.
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new CatalogPhotoError(`${label} musí být JPEG.`, 400);
  }

  return buffer;
}

function normalizeDimension(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    throw new CatalogPhotoError(`${label} musí být celé číslo.`, 400);
  }
  if (parsed < MIN_DIMENSION || parsed > MAX_DIMENSION) {
    throw new CatalogPhotoError(
      `${label} musí být mezi ${MIN_DIMENSION} a ${MAX_DIMENSION} px.`,
      400
    );
  }
  return parsed;
}

async function assertTargetExists(target, targetId) {
  const result = await query(
    `SELECT id FROM ${target.table} WHERE id = $1 LIMIT 1`,
    [targetId]
  );
  if (result.rowCount === 0) {
    throw new CatalogPhotoError(`${target.label} "${targetId}" nebyla nalezena.`, 404);
  }
}

async function assertQuotas({ target, targetId, userId, targetKind }) {
  const result = await query(
    `
      SELECT
        COUNT(*)::INTEGER AS total,
        COUNT(*) FILTER (WHERE user_id = $2)::INTEGER AS mine
      FROM catalog_photos
      WHERE ${target.column} = $1
        AND deleted_at IS NULL
    `,
    [targetId, userId]
  );

  const total = Number(result.rows[0]?.total || 0);
  const mine = Number(result.rows[0]?.mine || 0);
  const maxTotal = MAX_PHOTOS_PER_TARGET[targetKind];

  if (total >= maxTotal) {
    throw new CatalogPhotoError(
      `${target.label} už má maximum ${maxTotal} fotek. Nejdřív nějakou smažte.`,
      409
    );
  }
  if (mine >= MAX_PHOTOS_PER_USER_PER_TARGET) {
    throw new CatalogPhotoError(
      `Sem už jste přidali ${MAX_PHOTOS_PER_USER_PER_TARGET} fotky, což je váš limit na jedno místo.`,
      409
    );
  }

  const dailyResult = await query(
    `
      SELECT COUNT(*)::INTEGER AS count
      FROM catalog_photos
      WHERE user_id = $1
        AND created_at >= NOW() - INTERVAL '24 hours'
    `,
    [userId]
  );
  if (Number(dailyResult.rows[0]?.count || 0) >= MAX_UPLOADS_PER_USER_PER_DAY) {
    throw new CatalogPhotoError(
      `Denní limit ${MAX_UPLOADS_PER_USER_PER_DAY} nahraných fotek je vyčerpaný. Zkuste to zítra.`,
      429
    );
  }
}

async function listCatalogPhotos({ targetKind, targetId, includeHidden = false }) {
  const target = resolveTarget(targetKind);
  const normalizedTargetId = normalizeId(targetId, `Chybí ID pro ${target.label.toLowerCase()}.`);

  const result = await query(
    `
      SELECT
        photo.id,
        photo.target_kind,
        photo.catalog_area_id,
        photo.catalog_route_id,
        photo.user_id,
        photo.caption,
        photo.content_type,
        photo.width,
        photo.height,
        photo.byte_size,
        photo.thumb_byte_size,
        photo.status,
        photo.created_at,
        photo.updated_at,
        app_user.username,
        app_user.verification_status,
        app_user.verified_at
      FROM catalog_photos photo
      INNER JOIN app_users app_user ON app_user.user_id = photo.user_id
      WHERE photo.${target.column} = $1
        AND photo.deleted_at IS NULL
        AND ($2::BOOLEAN OR photo.status = 'visible')
      ORDER BY photo.created_at DESC, photo.id DESC
    `,
    [normalizedTargetId, Boolean(includeHidden)]
  );

  return result.rows.map(mapCatalogPhotoRow);
}

/**
 * Manifest fotek celé oblasti: fotky oblasti i fotek všech jejích cest.
 *
 * Slouží offline balíčku (krok 4 kontextového UI). Bez tohohle by si klient
 * musel vyžádat fotky zvlášť u oblasti a pak u každé cesty, což je pod skalami
 * na pomalém připojení ten nejhorší možný tvar.
 */
async function getCatalogAreaPhotoManifest(areaId) {
  const normalizedAreaId = normalizeId(areaId, 'Chybí ID oblasti.');

  const areaResult = await query(
    `SELECT id, name FROM catalog_areas WHERE id = $1 LIMIT 1`,
    [normalizedAreaId]
  );
  if (areaResult.rowCount === 0) {
    throw new CatalogPhotoError(`Oblast "${normalizedAreaId}" nebyla nalezena.`, 404);
  }

  const result = await query(
    `
      SELECT
        photo.id,
        photo.target_kind,
        photo.catalog_area_id,
        photo.catalog_route_id,
        photo.user_id,
        photo.caption,
        photo.content_type,
        photo.width,
        photo.height,
        photo.byte_size,
        photo.thumb_byte_size,
        photo.status,
        photo.created_at,
        photo.updated_at,
        app_user.username,
        app_user.verification_status,
        app_user.verified_at
      FROM catalog_photos photo
      INNER JOIN app_users app_user ON app_user.user_id = photo.user_id
      LEFT JOIN catalog_routes route ON route.id = photo.catalog_route_id
      WHERE photo.deleted_at IS NULL
        AND photo.status = 'visible'
        AND (photo.catalog_area_id = $1 OR route.area_id = $1)
      ORDER BY photo.created_at DESC, photo.id DESC
    `,
    [normalizedAreaId]
  );

  const photos = result.rows.map(mapCatalogPhotoRow);
  const routeCountResult = await query(
    `SELECT COUNT(*)::INTEGER AS route_count FROM catalog_routes WHERE area_id = $1`,
    [normalizedAreaId]
  );

  return {
    area: {
      id: areaResult.rows[0].id,
      name: areaResult.rows[0].name,
      routeCount: Number(routeCountResult.rows[0]?.route_count || 0),
    },
    photos,
    totals: {
      photoCount: photos.length,
      // Klient si podle toho umí říct velikost balíčku dopředu, ještě než
      // začne stahovat na datech.
      fullBytes: photos.reduce((total, photo) => total + photo.byteSize, 0),
      thumbBytes: photos.reduce((total, photo) => total + photo.thumbByteSize, 0),
    },
  };
}

async function createCatalogPhoto({
  targetKind,
  targetId,
  userId,
  imageBase64,
  thumbBase64,
  width,
  height,
  caption,
}) {
  const target = resolveTarget(targetKind);
  const normalizedTargetId = normalizeId(targetId, `Chybí ID pro ${target.label.toLowerCase()}.`);
  const normalizedUserId = normalizeUserId(userId);
  const normalizedCaption = normalizeCaption(caption);
  const normalizedWidth = normalizeDimension(width, 'Šířka fotky');
  const normalizedHeight = normalizeDimension(height, 'Výška fotky');

  const imageBuffer = decodeJpeg(imageBase64, {
    label: 'Fotka',
    maxBytes: MAX_IMAGE_BYTES,
  });
  const thumbBuffer = decodeJpeg(thumbBase64, {
    label: 'Náhled fotky',
    maxBytes: MAX_THUMB_BYTES,
  });

  await assertTargetExists(target, normalizedTargetId);
  await assertQuotas({
    target,
    targetId: normalizedTargetId,
    userId: normalizedUserId,
    targetKind,
  });

  const checksum = crypto.createHash('sha256').update(imageBuffer).digest('hex');
  const id = createId('catalog-photo');
  const areaId = targetKind === 'area' ? normalizedTargetId : null;
  const routeId = targetKind === 'route' ? normalizedTargetId : null;
  const submissionId = targetKind === 'submission' ? normalizedTargetId : null;

  try {
    await query(
      `
        INSERT INTO catalog_photos (
          id,
          target_kind,
          catalog_area_id,
          catalog_route_id,
          submission_id,
          user_id,
          caption,
          content_type,
          width,
          height,
          byte_size,
          thumb_byte_size,
          image_data,
          thumb_data,
          checksum,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'image/jpeg', $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
      `,
      [
        id,
        targetKind,
        areaId,
        routeId,
        submissionId,
        normalizedUserId,
        normalizedCaption,
        normalizedWidth,
        normalizedHeight,
        imageBuffer.byteLength,
        thumbBuffer.byteLength,
        imageBuffer,
        thumbBuffer,
        checksum,
      ]
    );
  } catch (error) {
    if (error && error.code === '23505') {
      throw new CatalogPhotoError('Tuhle fotku už tu někdo nahrál.', 409);
    }
    throw error;
  }

  const photos = await listCatalogPhotos({ targetKind, targetId: normalizedTargetId });
  return photos.find((photo) => photo.id === id) || null;
}

/**
 * Ikona oblasti. Veřejná od nahrání, i když oblast v katalogu ještě není -
 * proto se neověřuje proti `catalog_areas` a nepočítá se do limitu fotek
 * oblasti. Jeden uživatel má u jedné oblasti jednu ikonu; nová nahradí starou.
 */
async function createAreaIcon({ areaId, userId, imageBase64, thumbBase64, width, height, baseUrl }) {
  const normalizedAreaId = normalizeId(areaId, 'Chybí ID oblasti.');
  if (normalizedAreaId.length > 200) {
    throw new CatalogPhotoError('ID oblasti je příliš dlouhé.', 400);
  }
  const normalizedUserId = normalizeUserId(userId);
  const normalizedWidth = normalizeDimension(width, 'Šířka fotky');
  const normalizedHeight = normalizeDimension(height, 'Výška fotky');
  const imageBuffer = decodeJpeg(imageBase64, { label: 'Fotka', maxBytes: MAX_IMAGE_BYTES });
  const thumbBuffer = decodeJpeg(thumbBase64, {
    label: 'Náhled fotky',
    maxBytes: MAX_THUMB_BYTES,
  });
  const checksum = crypto.createHash('sha256').update(imageBuffer).digest('hex');

  // Tatáž fotka nahraná podruhé (opakovaný pokus po výpadku sítě) nesmí
  // spotřebovat denní limit ani vyrobit nový řádek.
  const existing = await query(
    `
      SELECT id, checksum
      FROM catalog_photos
      WHERE user_id = $1 AND icon_area_id = $2 AND deleted_at IS NULL
      LIMIT 1
    `,
    [normalizedUserId, normalizedAreaId]
  );
  if (existing.rows[0]?.checksum === checksum) {
    const url = buildPhotoFileUrl(baseUrl, existing.rows[0].id);
    await fillCatalogAreaPreview(normalizedAreaId, url);
    return { id: existing.rows[0].id, iconAreaId: normalizedAreaId, url };
  }

  const dailyResult = await query(
    `
      SELECT COUNT(*)::INTEGER AS count
      FROM catalog_photos
      WHERE user_id = $1
        AND target_kind = 'area_icon'
        AND created_at >= NOW() - INTERVAL '24 hours'
    `,
    [normalizedUserId]
  );
  if (Number(dailyResult.rows[0]?.count || 0) >= MAX_AREA_ICONS_PER_USER_PER_DAY) {
    throw new CatalogPhotoError(
      `Denní limit ${MAX_AREA_ICONS_PER_USER_PER_DAY} nahraných ikon je vyčerpaný. Zkuste to zítra.`,
      429
    );
  }

  const id = createId('catalog-photo');
  await withTransaction(async (client) => {
    await client.query(
      `
        UPDATE catalog_photos
        SET deleted_at = NOW(), updated_at = NOW()
        WHERE user_id = $1 AND icon_area_id = $2 AND deleted_at IS NULL
      `,
      [normalizedUserId, normalizedAreaId]
    );
    await client.query(
      `
        INSERT INTO catalog_photos (
          id, target_kind, icon_area_id, user_id, caption, content_type,
          width, height, byte_size, thumb_byte_size, image_data, thumb_data,
          checksum, created_at, updated_at
        )
        VALUES ($1, 'area_icon', $2, $3, '', 'image/jpeg', $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
      `,
      [
        id,
        normalizedAreaId,
        normalizedUserId,
        normalizedWidth,
        normalizedHeight,
        imageBuffer.byteLength,
        thumbBuffer.byteLength,
        imageBuffer,
        thumbBuffer,
        checksum,
      ]
    );
  });

  const url = buildPhotoFileUrl(baseUrl, id);
  await fillCatalogAreaPreview(normalizedAreaId, url, existing.rows[0]?.id ?? null);
  return { id, iconAreaId: normalizedAreaId, url };
}

function buildPhotoFileUrl(baseUrl, photoId) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  return `${base}/catalog/photos/${encodeURIComponent(photoId)}/file`;
}

/**
 * Oblast, která už v katalogu je a ikonu nemá, dostane tuhle. Existující
 * ikonu to nepřepíše: stejnou oblast může mít u sebe víc lidí a poslední
 * nahraná by jinak přebila tu, kterou katalog už ukazuje.
 */
async function fillCatalogAreaPreview(areaId, url, replacedPhotoId = null) {
  // Když katalog ukazoval právě tu ikonu, kterou uživatel teď nahradil,
  // přepíše se taky - stará adresa po nahrazení přestává existovat.
  await query(
    `
      UPDATE catalog_areas
      SET preview_uri = $2
      WHERE id = $1
        AND (
          preview_uri IS NULL
          OR preview_uri = ''
          OR ($3::TEXT IS NOT NULL AND preview_uri LIKE '%/catalog/photos/' || $3 || '/file')
        )
    `,
    [areaId, url, replacedPhotoId]
  );
}

/**
 * Bajty jedné varianty. Fotky jsou immutable, takže se dají cacheovat navždy
 * (URL se po nahrání nemění a obsah taky ne).
 */
async function getCatalogPhotoFile(photoId, variant = 'full') {
  const normalizedPhotoId = normalizeId(photoId, 'Chybí ID fotky.');
  const wantsThumb = variant === 'thumb';

  const result = await query(
    `
      SELECT
        id,
        content_type,
        status,
        checksum,
        updated_at,
        ${wantsThumb ? 'thumb_data' : 'image_data'} AS data,
        ${wantsThumb ? 'thumb_byte_size' : 'byte_size'} AS byte_size
      FROM catalog_photos
      WHERE id = $1
        AND deleted_at IS NULL
      LIMIT 1
    `,
    [normalizedPhotoId]
  );

  const row = result.rows[0];
  if (!row || row.status !== 'visible') {
    throw new CatalogPhotoError(`Fotka "${normalizedPhotoId}" nebyla nalezena.`, 404);
  }

  return {
    id: row.id,
    contentType: row.content_type || 'image/jpeg',
    byteSize: Number(row.byte_size || row.data.byteLength),
    etag: `"${row.checksum}-${wantsThumb ? 't' : 'f'}"`,
    data: row.data,
  };
}

/**
 * Smazat smí autor fotky; moderátor/admin ji místo smazání skryje, aby zůstala
 * dohledatelná stejně jako u nahlášených cest.
 */
async function deleteCatalogPhoto({ photoId, userId = null, admin = null, reason = '' }) {
  const normalizedPhotoId = normalizeId(photoId, 'Chybí ID fotky.');

  const existing = await query(
    `
      SELECT id, target_kind, catalog_area_id, catalog_route_id, user_id, status
      FROM catalog_photos
      WHERE id = $1
        AND deleted_at IS NULL
      LIMIT 1
    `,
    [normalizedPhotoId]
  );

  const row = existing.rows[0];
  if (!row) {
    throw new CatalogPhotoError(`Fotka "${normalizedPhotoId}" nebyla nalezena.`, 404);
  }

  const isModerator = Boolean(admin) && ['admin', 'moderator'].includes(admin.role);
  const isOwner = Boolean(userId) && row.user_id === String(userId).trim().toLowerCase();

  if (!isModerator && !isOwner) {
    throw new CatalogPhotoError('Smazat fotku může jen její autor nebo moderátor.', 403);
  }

  if (isModerator && !isOwner) {
    await query(
      `
        UPDATE catalog_photos
        SET status = 'hidden',
            hidden_reason = $2,
            hidden_by_admin_id = $3,
            updated_at = NOW()
        WHERE id = $1
      `,
      [normalizedPhotoId, normalizeCaption(reason), admin.id || null]
    );

    return { id: normalizedPhotoId, outcome: 'hidden' };
  }

  // Autor maže doopravdy — bajty mají jít z DB pryč, ne jen zmizet z výpisu.
  await query(`DELETE FROM catalog_photos WHERE id = $1`, [normalizedPhotoId]);
  return { id: normalizedPhotoId, outcome: 'deleted' };
}

/** Kolik místa fotky zabírají — pro admin přehled. */
async function getCatalogPhotoStorageStats() {
  const result = await query(`
    SELECT
      COUNT(*)::INTEGER AS photo_count,
      COUNT(*) FILTER (WHERE status = 'hidden')::INTEGER AS hidden_count,
      COALESCE(SUM(byte_size + thumb_byte_size), 0)::BIGINT AS total_bytes,
      COALESCE(AVG(byte_size + thumb_byte_size), 0)::BIGINT AS average_bytes
    FROM catalog_photos
    WHERE deleted_at IS NULL
  `);

  const row = result.rows[0] || {};
  return {
    photoCount: Number(row.photo_count || 0),
    hiddenCount: Number(row.hidden_count || 0),
    totalBytes: Number(row.total_bytes || 0),
    averageBytes: Number(row.average_bytes || 0),
  };
}

function mapCatalogPhotoRow(row) {
  return {
    id: row.id,
    targetKind: row.target_kind,
    catalogAreaId: row.catalog_area_id || null,
    catalogRouteId: row.catalog_route_id || null,
    userId: row.user_id,
    username: row.username || row.user_id,
    caption: row.caption || '',
    contentType: row.content_type || 'image/jpeg',
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    byteSize: Number(row.byte_size || 0),
    thumbByteSize: Number(row.thumb_byte_size || 0),
    status: row.status === 'hidden' ? 'hidden' : 'visible',
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    verificationStatus: row.verification_status === 'verified' ? 'verified' : 'unverified',
    verifiedAt: toIsoString(row.verified_at),
  };
}

function toIsoString(value) {
  if (!value) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} kB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Přepojí fotky schváleného návrhu na katalogovou cestu, která z něj vznikla.
 *
 * Bajty se nikam nekopírují, mění se jen vazba. Volá se ve stejné transakci
 * jako schválení návrhu, aby nemohla vzniknout cesta bez fotek ani fotky
 * ukazující na návrh, který už není ve frontě.
 *
 * Fotky, které cesta už má, se započítají do limitu: když by se přepojením
 * limit překročil, přenesou se jen nejstarší do naplnění a zbytek se označí
 * jako smazaný. Radši o fotku míň než cesta, která se neuloží.
 *
 * @param {object} client Klient otevřené transakce.
 * @returns {Promise<number>} Kolik fotek se přepojilo.
 */
async function attachSubmissionPhotosToRoute(client, submissionId, catalogRouteId) {
  const normalizedSubmissionId = normalizeId(submissionId, 'Chybí ID návrhu.');
  const normalizedRouteId = normalizeId(catalogRouteId, 'Chybí ID katalogové cesty.');

  const existing = await client.query(
    `
      SELECT COUNT(*)::INTEGER AS count
      FROM catalog_photos
      WHERE catalog_route_id = $1 AND deleted_at IS NULL
    `,
    [normalizedRouteId]
  );
  const freeSlots = Math.max(0, MAX_PHOTOS_PER_TARGET.route - Number(existing.rows[0]?.count || 0));

  const result = await client.query(
    `
      UPDATE catalog_photos
      SET target_kind = 'route',
          catalog_route_id = $2,
          submission_id = NULL,
          updated_at = NOW()
      WHERE id IN (
        SELECT id
        FROM catalog_photos
        WHERE submission_id = $1 AND deleted_at IS NULL
        ORDER BY created_at ASC
        LIMIT $3
      )
      RETURNING id
    `,
    [normalizedSubmissionId, normalizedRouteId, freeSlots]
  );

  // Co se nevešlo do limitu, ať nezůstane viset na návrhu, který zmizí.
  await client.query(
    `
      UPDATE catalog_photos
      SET deleted_at = NOW(), updated_at = NOW()
      WHERE submission_id = $1 AND deleted_at IS NULL
    `,
    [normalizedSubmissionId]
  );

  return result.rowCount;
}

module.exports = {
  CatalogPhotoError,
  attachSubmissionPhotosToRoute,
  createAreaIcon,
  MAX_IMAGE_BYTES,
  MAX_PHOTOS_PER_TARGET,
  MAX_PHOTOS_PER_USER_PER_TARGET,
  MAX_THUMB_BYTES,
  createCatalogPhoto,
  deleteCatalogPhoto,
  getCatalogAreaPhotoManifest,
  getCatalogPhotoFile,
  getCatalogPhotoStorageStats,
  listCatalogPhotos,
};
