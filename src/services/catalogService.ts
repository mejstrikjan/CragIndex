import {
  getCachedCatalogItems,
  getCachedCatalogItemsByAreaIds,
  saveCatalogItemsToCache,
  updateCatalogCacheWithChanges,
  getCatalogCacheStats,
  clearCatalogCache,
} from '../database/catalogCacheRepository';
import {
  fetchPublicRouteCatalogWithMeta,
  fetchPublicCatalogAreas,
  fetchWatchedCatalogAreaIds,
  PublicCatalogFilters,
  CatalogFetchResult,
} from './syncService';
import { getSyncAccount } from '../database/syncRepository';
import { PublicRouteBundle, PublicCatalogAreaSummary } from '../types';

export interface CatalogLoadResult {
  items: PublicRouteBundle[];
  fromCache: boolean;
  isRefreshing: boolean;
  cacheStats: {
    count: number;
    lastFullSync: string | null;
    isStale: boolean;
  };
}

export interface CatalogRefreshResult {
  items: PublicRouteBundle[];
  added: number;
  updated: number;
  deleted: number;
  wasIncremental: boolean;
}

type CatalogRefreshListener = (result: CatalogRefreshResult) => void;

let refreshListeners: CatalogRefreshListener[] = [];
let isRefreshing = false;

export function addCatalogRefreshListener(listener: CatalogRefreshListener): () => void {
  refreshListeners.push(listener);
  return () => {
    refreshListeners = refreshListeners.filter((l) => l !== listener);
  };
}

function notifyRefreshListeners(result: CatalogRefreshResult) {
  refreshListeners.forEach((listener) => {
    try {
      listener(result);
    } catch (e) {
      console.warn('Catalog refresh listener error:', e);
    }
  });
}

export async function loadCatalogWithCache(
  filters: PublicCatalogFilters,
  watchedAreaIds: string[]
): Promise<CatalogLoadResult> {
  const cacheStats = await getCatalogCacheStats();

  let cachedItems: PublicRouteBundle[] = [];
  const hasActiveFilters = !!(
    filters.queryText?.trim() ||
    filters.type ||
    filters.gradeSystem ||
    filters.hasDescription ||
    filters.minGradeIndex !== undefined ||
    filters.maxGradeIndex !== undefined
  );

  if (!hasActiveFilters) {
    if (filters.scope === 'watchlist' && watchedAreaIds.length > 0) {
      cachedItems = await getCachedCatalogItemsByAreaIds(watchedAreaIds);
    } else {
      cachedItems = await getCachedCatalogItems();
    }
  }

  const hasCache = cachedItems.length > 0;

  if (hasCache && !cacheStats.isStale) {
    return {
      items: cachedItems,
      fromCache: true,
      isRefreshing: false,
      cacheStats,
    };
  }

  if (hasCache) {
    void refreshCatalogInBackground(filters, cacheStats.lastUpdatedAt);
    
    return {
      items: cachedItems,
      fromCache: true,
      isRefreshing: true,
      cacheStats,
    };
  }

  const result = await fetchPublicRouteCatalogWithMeta(filters);
  await saveCatalogItemsToCache(result.items);
  
  const updatedStats = await getCatalogCacheStats();
  
  return {
    items: result.items,
    fromCache: false,
    isRefreshing: false,
    cacheStats: updatedStats,
  };
}

export async function refreshCatalog(
  filters: PublicCatalogFilters,
  forceFullRefresh = false
): Promise<CatalogRefreshResult> {
  const cacheStats = await getCatalogCacheStats();
  const updatedSince = forceFullRefresh ? null : cacheStats.lastUpdatedAt;

  const result = await fetchPublicRouteCatalogWithMeta(filters, updatedSince);

  if (result.isIncremental && (result.items.length > 0 || result.deletedIds.length > 0)) {
    const existingItems = await getCachedCatalogItems();
    const existingIds = new Set(existingItems.map((item) => item.id));

    const added = result.items.filter((item) => !existingIds.has(item.id));
    const updated = result.items.filter((item) => existingIds.has(item.id));

    await updateCatalogCacheWithChanges(added, updated, result.deletedIds);

    const refreshResult: CatalogRefreshResult = {
      items: await getCachedCatalogItems(),
      added: added.length,
      updated: updated.length,
      deleted: result.deletedIds.length,
      wasIncremental: true,
    };

    notifyRefreshListeners(refreshResult);
    return refreshResult;
  }

  if (!result.isIncremental) {
    await saveCatalogItemsToCache(result.items);
  }

  const refreshResult: CatalogRefreshResult = {
    items: result.items,
    added: result.items.length,
    updated: 0,
    deleted: 0,
    wasIncremental: false,
  };

  notifyRefreshListeners(refreshResult);
  return refreshResult;
}

async function refreshCatalogInBackground(
  filters: PublicCatalogFilters,
  lastUpdatedAt: string | null
): Promise<void> {
  if (isRefreshing) {
    return;
  }

  isRefreshing = true;
  try {
    await refreshCatalog(filters, !lastUpdatedAt);
  } catch (error) {
    console.warn('Background catalog refresh failed:', error);
  } finally {
    isRefreshing = false;
  }
}

export async function loadCatalogMetadata(): Promise<{
  areas: PublicCatalogAreaSummary[];
  watchedAreaIds: string[];
  serverUrl: string;
  isAuthenticated: boolean;
}> {
  const [account, catalogAreas] = await Promise.all([
    getSyncAccount(),
    fetchPublicCatalogAreas(),
  ]);

  const watchedAreaIds = account.isAuthenticated
    ? await fetchWatchedCatalogAreaIds()
    : [];

  return {
    areas: catalogAreas,
    watchedAreaIds,
    serverUrl: account.config.server_url,
    isAuthenticated: account.isAuthenticated,
  };
}

export async function getCatalogCacheInfo(): Promise<{
  count: number;
  lastFullSync: string | null;
  lastUpdatedAt: string | null;
  isStale: boolean;
}> {
  return getCatalogCacheStats();
}

export async function clearCatalog(): Promise<void> {
  await clearCatalogCache();
}

export function getIsRefreshing(): boolean {
  return isRefreshing;
}
