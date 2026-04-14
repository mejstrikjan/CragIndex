const { query } = require('./db');
const { createId } = require('./auth-crypto');

function normalizeCommentText(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    throw new CatalogRouteCommentError('Komentář nesmí být prázdný.', 400);
  }
  if (normalized.length > 2000) {
    throw new CatalogRouteCommentError('Komentář je příliš dlouhý.', 400);
  }
  return normalized;
}

async function listCatalogRouteComments(catalogRouteId) {
  const normalizedRouteId =
    typeof catalogRouteId === 'string' && catalogRouteId.trim() ? catalogRouteId.trim() : null;
  if (!normalizedRouteId) {
    throw new CatalogRouteCommentError('Chybí ID katalogové cesty.', 400);
  }

  const result = await query(
    `
      SELECT
        comment.id,
        comment.catalog_route_id,
        comment.user_id,
        comment.comment,
        comment.created_at,
        comment.updated_at,
        app_user.username,
        app_user.verification_status,
        app_user.verified_at
      FROM catalog_route_comments comment
      INNER JOIN app_users app_user ON app_user.user_id = comment.user_id
      WHERE comment.catalog_route_id = $1
        AND comment.deleted_at IS NULL
      ORDER BY comment.created_at DESC, comment.id DESC
    `,
    [normalizedRouteId]
  );

  return result.rows.map(mapCatalogRouteCommentRow);
}

async function createCatalogRouteComment({ catalogRouteId, userId, comment }) {
  const normalizedRouteId =
    typeof catalogRouteId === 'string' && catalogRouteId.trim() ? catalogRouteId.trim() : null;
  const normalizedUserId = typeof userId === 'string' && userId.trim() ? userId.trim().toLowerCase() : null;
  if (!normalizedRouteId || !normalizedUserId) {
    throw new CatalogRouteCommentError('Komentář vyžaduje platný catalogRouteId a userId.', 400);
  }

  const normalizedComment = normalizeCommentText(comment);
  const routeResult = await query(
    `
      SELECT id
      FROM catalog_routes
      WHERE id = $1
      LIMIT 1
    `,
    [normalizedRouteId]
  );
  if (routeResult.rowCount === 0) {
    throw new CatalogRouteCommentError(`Katalogová cesta "${normalizedRouteId}" nebyla nalezena.`, 404);
  }

  const id = createId('catalog-comment');
  const inserted = await query(
    `
      INSERT INTO catalog_route_comments (
        id,
        catalog_route_id,
        user_id,
        comment,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, NOW(), NOW())
      RETURNING id
    `,
    [id, normalizedRouteId, normalizedUserId, normalizedComment]
  );

  const list = await listCatalogRouteComments(normalizedRouteId);
  return list.find((item) => item.id === inserted.rows[0]?.id) || null;
}

function mapCatalogRouteCommentRow(row) {
  return {
    id: row.id,
    catalogRouteId: row.catalog_route_id,
    userId: row.user_id,
    username: row.username || row.user_id,
    comment: row.comment || '',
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

class CatalogRouteCommentError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogRouteCommentError';
    this.statusCode = statusCode;
  }
}

module.exports = {
  CatalogRouteCommentError,
  createCatalogRouteComment,
  listCatalogRouteComments,
};
