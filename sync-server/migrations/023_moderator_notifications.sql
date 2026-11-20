-- O12: notifikace pro moderátory.
--
-- Typy `new_submission_pending` a `new_report` už v checku byly, ale nikdo je
-- neposílal. Přidávají se k nim příznak podezřelého návrhu, report s vysokou
-- prioritou a denní souhrn, aby moderátor nemusel hlídat frontu ručně.

ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check CHECK (
    type IN (
      'submission_approved',
      'submission_rejected',
      'submission_changes_requested',
      'new_route_in_watched_area',
      'route_updated',
      'report_resolved',
      'mention',
      'new_submission_pending',
      'new_report',
      'submission_flagged',
      'high_priority_report',
      'moderator_digest'
    )
  );

ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS new_submission_pending BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS new_report BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS submission_flagged BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS high_priority_report BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS moderator_digest BOOLEAN NOT NULL DEFAULT TRUE,
  -- immediate = každá událost zvlášť, daily = jeden souhrn za den, off = nic
  ADD COLUMN IF NOT EXISTS moderator_frequency TEXT NOT NULL DEFAULT 'immediate',
  ADD COLUMN IF NOT EXISTS moderator_digest_sent_at TIMESTAMPTZ;

ALTER TABLE notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_moderator_frequency_check;

ALTER TABLE notification_preferences
  ADD CONSTRAINT notification_preferences_moderator_frequency_check CHECK (
    moderator_frequency IN ('immediate', 'daily', 'off')
  );
