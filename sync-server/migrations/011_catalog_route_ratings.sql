CREATE TABLE IF NOT EXISTS catalog_route_ratings (
  catalog_route_id TEXT NOT NULL REFERENCES catalog_routes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  rating INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (catalog_route_id, user_id),
  CONSTRAINT catalog_route_ratings_rating_check CHECK (rating BETWEEN 1 AND 5)
);

CREATE INDEX IF NOT EXISTS idx_catalog_route_ratings_route_id
  ON catalog_route_ratings (catalog_route_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_route_ratings_user_id
  ON catalog_route_ratings (user_id, updated_at DESC);
