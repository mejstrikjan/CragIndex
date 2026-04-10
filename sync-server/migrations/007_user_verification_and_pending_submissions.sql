ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS verified_by_admin_id TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'app_users_verification_status_check'
  ) THEN
    ALTER TABLE app_users
      ADD CONSTRAINT app_users_verification_status_check
      CHECK (verification_status IN ('unverified', 'verified'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_app_users_verification_status
  ON app_users (verification_status);

CREATE TABLE IF NOT EXISTS pending_catalog_submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  target_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  duplicate_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  submission_status TEXT NOT NULL DEFAULT 'pending',
  payload_json JSONB NOT NULL,
  approved_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  rejected_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ NULL,
  reviewed_by_admin_id TEXT NULL REFERENCES admin_users(id) ON DELETE SET NULL
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'pending_catalog_submissions_status_check'
  ) THEN
    ALTER TABLE pending_catalog_submissions
      ADD CONSTRAINT pending_catalog_submissions_status_check
      CHECK (submission_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_pending_catalog_submissions_user_id
  ON pending_catalog_submissions (user_id);

CREATE INDEX IF NOT EXISTS idx_pending_catalog_submissions_status
  ON pending_catalog_submissions (submission_status, created_at DESC);
