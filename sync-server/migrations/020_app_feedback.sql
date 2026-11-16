-- Zpětná vazba a hlášení chyb z aplikace.
--
-- Posílá ji tlačítko v nastavení. Jde to i bez přihlášení — kdo narazí na
-- chybu, nemá nejdřív zakládat účet — takže `user_id` je nepovinné. Diagnostika
-- (verze, platforma, model) se připojuje automaticky, protože bez ní je
-- hlášení chyby většinou nepoužitelné.
CREATE TABLE IF NOT EXISTS app_feedback (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'bug',
  message TEXT NOT NULL,
  -- Nepovinný kontakt na odpověď. Při smazání účtu se maže (viz user-auth.js).
  contact_email TEXT NOT NULL DEFAULT '',
  -- SET NULL, ať hlášení přežije smazání účtu, ale už anonymní.
  user_id TEXT NULL REFERENCES app_users(user_id) ON DELETE SET NULL,
  -- Jméno se ukládá zvlášť, aby zůstalo čitelné i po odpojení účtu.
  username TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  os_version TEXT NOT NULL DEFAULT '',
  device_model TEXT NOT NULL DEFAULT '',
  /** Odkud to uživatel poslal, pokud to appka přiloží. */
  app_screen TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  admin_note TEXT NOT NULL DEFAULT '',
  resolved_at TIMESTAMPTZ NULL,
  resolved_by_admin_id TEXT NULL REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT app_feedback_kind_check
    CHECK (kind IN ('bug', 'idea', 'other')),
  CONSTRAINT app_feedback_status_check
    CHECK (status IN ('new', 'triaged', 'resolved', 'rejected'))
);

CREATE INDEX IF NOT EXISTS idx_app_feedback_status
  ON app_feedback (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_feedback_created_at
  ON app_feedback (created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_app_feedback_user_id
  ON app_feedback (user_id, created_at DESC);
