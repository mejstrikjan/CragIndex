import { Directory, File, Paths } from 'expo-file-system';
import {
  buildCatalogPhotoUri,
  fetchCatalogAreaOfflineManifest,
  fetchPublicRouteCatalogWithMeta,
  resolveCatalogPhotoBaseUrl,
} from './syncService';
import { upsertCatalogCacheItems } from '../database/catalogCacheRepository';
import {
  deleteOfflineAreaPackage,
  getOfflineAreaPackage,
  getOfflinePhotoUriMap,
  listOfflineAreaPackages,
  listOfflineCatalogPhotos,
  listOfflinePhotoFiles,
  saveOfflineAreaPackage,
  saveOfflineCatalogPhoto,
  saveOfflinePhotoFile,
  type OfflineAreaPackage,
  type OfflinePhotoVariant,
} from '../database/offlinePackageRepository';
import { CatalogPhoto, CatalogPhotoTargetKind } from '../types';

/**
 * Offline balíček oblasti (krok 4 kontextového UI).
 *
 * Jedním klepnutím se předstáhne všechno, co je pod skalami potřeba: data cest
 * z katalogu do lokální cache a fotky oblasti i jejích cest na disk. Pak už
 * appka nepotřebuje signál.
 *
 * Soubory jdou do dokumentů, ne do cache: systém cache maže, když je málo
 * místa, a balíček stažený doma kvůli tomu, že v lese není signál, nemá
 * zmizet ve chvíli, kdy je potřeba.
 */

const OFFLINE_ROOT_DIRNAME = 'offline-areas';
/** Varianty, které se stahují. Náhled i plná fotka, ať je detail použitelný. */
const VARIANTS: OfflinePhotoVariant[] = ['thumb', 'full'];

export type { OfflineAreaPackage } from '../database/offlinePackageRepository';

export interface OfflinePackageEstimate {
  areaId: string;
  areaName: string;
  routeCount: number;
  photoCount: number;
  /** Odhad velikosti ke stažení v bajtech (náhledy i plné fotky). */
  byteSize: number;
}

export interface OfflinePackageProgress {
  /** Co se právě děje, pro popisek v UI. */
  phase: 'routes' | 'photos' | 'done';
  completed: number;
  total: number;
}

export interface OfflinePackageResult {
  areaId: string;
  routeCount: number;
  photoCount: number;
  byteSize: number;
  /** Fotky, které se nepodařilo stáhnout. Balíček kvůli nim neselže. */
  failedPhotoCount: number;
}

/** Kolik by balíček zabral, ještě než se začne stahovat na datech. */
export async function estimateAreaPackage(areaId: string): Promise<OfflinePackageEstimate> {
  const manifest = await fetchCatalogAreaOfflineManifest(areaId);
  return {
    areaId: manifest.area.id,
    areaName: manifest.area.name,
    routeCount: manifest.area.routeCount,
    photoCount: manifest.totals.photoCount,
    byteSize: manifest.totals.fullBytes + manifest.totals.thumbBytes,
  };
}

/**
 * Stáhne (nebo obnoví) balíček oblasti.
 *
 * Data cest jdou do katalogové cache přes inkrementální upsert, aby se
 * nesmazal zbytek cache. Fotky se stahují po jedné; selhání jedné fotky
 * balíček neshodí, jen se spočítá - pod skalami je lepší mít devět fotek
 * z deseti než hlášku o chybě.
 */
export async function downloadAreaPackage(
  areaId: string,
  options: { onProgress?: (progress: OfflinePackageProgress) => void } = {}
): Promise<OfflinePackageResult> {
  const normalizedAreaId = areaId.trim();
  if (!normalizedAreaId) {
    throw new Error('Chybí ID oblasti.');
  }

  const report = options.onProgress ?? (() => undefined);
  report({ phase: 'routes', completed: 0, total: 1 });

  // 1) Data cest z katalogu. Zapisuje se upsertem, který nehýbe kurzorem
  // inkrementálního refreshe - stahuje se jen jedna oblast, takže posunutý
  // kurzor by zahodil nestažené změny z ostatních oblastí.
  const catalog = await fetchPublicRouteCatalogWithMeta({ areaIds: [normalizedAreaId] });
  await upsertCatalogCacheItems(catalog.items);
  report({ phase: 'routes', completed: 1, total: 1 });

  // 2) Fotky oblasti i jejích cest
  const manifest = await fetchCatalogAreaOfflineManifest(normalizedAreaId);
  const baseUrl = await resolveCatalogPhotoBaseUrl();
  const directory = ensureAreaDirectory(normalizedAreaId);

  const totalDownloads = manifest.photos.length * VARIANTS.length;
  let completed = 0;
  let byteSize = 0;
  let failedPhotoCount = 0;

  report({ phase: 'photos', completed, total: totalDownloads });

  for (const photo of manifest.photos) {
    // Metadata se ukládají i když se bajty nepovedou stáhnout - galerie pak
    // offline aspoň ví, že fotka existuje, a popisek dá přečíst.
    await saveOfflineCatalogPhoto({
      areaId: normalizedAreaId,
      targetKind: photo.catalogRouteId ? 'route' : 'area',
      targetId: photo.catalogRouteId || photo.catalogAreaId || normalizedAreaId,
      photo,
    });

    for (const variant of VARIANTS) {
      try {
        const file = await downloadPhotoVariant({
          baseUrl,
          directory,
          photoId: photo.id,
          variant,
        });
        byteSize += file.byteSize;
        await saveOfflinePhotoFile({
          photoId: photo.id,
          variant,
          areaId: normalizedAreaId,
          localUri: file.uri,
          byteSize: file.byteSize,
        });
      } catch (error) {
        failedPhotoCount += 1;
        console.warn(
          `[offline] fotku ${photo.id} (${variant}) se nepodařilo stáhnout:`,
          error instanceof Error ? error.message : 'neznámá chyba'
        );
      } finally {
        completed += 1;
        report({ phase: 'photos', completed, total: totalDownloads });
      }
    }
  }

  await saveOfflineAreaPackage({
    areaId: normalizedAreaId,
    areaName: manifest.area.name,
    routeCount: catalog.items.length || manifest.area.routeCount,
    photoCount: manifest.photos.length,
    byteSize,
  });

  report({ phase: 'done', completed: totalDownloads, total: totalDownloads });

  return {
    areaId: normalizedAreaId,
    routeCount: catalog.items.length || manifest.area.routeCount,
    photoCount: manifest.photos.length,
    byteSize,
    failedPhotoCount,
  };
}

