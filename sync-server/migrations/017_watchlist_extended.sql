-- Extended watchlist supporting areas, crags, sectors, and routes

CREATE TABLE watchlist_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  CONSTRAINT watchlist_items_entity_type_check CHECK (
    entity_type IN ('area', 'crag', 'sector', 'route')
  ),
  CONSTRAINT watchlist_items_unique UNIQUE (user_id, entity_type, entity_id)
);

CREATE INDEX idx_watchlist_items_user_id ON watchlist_items (user_id);
CREATE INDEX idx_watchlist_items_entity ON watchlist_items (entity_type, entity_id);

-- Migrate existing watched areas to new table
INSERT INTO watchlist_items (id, user_id, entity_type, entity_id, created_at)
SELECT
  'wl-' || user_id || '-area-' || area_id,
  user_id,
  'area',
  area_id,
  created_at
FROM app_user_watched_areas
ON CONFLICT DO NOTHING;
