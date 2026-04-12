ALTER TABLE pending_catalog_submissions
  ADD COLUMN IF NOT EXISTS review_outcome TEXT NULL,
  ADD COLUMN IF NOT EXISTS review_comment TEXT NULL,
  ADD COLUMN IF NOT EXISTS review_field_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS revision_number INTEGER NOT NULL DEFAULT 1;

ALTER TABLE pending_catalog_submissions
  DROP CONSTRAINT IF EXISTS pending_catalog_submissions_status_check;

ALTER TABLE pending_catalog_submissions
  ADD CONSTRAINT pending_catalog_submissions_status_check
  CHECK (submission_status IN ('pending', 'approved', 'changes_requested', 'rejected'));

ALTER TABLE pending_catalog_submissions
  DROP CONSTRAINT IF EXISTS pending_catalog_submissions_review_outcome_check;

ALTER TABLE pending_catalog_submissions
  ADD CONSTRAINT pending_catalog_submissions_review_outcome_check
  CHECK (
    review_outcome IS NULL
    OR review_outcome IN (
      'approved',
      'merged_into_existing',
      'changes_requested',
      'duplicate_confirmed',
      'rejected_invalid',
      'rejected'
    )
  );

CREATE TABLE IF NOT EXISTS pending_catalog_submission_revisions (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES pending_catalog_submissions(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  route_local_id TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitter_user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  target_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  duplicate_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  UNIQUE (submission_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_pending_catalog_submission_revisions_submission_id
  ON pending_catalog_submission_revisions (submission_id, revision_number DESC);

CREATE TABLE IF NOT EXISTS pending_catalog_submission_reviews (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES pending_catalog_submissions(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  reviewer_admin_id TEXT NULL REFERENCES admin_users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  outcome TEXT NULL,
  comment TEXT NULL,
  field_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  approved_catalog_id TEXT NULL REFERENCES catalog_routes(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE pending_catalog_submission_reviews
  DROP CONSTRAINT IF EXISTS pending_catalog_submission_reviews_action_check;

ALTER TABLE pending_catalog_submission_reviews
  ADD CONSTRAINT pending_catalog_submission_reviews_action_check
  CHECK (action IN ('approve', 'changes_requested', 'reject'));

ALTER TABLE pending_catalog_submission_reviews
  DROP CONSTRAINT IF EXISTS pending_catalog_submission_reviews_outcome_check;

ALTER TABLE pending_catalog_submission_reviews
  ADD CONSTRAINT pending_catalog_submission_reviews_outcome_check
  CHECK (
    outcome IS NULL
    OR outcome IN (
      'approved',
      'merged_into_existing',
      'changes_requested',
      'duplicate_confirmed',
      'rejected_invalid',
      'rejected'
    )
  );

CREATE INDEX IF NOT EXISTS idx_pending_catalog_submission_reviews_submission_id
  ON pending_catalog_submission_reviews (submission_id, created_at DESC);
