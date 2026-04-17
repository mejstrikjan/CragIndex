CREATE TABLE notification_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expo_push_token TEXT NOT NULL UNIQUE,
  platform TEXT,
  device_name TEXT,
  app_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT notification_devices_platform_check
    CHECK (platform IS NULL OR platform IN ('ios', 'android'))
);

CREATE INDEX idx_notification_devices_user_id
  ON notification_devices (user_id);

CREATE INDEX idx_notification_devices_last_seen_at
  ON notification_devices (last_seen_at DESC);
