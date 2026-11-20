import { getDatabase } from './database';
import { PublicRouteBundle } from '../types';

const CACHE_META_LAST_FULL_SYNC = 'last_full_sync';
const CACHE_META_LAST_UPDATED_AT = 'last_updated_at';
const CACHE_STALE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minut

interface CachedCatalogEntry {
  id: string;
  bundle_json: string;
  area_id: string | null;
  area_name: string | null;
  route_name: string;
  route_updated_at: string | null;
  cached_at: string;
}

export async function getCachedCatalogItems(): Promise<PublicRouteBundle[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CachedCatalogEntry>(
    `SELECT id, bundle_json FROM catalog_cache ORDER BY area_name, route_name`
  );

  return rows.map((row) => {
    try {
      return JSON.parse(row.bundle_json) as PublicRouteBundle;
    } catch {
      return null;
    }
  }).filter((item): item is PublicRouteBundle => item !== null);
}

export async function getCachedCatalogItemsByAreaIds(areaIds: string[]): Promise<PublicRouteBundle[]> {
  if (areaIds.length === 0) {
    return [];
  }

  const db = await getDatabase();
  const placeholders = areaIds.map(() => '?').join(',');
  const rows = await db.getAllAsync<CachedCatalogEntry>(
    `SELECT id, bundle_json FROM catalog_cache WHERE area_id IN (${placeholders}) ORDER BY area_name, route_name`,
    areaIds
  );

  return rows.map((row) => {
    try {
      return JSON.parse(row.bundle_json) as PublicRouteBundle;
    } catch {
      return null;
    }
  }).filter((item): item is PublicRouteBundle => item !== null);
}

export async function saveCatalogItemsToCache(items: PublicRouteBundle[]): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const db = await getDatabase();
  const now = new Date().toISOString();

  const currentIds = new Set(items.map((item) => item.id));
  const existingRows = await db.getAllAsync<{ id: string }>(`SELECT id FROM catalog_cache`);
  const existingIds = new Set(existingRows.map((row) => row.id));

  const toDelete = [...existingIds].filter((id) => !currentIds.has(id));
  if (toDelete.length > 0) {
    const deletePlaceholders = toDelete.map(() => '?').join(',');
    await db.runAsync(`DELETE FROM catalog_cache WHERE id IN (${deletePlaceholders})`, toDelete);
  }

  for (const item of items) {
    const bundleJson = JSON.stringify(item);
    const areaId = item.area?.id ?? null;
    const areaName = item.area?.name ?? null;
    const routeName = item.route?.name ?? '';
    const routeUpdatedAt = item.route?.updated_at ?? null;

    await db.runAsync(
      `INSERT INTO catalog_cache (id, bundle_json, area_id, area_name, route_name, route_updated_at, cached_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         bundle_json = excluded.bundle_json,
         area_id = excluded.area_id,
         area_name = excluded.area_name,
         route_name = excluded.route_name,
         route_updated_at = excluded.route_updated_at,
         cached_at = excluded.cached_at`,
      [item.id, bundleJson, areaId, areaName, routeName, routeUpdatedAt, now]
    );
  }

  await setCacheMeta(CACHE_META_LAST_FULL_SYNC, now);

  const latestUpdatedAt = items.reduce((latest, item) => {
    const itemUpdated = item.route?.updated_at;
    if (!itemUpdated) return latest;
    if (!latest) return itemUpdated;
    return itemUpdated > latest ? itemUpdated : latest;
  }, null as string | null);

  if (latestUpdatedAt) {
    await setCacheMeta(CACHE_META_LAST_UPDATED_AT, latestUpdatedAt);
  }
}

