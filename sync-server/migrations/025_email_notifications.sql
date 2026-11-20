-- O13: e-mailove notifikace.
--
-- Fronta je zamerne v DB, ne v pameti procesu: transakcni e-mail (schvaleni,
-- zamitnuti) se nesmi ztratit restartem, a bez nastaveneho provideru zustanou
-- zaznamy ve stavu `pending`, dokud se provider nedoplni.

CREATE TABLE IF NOT EXISTS email_queue (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  to_email TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  body_html TEXT NOT NULL,
  notification_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT email_queue_status_check CHECK (
    status IN ('pending', 'sent', 'failed', 'skipped')
  ),
  CONSTRAINT email_queue_kind_check CHECK (
    kind IN ('transactional', 'digest', 'alert')
  )
);

CREATE INDEX IF NOT EXISTS idx_email_queue_status_scheduled
  ON email_queue (status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_email_queue_user_created
  ON email_queue (user_id, created_at DESC);

ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS email_weekly_digest BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS email_digest_sent_at TIMESTAMPTZ,
  -- Token v odkazu na odhlaseni; generuje se az pri prvnim e-mailu.
  ADD COLUMN IF NOT EXISTS email_unsubscribe_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_preferences_unsubscribe_token
  ON notification_preferences (email_unsubscribe_token)
  WHERE email_unsubscribe_token IS NOT NULL;
