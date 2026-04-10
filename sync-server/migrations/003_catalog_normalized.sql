CREATE TABLE IF NOT EXISTS catalog_areas (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  favorite BOOLEAN NOT NULL DEFAULT FALSE,
  preview_uri TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  synced BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS catalog_crags (
  id TEXT PRIMARY KEY,
  area_id TEXT NOT NULL REFERENCES catalog_areas(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  synced BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_catalog_crags_area_id
  ON catalog_crags (area_id);

CREATE TABLE IF NOT EXISTS catalog_sectors (
  id TEXT PRIMARY KEY,
  area_id TEXT NOT NULL REFERENCES catalog_areas(id) ON DELETE CASCADE,
  crag_id TEXT REFERENCES catalog_crags(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  synced BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_catalog_sectors_area_id
  ON catalog_sectors (area_id);

CREATE INDEX IF NOT EXISTS idx_catalog_sectors_crag_id
  ON catalog_sectors (crag_id);

CREATE TABLE IF NOT EXISTS catalog_routes (
  id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  area_id TEXT NOT NULL REFERENCES catalog_areas(id) ON DELETE CASCADE,
  crag_id TEXT REFERENCES catalog_crags(id) ON DELETE SET NULL,
  sector_id TEXT REFERENCES catalog_sectors(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  grade TEXT NOT NULL DEFAULT '',
  grade_system TEXT NOT NULL DEFAULT '',
  grade_index INTEGER,
  type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rating INTEGER,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  photo_uri TEXT,
  rock_type TEXT NOT NULL DEFAULT '',
  indoor_color TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  uploaded_by_name TEXT NOT NULL DEFAULT '',
  route_date DATE,
  route_status TEXT NOT NULL DEFAULT '',
  favorite BOOLEAN NOT NULL DEFAULT FALSE,
  last_ascent_date DATE,
  ascent_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  synced BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_catalog_routes_updated_at
  ON catalog_routes (updated_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_catalog_routes_area_id
  ON catalog_routes (area_id);

CREATE INDEX IF NOT EXISTS idx_catalog_routes_crag_id
  ON catalog_routes (crag_id);

CREATE INDEX IF NOT EXISTS idx_catalog_routes_sector_id
  ON catalog_routes (sector_id);
