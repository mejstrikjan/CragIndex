-- Přátelé a propojené session.
--
-- Deník byl dosud čistě soukromý: záznamy v `sync_records` vidí jen jejich
-- vlastník. Tady vzniká první místo, kde se část deníku ukáže někomu
-- dalšímu, a proto je to postavené na třech pravidlech:
--
--   1. Přátelství vzniká jen kódem, který si lidé předají osobně (opsáním
--      nebo QR). Uživatelé se nedají vyhledat ani procházet.
--   2. Samo přátelství nic nesdílí. Výstupy uvidí přítel až u session,
--      kterou s ním vlastník výslovně propojil.
--   3. Každý má dál svoji vlastní session. Propojení je jen společná
--      skupina, do které účastníci svou session přihlásí; nikdo nezapisuje
--      do cizího deníku.

-- Osobní kód pro přidání. Dá se kdykoli vyměnit, starý tím přestane platit.
CREATE TABLE IF NOT EXISTS app_user_friend_codes (
  user_id TEXT PRIMARY KEY REFERENCES app_users(user_id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Přátelství je symetrické, takže se ukládá jednou: user_a < user_b.
CREATE TABLE IF NOT EXISTS app_user_friendships (
  user_a TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_a, user_b),
  CONSTRAINT app_user_friendships_order_check CHECK (user_a < user_b)
);

CREATE INDEX IF NOT EXISTS idx_app_user_friendships_user_b
  ON app_user_friendships (user_b);

-- Blokace je jednosměrná. Zablokovaný se nedozví, že je zablokovaný:
-- přidání kódem mu skončí stejnou hláškou jako neexistující kód.
CREATE TABLE IF NOT EXISTS app_user_blocks (
  blocker_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_app_user_blocks_blocked
  ON app_user_blocks (blocked_id);

-- Skupina propojených session. Sama nenese žádná data z deníku.
CREATE TABLE IF NOT EXISTS linked_session_groups (
  id TEXT PRIMARY KEY,
  created_by TEXT NULL REFERENCES app_users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Účast ve skupině. `invited` = pozvánka čeká, `joined` = uživatel přihlásil
-- svoji session. `session_id` ukazuje do jeho vlastních `sync_records`;
-- cizí klíč tam být nemůže, protože session se na server dostane až
-- synchronizací, která pod skálou klidně proběhne o hodiny později.
CREATE TABLE IF NOT EXISTS linked_session_members (
  group_id TEXT NOT NULL REFERENCES linked_session_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(user_id) ON DELETE CASCADE,
  session_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'invited',
  invited_by TEXT NULL REFERENCES app_users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  joined_at TIMESTAMPTZ NULL,
  PRIMARY KEY (group_id, user_id),
  CONSTRAINT linked_session_members_status_check
    CHECK (status IN ('invited', 'joined')),
  CONSTRAINT linked_session_members_joined_session_check
    CHECK (status <> 'joined' OR session_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_linked_session_members_user
  ON linked_session_members (user_id, status, created_at DESC);

-- Jednu session jde přihlásit jen do jedné skupiny.
CREATE UNIQUE INDEX IF NOT EXISTS idx_linked_session_members_session
  ON linked_session_members (user_id, session_id)
  WHERE session_id IS NOT NULL;

-- Dva nové typy do schránky: někdo si mě přidal, někdo mě zve do session.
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
      'maintenance',
      'friend_added',
      'session_invite'
    )
  );
