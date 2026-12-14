import { getDatabase } from './database';
import { Sector } from '../types';
import {
  ROUTE_ASCENT_STATS_JOIN,
  ROUTE_IN_AREA_PREDICATE,
  routeInAreaParams,
} from './routeRepository';
import { queueDeletions, touchForSync } from './syncDeletions';

const SECTOR_COLUMNS = `sectors.id, sectors.name, sectors.crag_id, sectors.area_id,
  sectors.latitude, sectors.longitude, sectors.created_at, sectors.updated_at, sectors.synced`;

const WITHOUT_SECTOR_NAME = 'Bez sektoru';

/**
 * Porovnání stejné jako SQLite `COLLATE NOCASE`: velikost písmen se ignoruje
 * jen u ASCII, zbytek jde podle kódů znaků.
 */
function compareNoCase(a: string, b: string): number {
  const left = a.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const right = b.replace(/[A-Z]/g, (c) => c.toLowerCase());
  return left < right ? -1 : left > right ? 1 : 0;
}

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function getAllSectors(): Promise<Sector[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM sectors ORDER BY name ASC');
  return rows.map(mapRow);
}

export async function getSectorsByCrag(cragId: string): Promise<Sector[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM sectors WHERE crag_id = ? ORDER BY name ASC',
    [cragId]
  );
  return rows.map(mapRow);
}

// Vrací pouze sektory zavěšené přímo pod oblastí (bez skály). Sektory pod
// skálami oblasti tu nejsou - pro úplný výčet je getSectorsInArea.
export async function getSectorsByArea(areaId: string): Promise<Sector[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM sectors WHERE area_id = ? AND crag_id IS NULL ORDER BY name ASC',
    [areaId]
  );
  return rows.map(mapRow);
}

/**
 * Všechny sektory oblasti: přímo pod oblastí i pod kteroukoli její skálou.
 *
 * Sektory pod skálou nemají vyplněné `area_id` (rodič je buď skála, nebo
 * oblast, ne obojí), takže samotné `area_id = ?` by je minulo - proto druhá
 * větev přes skály oblasti.
 */
