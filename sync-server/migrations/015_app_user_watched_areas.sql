CREATE TABLE IF NOT EXISTS app_user_watched_areas (
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  area_id TEXT NOT NULL REFERENCES catalog_areas(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, area_id)
);

CREATE INDEX IF NOT EXISTS idx_app_user_watched_areas_user_id
  ON app_user_watched_areas (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_user_watched_areas_area_id
  ON app_user_watched_areas (area_id, user_id);
