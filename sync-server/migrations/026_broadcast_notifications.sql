-- Schránka zpráv od správce.
--
-- Uživatel má v aplikaci jednu schránku. Dosud do ní padaly jen události
-- (schválený návrh, novinka ve sledované oblasti). Teď do ní může správce
-- poslat i zprávu: oznámení o nové verzi, o redesignu nebo o plánované
-- údržbě. Staví se to na existujících notifikacích schválně - druhá schránka
-- vedle první by znamenala dvě místa, kam se uživatel musí dívat.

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
      'moderator_digest',
      'admin_message',
      'announcement',
      'maintenance'
    )
  );

-- Evidence rozeslaných zpráv.
--
-- Jednotlivé notifikace se zakládají per uživatel, takže bez tohohle záznamu
-- by správce nepoznal, co už rozeslal, a riskoval by, že totéž pošle dvakrát.
CREATE TABLE IF NOT EXISTS notification_broadcasts (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  -- 'all' = všichni aktivní uživatelé. Cílené rozeslání si drží seznam ID.
  audience TEXT NOT NULL DEFAULT 'all',
  recipient_count INTEGER NOT NULL DEFAULT 0,
  created_by_admin_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT notification_broadcasts_type_check CHECK (
    type IN ('admin_message', 'announcement', 'maintenance')
  )
);

CREATE INDEX IF NOT EXISTS idx_notification_broadcasts_created_at
  ON notification_broadcasts (created_at DESC);
