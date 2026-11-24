-- Fotky u návrhů čekajících na schválení.
--
-- Dřív se fotka nahrávala jen tehdy, když šla cesta do katalogu rovnou
-- (ověřený publisher). Neověřenému uživateli vznikl návrh do fronty a fotka
-- se nenahrála nikdy - ani při zveřejnění, ani při schválení moderátorem,
-- protože v uloženém payloadu návrhu je lokální `photo_uri` vynulované.
-- Výsledek: katalog měl 109 cest a nula fotek.
--
-- Fotka se proto nahraje hned při vzniku návrhu a naváže se na něj. Při
-- schválení se jen přepojí na vzniklou katalogovou cestu (`target_kind` se
-- změní na 'route'), takže bajty se nikam nekopírují.

ALTER TABLE catalog_photos
  ADD COLUMN IF NOT EXISTS submission_id TEXT NULL
    REFERENCES pending_catalog_submissions(id) ON DELETE CASCADE;

ALTER TABLE catalog_photos
  DROP CONSTRAINT IF EXISTS catalog_photos_target_kind_check;

ALTER TABLE catalog_photos
  ADD CONSTRAINT catalog_photos_target_kind_check
    CHECK (target_kind IN ('area', 'route', 'submission'));

ALTER TABLE catalog_photos
  DROP CONSTRAINT IF EXISTS catalog_photos_target_check;

ALTER TABLE catalog_photos
  ADD CONSTRAINT catalog_photos_target_check CHECK (
    (target_kind = 'area'
      AND catalog_area_id IS NOT NULL AND catalog_route_id IS NULL AND submission_id IS NULL)
    OR
    (target_kind = 'route'
      AND catalog_route_id IS NOT NULL AND catalog_area_id IS NULL AND submission_id IS NULL)
    OR
    (target_kind = 'submission'
      AND submission_id IS NOT NULL AND catalog_area_id IS NULL AND catalog_route_id IS NULL)
  );

CREATE INDEX IF NOT EXISTS idx_catalog_photos_submission
  ON catalog_photos (submission_id, created_at DESC)
  WHERE submission_id IS NOT NULL AND deleted_at IS NULL;