export async function updateCatalogCacheWithChanges(
  added: PublicRouteBundle[],
  updated: PublicRouteBundle[],
  deletedIds: string[]
): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();

  if (deletedIds.length > 0) {
    const placeholders = deletedIds.map(() => '?').join(',');
    await db.runAsync(`DELETE FROM catalog_cache WHERE id IN (${placeholders})`, deletedIds);
  }

  const toUpsert = [...added, ...updated];
  for (const item of toUpsert) {
    const bundleJson = JSON.stringify(item);
    const areaId = item.area?.id ?? null;
    const areaName = item.area?.name ?? null;
    const routeName = item.route?.name ?? '';
    const routeUpdatedAt = item.route?.updated_at ?? null;

    await db.runAsync(
      `INSERT INTO catalog_cache (id, bundle_json, area_id, area_name, route_name, route_updated_at, cached_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         bundle_json = excluded.bundle_json,
         area_id = excluded.area_id,
         area_name = excluded.area_name,
         route_name = excluded.route_name,
         route_updated_at = excluded.route_updated_at,
         cached_at = excluded.cached_at`,
      [item.id, bundleJson, areaId, areaName, routeName, routeUpdatedAt, now]
    );
  }

  const latestUpdatedAt = toUpsert.reduce((latest, item) => {
    const itemUpdated = item.route?.updated_at;
    if (!itemUpdated) return latest;
    if (!latest) return itemUpdated;
    return itemUpdated > latest ? itemUpdated : latest;
  }, null as string | null);

  if (latestUpdatedAt) {
    const currentLatest = await getCacheMeta(CACHE_META_LAST_UPDATED_AT);
    if (!currentLatest || latestUpdatedAt > currentLatest) {
      await setCacheMeta(CACHE_META_LAST_UPDATED_AT, latestUpdatedAt);
    }
  }
}

/**
 * Vloží nebo přepíše položky cache, ale **nehýbe** s kurzorem
 * `last_updated_at`.
 *
 * Používá to offline balíček, který stahuje jen jednu oblast. Kdyby posunul
 * globální kurzor, další inkrementální refresh katalogu by přeskočil změny
 * v ostatních oblastech, které jsou starší než nejnovější cesta z balíčku -
 * a ty by se do cache už nikdy nedostaly.
 */
export async function upsertCatalogCacheItems(items: PublicRouteBundle[]): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const db = await getDatabase();
  const now = new Date().toISOString();

  for (const item of items) {
    await db.runAsync(
      `INSERT INTO catalog_cache (id, bundle_json, area_id, area_name, route_name, route_updated_at, cached_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         bundle_json = excluded.bundle_json,
         area_id = excluded.area_id,
         area_name = excluded.area_name,
         route_name = excluded.route_name,
         route_updated_at = excluded.route_updated_at,
         cached_at = excluded.cached_at`,
      [
        item.id,
        JSON.stringify(item),
        item.area?.id ?? null,
        item.area?.name ?? null,
        item.route?.name ?? '',
        item.route?.updated_at ?? null,
        now,
      ]
    );
  }
}

export async function getCatalogCacheStats(): Promise<{
  count: number;
  lastFullSync: string | null;
  lastUpdatedAt: string | null;
  isStale: boolean;
}> {
  const db = await getDatabase();
  const countRow = await db.getFirstAsync<{ count: number }>(`SELECT COUNT(*) as count FROM catalog_cache`);
  const count = countRow?.count ?? 0;

  const lastFullSync = await getCacheMeta(CACHE_META_LAST_FULL_SYNC);
  const lastUpdatedAt = await getCacheMeta(CACHE_META_LAST_UPDATED_AT);

  let isStale = true;
  if (lastFullSync) {
    const lastSyncTime = new Date(lastFullSync).getTime();
    isStale = Date.now() - lastSyncTime > CACHE_STALE_THRESHOLD_MS;
  }

  return { count, lastFullSync, lastUpdatedAt, isStale };
}

export async function clearCatalogCache(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`DELETE FROM catalog_cache`);
  await db.runAsync(`DELETE FROM catalog_cache_meta`);
}

async function getCacheMeta(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM catalog_cache_meta WHERE key = ?`,
    [key]
  );
  return row?.value ?? null;
}

async function setCacheMeta(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO catalog_cache_meta (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
}
