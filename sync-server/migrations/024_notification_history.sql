-- O14: notification center, historie a retence.
--
-- `read_at` a `clicked_at` slouzi jako audit doruceni (kdy se notifikace
-- precetla, kdy se na ni kliklo), `archived_at` oddeluje archiv od inboxu.
-- Retenci resi sweep v `notification-retention.js`, ne databazovy job.

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS clicked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- U jiz prectenych notifikaci neni skutecny cas precteni k dispozici,
-- takze se dopocita z `created_at`, aby retence mela od ceho merit.
UPDATE notifications
SET read_at = created_at
WHERE read = TRUE AND read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_archived
  ON notifications (user_id, archived_at);

CREATE INDEX IF NOT EXISTS idx_notifications_user_type_created
  ON notifications (user_id, type, created_at DESC);