/** Smaže balíček i jeho soubory. Katalogová cache zůstává, patří všem. */
export async function removeAreaPackage(areaId: string): Promise<void> {
  const normalizedAreaId = areaId.trim();
  if (!normalizedAreaId) {
    return;
  }

  // Nejdřív soubory podle evidence (spolehlivé i když se složka přesunula),
  // pak pro jistotu celá složka oblasti.
  const files = await listOfflinePhotoFiles(normalizedAreaId);
  files.forEach((record) => {
    try {
      const file = new File(record.localUri);
      if (file.exists) {
        file.delete();
      }
    } catch (error) {
      console.warn(
        `[offline] soubor ${record.localUri} se nepodařilo smazat:`,
        error instanceof Error ? error.message : 'neznámá chyba'
      );
    }
  });

  try {
    const directory = new Directory(Paths.document, OFFLINE_ROOT_DIRNAME, normalizedAreaId);
    if (directory.exists) {
      directory.delete();
    }
  } catch (error) {
    console.warn(
      '[offline] složku balíčku se nepodařilo smazat:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }

  await deleteOfflineAreaPackage(normalizedAreaId);
}

export async function listAreaPackages(): Promise<OfflineAreaPackage[]> {
  return listOfflineAreaPackages();
}

export async function getAreaPackage(areaId: string): Promise<OfflineAreaPackage | null> {
  return getOfflineAreaPackage(areaId);
}

/**
 * Mapa `photoId|variant` → lokální soubor.
 *
 * Galerie si ji vytáhne jednou a pak u každé fotky jen sáhne do mapy, místo
 * aby se ptala databáze na každý obrázek.
 */
export async function loadOfflinePhotoUriMap(): Promise<Record<string, string>> {
  return getOfflinePhotoUriMap();
}

/**
 * Fotky, které jsou pro daný cíl uložené offline.
 *
 * Galerie to použije jako záložní seznam, když se nepodaří načíst ze serveru.
 */
export async function loadOfflinePhotosForTarget(
  targetKind: CatalogPhotoTargetKind,
  targetId: string
): Promise<CatalogPhoto[]> {
  return listOfflineCatalogPhotos(targetKind, targetId);
}

/** Lokální soubor fotky, nebo `null`, když stažený není. */
export function resolveOfflinePhotoUri(
  map: Record<string, string>,
  photoId: string,
  variant: OfflinePhotoVariant
): string | null {
  return map[`${photoId}|${variant}`] ?? null;
}

/** Volné místo na zařízení, aby šlo před stahováním varovat. */
export function getAvailableDiskSpace(): number | null {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return null;
  }
}

/** Velikost pro UI: `12,4 MB`. */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 kB';
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} kB`;
  }
  const megabytes = bytes / (1024 * 1024);
  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`;
}

function ensureAreaDirectory(areaId: string): Directory {
  const directory = new Directory(Paths.document, OFFLINE_ROOT_DIRNAME, areaId);
  if (!directory.exists) {
    directory.create({ intermediates: true });
  }
  return directory;
}

async function downloadPhotoVariant({
  baseUrl,
  directory,
  photoId,
  variant,
}: {
  baseUrl: string;
  directory: Directory;
  photoId: string;
  variant: OfflinePhotoVariant;
}): Promise<{ uri: string; byteSize: number }> {
  const url = buildCatalogPhotoUri(baseUrl, photoId, variant);
  const target = new File(directory, `${photoId}-${variant}.jpg`);

  // Opakované stažení balíčku má soubor přepsat, ne spadnout na „už existuje".
  if (target.exists) {
    target.delete();
  }

  const file = await File.downloadFileAsync(url, target);
  return { uri: file.uri, byteSize: file.size ?? 0 };
}
