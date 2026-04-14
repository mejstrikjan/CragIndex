CREATE TABLE IF NOT EXISTS catalog_route_report_history (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES catalog_route_reports(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  from_status TEXT NULL,
  to_status TEXT NOT NULL,
  note TEXT NULL,
  actor_admin_id TEXT NULL REFERENCES admin_users(id) ON DELETE SET NULL,
  actor_user_id TEXT NULL REFERENCES app_users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE catalog_route_report_history
  DROP CONSTRAINT IF EXISTS catalog_route_report_history_action_check;

ALTER TABLE catalog_route_report_history
  ADD CONSTRAINT catalog_route_report_history_action_check
  CHECK (action IN ('created', 'status_changed'));

ALTER TABLE catalog_route_report_history
  DROP CONSTRAINT IF EXISTS catalog_route_report_history_from_status_check;

ALTER TABLE catalog_route_report_history
  ADD CONSTRAINT catalog_route_report_history_from_status_check
  CHECK (from_status IS NULL OR from_status IN ('open', 'reviewing', 'resolved', 'rejected'));

ALTER TABLE catalog_route_report_history
  DROP CONSTRAINT IF EXISTS catalog_route_report_history_to_status_check;

ALTER TABLE catalog_route_report_history
  ADD CONSTRAINT catalog_route_report_history_to_status_check
  CHECK (to_status IN ('open', 'reviewing', 'resolved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_catalog_route_report_history_report_id
  ON catalog_route_report_history (report_id, created_at DESC);

INSERT INTO catalog_route_report_history (
  id,
  report_id,
  action,
  from_status,
  to_status,
  note,
  actor_user_id,
  created_at
)
SELECT
  'catalog-report-history-created-' || report.id,
  report.id,
  'created',
  NULL,
  'open',
  report.comment,
  report.reporter_user_id,
  report.created_at
FROM catalog_route_reports report
WHERE NOT EXISTS (
  SELECT 1
  FROM catalog_route_report_history history
  WHERE history.report_id = report.id
);
