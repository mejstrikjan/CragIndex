-- O6: lehká komunitní validace veřejných tras.
--
-- Jedna reakce = jeden (cesta, uživatel, signál). Uživatel tedy může u cesty
-- zároveň potvrdit existenci a rozporovat obtížnost, ale u jednoho signálu má
-- vždy jen jeden aktuální hlas.

CREATE TABLE IF NOT EXISTS catalog_route_validations (
  catalog_route_id TEXT NOT NULL REFERENCES catalog_routes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  signal TEXT NOT NULL,
  verdict TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (catalog_route_id, user_id, signal),
  CONSTRAINT catalog_route_validations_signal_check
    CHECK (signal IN ('existence', 'grade', 'location')),
  CONSTRAINT catalog_route_validations_verdict_check
    CHECK (verdict IN ('confirm', 'dispute'))
);

CREATE INDEX IF NOT EXISTS idx_catalog_route_validations_route
  ON catalog_route_validations (catalog_route_id, signal, verdict);

CREATE INDEX IF NOT EXISTS idx_catalog_route_validations_user
  ON catalog_route_validations (user_id, updated_at DESC);
