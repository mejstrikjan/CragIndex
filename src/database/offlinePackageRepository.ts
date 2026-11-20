import { getDatabase } from './database';
import { CatalogPhoto, CatalogPhotoTargetKind } from '../types';

/**
 * Manifest offline balíčků oblastí (krok 4 kontextového UI).
 *
 * V databázi je jen evidence - co je stažené, kolik to má bajtů a kde leží
 * soubory. Samotné obrázky jsou na disku, aby se SQLite nenafoukla
 * o megabajty.
 */

export type OfflinePhotoVariant = 'thumb' | 'full';

export interface OfflineAreaPackage {
  areaId: string;
  areaName: string;
  routeCount: number;
  photoCount: number;
  byteSize: number;
  downloadedAt: string;
  updatedAt: string;
}

export interface OfflinePhotoFile {
  photoId: string;
  variant: OfflinePhotoVariant;
  areaId: string;
  localUri: string;
  byteSize: number;
}

export async function listOfflineAreaPackages(): Promise<OfflineAreaPackage[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM offline_area_packages ORDER BY area_name COLLATE NOCASE ASC'
  );
  return rows.map(mapPackageRow);
}

export async function getOfflineAreaPackage(areaId: string): Promise<OfflineAreaPackage | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    'SELECT * FROM offline_area_packages WHERE area_id = ?',
    [areaId]
  );
  return row ? mapPackageRow(row) : null;
}

export async function saveOfflineAreaPackage(input: {
  areaId: string;
  areaName: string;
  routeCount: number;
  photoCount: number;
  byteSize: number;
}): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO offline_area_packages
       (area_id, area_name, route_count, photo_count, byte_size, downloaded_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(area_id) DO UPDATE SET
       area_name = excluded.area_name,
       route_count = excluded.route_count,
       photo_count = excluded.photo_count,
       byte_size = excluded.byte_size,
       updated_at = excluded.updated_at`,
    [
      input.areaId,
      input.areaName,
      input.routeCount,
      input.photoCount,
      input.byteSize,
      now,
      now,
    ]
  );
}

export async function deleteOfflineAreaPackage(areaId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM offline_photo_files WHERE area_id = ?', [areaId]);
  await db.runAsync('DELETE FROM offline_catalog_photos WHERE area_id = ?', [areaId]);
  await db.runAsync('DELETE FROM offline_area_packages WHERE area_id = ?', [areaId]);
}

export async function saveOfflinePhotoFile(file: OfflinePhotoFile): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO offline_photo_files (photo_id, variant, area_id, local_uri, byte_size, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(photo_id, variant) DO UPDATE SET
       area_id = excluded.area_id,
       local_uri = excluded.local_uri,
       byte_size = excluded.byte_size,
       created_at = excluded.created_at`,
    [file.photoId, file.variant, file.areaId, file.localUri, file.byteSize, new Date().toISOString()]
  );
}

/**
 * Metadata fotky z manifestu.
 *
 * Bez nich by galerie offline nevěděla, že fotky vůbec existují - soubor na
 * disku sám o sobě nenese popisek, autora ani pořadí.
 */
export async function saveOfflineCatalogPhoto(input: {
  areaId: string;
  targetKind: CatalogPhotoTargetKind;
  targetId: string;
  photo: CatalogPhoto;
}): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO offline_catalog_photos (photo_id, area_id, target_kind, target_id, photo_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(photo_id) DO UPDATE SET
       area_id = excluded.area_id,
       target_kind = excluded.target_kind,
       target_id = excluded.target_id,
       photo_json = excluded.photo_json,
       created_at = excluded.created_at`,
    [
      input.photo.id,
      input.areaId,
      input.targetKind,
      input.targetId,
      JSON.stringify(input.photo),
      new Date().toISOString(),
    ]
  );
}

/** Fotky uložené offline pro jeden cíl (oblast nebo cestu). */
export async function listOfflineCatalogPhotos(
  targetKind: CatalogPhotoTargetKind,
  targetId: string
): Promise<CatalogPhoto[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ photo_json: string }>(
    `SELECT photo_json FROM offline_catalog_photos
      WHERE target_kind = ? AND target_id = ?
      ORDER BY created_at DESC`,
    [targetKind, targetId]
  );

  return rows
    .map((row) => {
      try {
        return JSON.parse(row.photo_json) as CatalogPhoto;
      } catch {
        return null;
      }
    })
    .filter((photo): photo is CatalogPhoto => photo !== null);
}

export async function listOfflinePhotoFiles(areaId?: string): Promise<OfflinePhotoFile[]> {
  const db = await getDatabase();
  const rows = areaId
    ? await db.getAllAsync<any>('SELECT * FROM offline_photo_files WHERE area_id = ?', [areaId])
    : await db.getAllAsync<any>('SELECT * FROM offline_photo_files');
  return rows.map(mapFileRow);
}

/**
 * Lokální cesty k fotkám podle `photoId|variant`.
 *
 * Galerie si tím jedním dotazem zjistí, co má lokálně, a nemusí se ptát na
 * každou fotku zvlášť.
 */
export async function getOfflinePhotoUriMap(): Promise<Record<string, string>> {
  const files = await listOfflinePhotoFiles();
  return files.reduce<Record<string, string>>((map, file) => {
    map[`${file.photoId}|${file.variant}`] = file.localUri;
    return map;
  }, {});
}

/** Součet bajtů všech balíčků, pro přehled v nastavení. */
export async function getOfflineStorageTotals(): Promise<{
  packageCount: number;
  photoCount: number;
  byteSize: number;
}> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `SELECT
       COUNT(*) AS package_count,
       COALESCE(SUM(photo_count), 0) AS photo_count,
       COALESCE(SUM(byte_size), 0) AS byte_size
     FROM offline_area_packages`
  );

  return {
    packageCount: row?.package_count ?? 0,
    photoCount: row?.photo_count ?? 0,
    byteSize: row?.byte_size ?? 0,
  };
}

function mapPackageRow(row: any): OfflineAreaPackage {
  return {
    areaId: row.area_id,
    areaName: row.area_name,
    routeCount: row.route_count ?? 0,
    photoCount: row.photo_count ?? 0,
    byteSize: row.byte_size ?? 0,
    downloadedAt: row.downloaded_at,
    updatedAt: row.updated_at,
  };
}

function mapFileRow(row: any): OfflinePhotoFile {
  return {
    photoId: row.photo_id,
    variant: row.variant === 'thumb' ? 'thumb' : 'full',
    areaId: row.area_id,
    localUri: row.local_uri,
    byteSize: row.byte_size ?? 0,
  };
}
