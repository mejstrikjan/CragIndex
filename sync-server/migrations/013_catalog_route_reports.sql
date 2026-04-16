CREATE TABLE IF NOT EXISTS catalog_route_reports (
  id TEXT PRIMARY KEY,
  catalog_route_id TEXT NOT NULL REFERENCES catalog_routes(id) ON DELETE CASCADE,
  reporter_user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  reason_code TEXT NOT NULL,
  comment TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  resolved_by_admin_id TEXT NULL REFERENCES admin_users(id) ON DELETE SET NULL,
  resolution_note TEXT NULL
);

ALTER TABLE catalog_route_reports
  DROP CONSTRAINT IF EXISTS catalog_route_reports_reason_code_check;

ALTER TABLE catalog_route_reports
  ADD CONSTRAINT catalog_route_reports_reason_code_check
  CHECK (reason_code IN ('incorrect', 'unsafe', 'duplicate', 'closed', 'other'));

ALTER TABLE catalog_route_reports
  DROP CONSTRAINT IF EXISTS catalog_route_reports_status_check;

ALTER TABLE catalog_route_reports
  ADD CONSTRAINT catalog_route_reports_status_check
  CHECK (status IN ('open', 'reviewing', 'resolved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_catalog_route_reports_route_id
  ON catalog_route_reports (catalog_route_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_route_reports_reporter_id
  ON catalog_route_reports (reporter_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_route_reports_status
  ON catalog_route_reports (status, created_at DESC);
