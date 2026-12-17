-- Oblasti zveřejněné samostatně, bez cesty.
--
-- Dřív řádek v `catalog_areas` vznikal jen jako vedlejší produkt zveřejnění
-- cesty a po smazání poslední cesty se zase uklidil. Nově se oblast zveřejní
-- hned při založení v aplikaci, i prázdná.
--
-- Sloupec říká, kdo oblast takhle založil. Podle něj úklid sirotků pozná, že
-- prázdná oblast není zbytek po smazané cestě, a nechá ji být. Smazat ji může
-- jen ten, kdo ji založil, a jen dokud v ní nic není.

ALTER TABLE catalog_areas
  ADD COLUMN IF NOT EXISTS created_by_user_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_areas_created_by
  ON catalog_areas (created_by_user_id, created_at)
  WHERE created_by_user_id IS NOT NULL;
