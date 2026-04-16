const { query } = require('./db');

function normalizeRatingValue(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
    throw new CatalogRouteRatingError('Hodnocení musí být celé číslo od 1 do 5.', 400);
  }
  return parsed;
}

async function setCatalogRouteUserRating(client, { catalogRouteId, userId, rating }) {
  const normalizedRouteId =
    typeof catalogRouteId === 'string' && catalogRouteId.trim() ? catalogRouteId.trim() : null;
  const normalizedUserId = typeof userId === 'string' && userId.trim() ? userId.trim().toLowerCase() : null;
  if (!normalizedRouteId || !normalizedUserId) {
    throw new CatalogRouteRatingError('Hodnocení vyžaduje platný catalogRouteId a userId.', 400);
  }

  const normalizedRating = normalizeRatingValue(rating);
  const routeResult = await client.query(
    `
      SELECT id
      FROM catalog_routes
      WHERE id = $1
      LIMIT 1
    `,
    [normalizedRouteId]
  );
  if (routeResult.rowCount === 0) {
    throw new CatalogRouteRatingError(`Katalogová cesta "${normalizedRouteId}" nebyla nalezena.`, 404);
  }

  await client.query(
    `
      INSERT INTO catalog_route_ratings (
        catalog_route_id,
        user_id,
        rating,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, NOW(), NOW())
      ON CONFLICT (catalog_route_id, user_id)
      DO UPDATE SET
        rating = EXCLUDED.rating,
        updated_at = NOW()
    `,
    [normalizedRouteId, normalizedUserId, normalizedRating]
  );
}

async function setCatalogRouteUserRatingDirect(input) {
  const client = { query };
  return setCatalogRouteUserRating(client, input);
}

class CatalogRouteRatingError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogRouteRatingError';
    this.statusCode = statusCode;
  }
}

module.exports = {
  CatalogRouteRatingError,
  normalizeRatingValue,
  setCatalogRouteUserRating,
  setCatalogRouteUserRatingDirect,
};
