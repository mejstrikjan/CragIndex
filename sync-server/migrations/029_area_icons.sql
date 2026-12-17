-- Ikony lezeckých oblastí.
--
-- Ikona oblasti byla v telefonu uložená jen jako cesta k místnímu souboru
-- (`areas.preview_uri`). Synchronizace posílala ten text, ne obrázek, takže po
-- přeinstalování nebo na druhém zařízení ikona chyběla, a při zveřejnění do
-- katalogu se místní adresa zahazovala úplně.
--
-- Ikony jsou veřejné od nahrání a leží ve stejné tabulce jako ostatní fotky:
-- stejné limity velikosti, stejná adresa pro stažení, stejné skrývání
-- moderátorem. Na katalogovou oblast se cizím klíčem navázat nedají, protože
-- oblast, ze které ještě nikdo nic nezveřejnil, v `catalog_areas` řádek nemá.
-- Drží se proto jen ID oblasti z aplikace; po zveřejnění je stejné jako ID
-- v katalogu.

ALTER TABLE catalog_photos
  ADD COLUMN IF NOT EXISTS icon_area_id TEXT NULL;

ALTER TABLE catalog_photos
  DROP CONSTRAINT IF EXISTS catalog_photos_target_kind_check;

ALTER TABLE catalog_photos
  ADD CONSTRAINT catalog_photos_target_kind_check
    CHECK (target_kind IN ('area', 'route', 'submission', 'area_icon'));

ALTER TABLE catalog_photos
  DROP CONSTRAINT IF EXISTS catalog_photos_target_check;

ALTER TABLE catalog_photos
  ADD CONSTRAINT catalog_photos_target_check CHECK (
    (target_kind = 'area'
      AND catalog_area_id IS NOT NULL AND catalog_route_id IS NULL
      AND submission_id IS NULL AND icon_area_id IS NULL)
    OR
    (target_kind = 'route'
      AND catalog_route_id IS NOT NULL AND catalog_area_id IS NULL
      AND submission_id IS NULL AND icon_area_id IS NULL)
    OR
    (target_kind = 'submission'
      AND submission_id IS NOT NULL AND catalog_area_id IS NULL
      AND catalog_route_id IS NULL AND icon_area_id IS NULL)
    OR
    (target_kind = 'area_icon'
      AND icon_area_id IS NOT NULL AND catalog_area_id IS NULL
      AND catalog_route_id IS NULL AND submission_id IS NULL)
  );

-- Jedna platná ikona na uživatele a oblast. Nová nahradí starou.
CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_photos_area_icon
  ON catalog_photos (user_id, icon_area_id)
  WHERE icon_area_id IS NOT NULL AND deleted_at IS NULL;
