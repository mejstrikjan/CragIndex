ALTER TABLE catalog_routes
  ADD COLUMN IF NOT EXISTS owner_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_catalog_routes_owner_user_id
  ON catalog_routes (owner_user_id);
