-- Notification types enum-like check
-- Types: submission_approved, submission_rejected, submission_changes_requested,
--        new_route_in_watched_area, route_updated, report_resolved, mention,
--        new_submission_pending, new_report

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  payload JSONB,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  CONSTRAINT notifications_type_check CHECK (
    type IN (
      'submission_approved',
      'submission_rejected',
      'submission_changes_requested',
      'new_route_in_watched_area',
      'route_updated',
      'report_resolved',
      'mention',
      'new_submission_pending',
      'new_report'
    )
  )
);

CREATE INDEX idx_notifications_user_id ON notifications (user_id);
CREATE INDEX idx_notifications_user_read ON notifications (user_id, read);
CREATE INDEX idx_notifications_created_at ON notifications (created_at DESC);

CREATE TABLE notification_preferences (
  user_id TEXT PRIMARY KEY,
  submission_approved BOOLEAN NOT NULL DEFAULT TRUE,
  submission_rejected BOOLEAN NOT NULL DEFAULT TRUE,
  submission_changes_requested BOOLEAN NOT NULL DEFAULT TRUE,
  new_route_in_watched_area BOOLEAN NOT NULL DEFAULT TRUE,
  route_updated BOOLEAN NOT NULL DEFAULT TRUE,
  report_resolved BOOLEAN NOT NULL DEFAULT TRUE,
  mention BOOLEAN NOT NULL DEFAULT TRUE,
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
