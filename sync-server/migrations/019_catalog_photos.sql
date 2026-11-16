-- Komunitní fotky k oblastem a cestám.
--
-- Fotky posílá klient už zmenšené a zkomprimované (JPEG), server si drží dvě
-- varianty: `thumb_data` pro seznamy a `image_data` pro detail / fullscreen.
-- Bajty leží přímo v Postgresu, protože projekt jinou storage nemá. Proto jsou
-- tu tvrdé limity na velikost (viz catalog-photos.js) a dedup přes checksum.
CREATE TABLE IF NOT EXISTS catalog_photos (
  id TEXT PRIMARY KEY,
  target_kind TEXT NOT NULL,
  catalog_area_id TEXT REFERENCES catalog_areas(id) ON DELETE CASCADE,
  catalog_route_id TEXT REFERENCES catalog_routes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  caption TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  byte_size INTEGER NOT NULL,
  thumb_byte_size INTEGER NOT NULL,
  image_data BYTEA NOT NULL,
  thumb_data BYTEA NOT NULL,
  checksum TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible',
  hidden_reason TEXT NOT NULL DEFAULT '',
  hidden_by_admin_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT catalog_photos_target_kind_check
    CHECK (target_kind IN ('area', 'route')),
  CONSTRAINT catalog_photos_status_check
    CHECK (status IN ('visible', 'hidden')),
  CONSTRAINT catalog_photos_target_check CHECK (
    (target_kind = 'area' AND catalog_area_id IS NOT NULL AND catalog_route_id IS NULL)
    OR
    (target_kind = 'route' AND catalog_route_id IS NOT NULL AND catalog_area_id IS NULL)
  )
);

-- JPEG už zkomprimovaný je, takže ať se ho TOAST nesnaží pakovat podruhé.
ALTER TABLE catalog_photos
  ALTER COLUMN image_data SET STORAGE EXTERNAL,
  ALTER COLUMN thumb_data SET STORAGE EXTERNAL;

CREATE INDEX IF NOT EXISTS idx_catalog_photos_area
  ON catalog_photos (catalog_area_id, created_at DESC)
  WHERE catalog_area_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_photos_route
  ON catalog_photos (catalog_route_id, created_at DESC)
  WHERE catalog_route_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_photos_user
  ON catalog_photos (user_id, created_at DESC);

-- Stejná fotka u stejné oblasti/cesty jen jednou, ať se místo neplýtvá.
CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_photos_area_checksum
  ON catalog_photos (catalog_area_id, checksum)
  WHERE catalog_area_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_photos_route_checksum
  ON catalog_photos (catalog_route_id, checksum)
  WHERE catalog_route_id IS NOT NULL AND deleted_at IS NULL;
