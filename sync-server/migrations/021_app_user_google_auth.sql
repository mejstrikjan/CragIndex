-- Google účty nemají heslo, takže password_hash přestává být povinný.
ALTER TABLE app_users
  ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS google_sub TEXT NULL,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL;

-- Jeden Google účet smí patřit jen jednomu uživateli.
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_google_sub
  ON app_users (google_sub)
  WHERE google_sub IS NOT NULL;

-- Účet musí mít aspoň jeden způsob přihlášení.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'app_users_has_credential_check'
  ) THEN
    ALTER TABLE app_users
      ADD CONSTRAINT app_users_has_credential_check
      CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);
  END IF;
END $$;
