CREATE TABLE IF NOT EXISTS catalog_route_versions (
  id TEXT PRIMARY KEY,
  catalog_route_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  action TEXT NOT NULL,
  snapshot_json JSONB NOT NULL,
  diff_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  actor_admin_id TEXT NULL,
  actor_user_id TEXT NULL,
  source_kind TEXT NULL,
  source_submission_id TEXT NULL,
  source_review_id TEXT NULL,
  source_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (catalog_route_id, version_number)
);

ALTER TABLE catalog_route_versions
  DROP CONSTRAINT IF EXISTS catalog_route_versions_action_check;

ALTER TABLE catalog_route_versions
  ADD CONSTRAINT catalog_route_versions_action_check
  CHECK (action IN ('created', 'updated', 'retired', 'reactivated', 'deleted'));

CREATE INDEX IF NOT EXISTS idx_catalog_route_versions_route_id
  ON catalog_route_versions (catalog_route_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_route_versions_created_at
  ON catalog_route_versions (created_at DESC);
