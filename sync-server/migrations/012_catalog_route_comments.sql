CREATE TABLE IF NOT EXISTS catalog_route_comments (
  id TEXT PRIMARY KEY,
  catalog_route_id TEXT NOT NULL REFERENCES catalog_routes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_route_comments_route_id
  ON catalog_route_comments (catalog_route_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_route_comments_user_id
  ON catalog_route_comments (user_id, created_at DESC);