export async function getSectorsInArea(areaId: string): Promise<Sector[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT ${SECTOR_COLUMNS}
       FROM sectors
      WHERE sectors.area_id = ?
         OR sectors.crag_id IN (SELECT crags.id FROM crags WHERE crags.area_id = ?)
      ORDER BY sectors.name COLLATE NOCASE ASC`,
    [areaId, areaId]
  );
  return rows.map(mapRow);
}

/** Řádek rozcestníku oblasti: jeden sektor (nebo bucket „Bez sektoru") s počty cest. */
export interface SectorOverviewEntry {
  sectorId: string | null;   // null = bucket "Bez sektoru"
  sectorName: string;        // u bucketu "Bez sektoru"
  cragId: string | null;
  cragName: string | null;   // pro popisek "Sektor · Skála", sektory se jmenují stejně
  routeCount: number;
  climbedCount: number;      // počet cest s alespoň jedním výstupem
}

/**
 * Přehled sektorů oblasti pro rozcestník: počet cest a kolik z nich je vylezených.
 *
 * Počty se berou jedním GROUP BY nad cestami oblasti (ROUTE_IN_AREA_PREDICATE),
 * ne dotazem na každý sektor. Takový dotaz ale nevidí sektory bez cest, proto
 * se výsledek doplní o prázdné sektory z getSectorsInArea - lezec má vidět
 * i prázdný sektor, aby do něj mohl založit první cestu.
 *
 * Bucket „Bez sektoru" (`sectorId = null`) je vždy poslední a při nule cest
 * se vynechá úplně. Skála se u něj neuvádí, cesty v něm můžou být z různých.
 */
export async function getSectorOverviewForArea(areaId: string): Promise<SectorOverviewEntry[]> {
  const db = await getDatabase();

  // Skála se bere ze sektoru, a když ji sektor nemá, z cesty. U sektoru přímo
  // pod oblastí můžou cesty ukazovat na různé skály - popisek se pak raději
  // nevyplní, než aby se náhodně vybrala jedna z nich.
  const rows = await db.getAllAsync<{
    sector_id: string | null;
    sector_name: string | null;
    crag_id: string | null;
    crag_name: string | null;
    route_count: number;
    climbed_count: number;
  }>(
    `SELECT sectors.id AS sector_id,
            sectors.name AS sector_name,
            CASE WHEN sectors.id IS NOT NULL AND COUNT(DISTINCT crags.id) = 1 THEN MIN(crags.id) END AS crag_id,
            CASE WHEN sectors.id IS NOT NULL AND COUNT(DISTINCT crags.id) = 1 THEN MIN(crags.name) END AS crag_name,
            COUNT(*) AS route_count,
            COALESCE(SUM(CASE WHEN COALESCE(route_stats.ascent_count, 0) > 0 THEN 1 ELSE 0 END), 0) AS climbed_count
       FROM routes
       LEFT JOIN sectors ON sectors.id = routes.sector_id
       LEFT JOIN crags ON crags.id = COALESCE(sectors.crag_id, routes.crag_id)
       ${ROUTE_ASCENT_STATS_JOIN}
      WHERE ${ROUTE_IN_AREA_PREDICATE}
      GROUP BY sectors.id`,
    routeInAreaParams(areaId)
  );

  const entries: SectorOverviewEntry[] = [];
  let withoutSector: SectorOverviewEntry | null = null;
  const seenSectorIds = new Set<string>();

  for (const row of rows) {
    const entry: SectorOverviewEntry = {
      sectorId: row.sector_id,
      sectorName: row.sector_id ? row.sector_name ?? '' : WITHOUT_SECTOR_NAME,
      cragId: row.crag_id ?? null,
      cragName: row.crag_name ?? null,
      routeCount: row.route_count ?? 0,
      climbedCount: row.climbed_count ?? 0,
    };
    if (row.sector_id) {
      seenSectorIds.add(row.sector_id);
      entries.push(entry);
    } else {
      withoutSector = entry;
    }
  }

  const emptySectors = (await getSectorsInArea(areaId)).filter((sector) => !seenSectorIds.has(sector.id));
  if (emptySectors.length > 0) {
    // Prázdný sektor nemá cestu, ze které by se dala odvodit skála, takže
    // jméno skály se dohledá zvlášť - jedním dotazem pro celou oblast.
    const cragRows = await db.getAllAsync<{ id: string; name: string }>(
      'SELECT crags.id, crags.name FROM crags WHERE crags.area_id = ?',
      [areaId]
    );
    const cragNames = new Map(cragRows.map((crag) => [crag.id, crag.name]));
    for (const sector of emptySectors) {
      entries.push({
        sectorId: sector.id,
        sectorName: sector.name,
        cragId: sector.crag_id,
        cragName: sector.crag_id ? cragNames.get(sector.crag_id) ?? null : null,
        routeCount: 0,
        climbedCount: 0,
      });
    }
  }

  // Řadí se až tady, protože prázdné sektory přibyly mimo SQL. Porovnání
  // napodobuje COLLATE NOCASE, aby pořadí sedělo s ostatními seznamy sektorů.
  entries.sort(
    (a, b) =>
      compareNoCase(a.sectorName, b.sectorName) ||
      compareNoCase(a.cragName ?? '', b.cragName ?? '')
  );

  if (withoutSector && withoutSector.routeCount > 0) {
    entries.push(withoutSector);
  }
  return entries;
}

export async function getSectorById(id: string): Promise<Sector | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>('SELECT * FROM sectors WHERE id = ?', [id]);
  return row ? mapRow(row) : null;
}

export async function insertSector(sector: { name: string; crag_id?: string | null; area_id?: string | null }): Promise<string> {
  const db = await getDatabase();
  const id = generateId();
  const now = new Date().toISOString();
  await db.runAsync(
    'INSERT INTO sectors (id, name, crag_id, area_id, latitude, longitude, created_at, updated_at, synced) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, 0)',
    [id, sector.name, sector.crag_id ?? null, sector.area_id ?? null, now, now]
  );
  return id;
}

export async function deleteSector(id: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await touchForSync(db, 'routes', 'sector_id = ?', [id]);
    await queueDeletions(db, 'sectors', 'id = ?', [id]);
    await db.runAsync('DELETE FROM sectors WHERE id = ?', [id]);
  });
}

function mapRow(row: any): Sector {
  return {
    id: row.id,
    name: row.name,
    crag_id: row.crag_id,
    area_id: row.area_id,
    latitude: row.latitude,
    longitude: row.longitude,
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
    synced: row.synced === 1,
  };
}
