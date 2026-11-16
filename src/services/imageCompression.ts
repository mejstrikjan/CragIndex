import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';

/**
 * Zmenšení a komprese fotek před nahráním do katalogu.
 *
 * Fotka z mobilu má běžně 3–6 MB a 4000 px na delší hraně. To je pro sdílenou
 * DB nepoužitelné, a na displeji z toho stejně nic navíc neuvidíte. Tady se
 * z ní udělají dvě varianty:
 *
 *   - `image` ~1440 px / do 380 kB — detail a fullscreen
 *   - `thumb` ~400 px / do 80 kB — pásy náhledů v seznamech
 *
 * Komprese jede v krocích: nejdřív se zkusí nejvyšší kvalita a teprve když je
 * výsledek nad limitem, jde se na nižší, případně se ubere i rozlišení. Díky
 * tomu zůstane čistá fotka ostrá a jen ta "ukecaná" (textura skály, listí)
 * spadne na nižší kvalitu.
 *
 * Vedlejší efekt překódování: ze souboru zmizí EXIF, tedy i GPS souřadnice
 * z místa pořízení. U fotek, co se sdílí veřejně, je to tak správně.
 */

/** Delší hrana detailní varianty. */
export const PHOTO_MAX_EDGE = 1440;
/** Cílová velikost detailní varianty. Server pouští do 420 kB. */
export const PHOTO_TARGET_BYTES = 380 * 1024;
/** Delší hrana náhledu. */
export const THUMB_MAX_EDGE = 400;
/** Cílová velikost náhledu. Server pouští do 90 kB. */
export const THUMB_TARGET_BYTES = 80 * 1024;

/** Kroky komprese detailní varianty: nejdřív kvalita, pak teprve rozlišení. */
const PHOTO_STEPS: CompressionStep[] = [
  { edge: PHOTO_MAX_EDGE, quality: 0.72 },
  { edge: PHOTO_MAX_EDGE, quality: 0.62 },
  { edge: PHOTO_MAX_EDGE, quality: 0.5 },
  { edge: 1152, quality: 0.55 },
  { edge: 1152, quality: 0.45 },
  { edge: 960, quality: 0.45 },
];

const THUMB_STEPS: CompressionStep[] = [
  { edge: THUMB_MAX_EDGE, quality: 0.6 },
  { edge: THUMB_MAX_EDGE, quality: 0.5 },
  { edge: 320, quality: 0.5 },
];

interface CompressionStep {
  edge: number;
  quality: number;
}

export interface PreparedPhoto {
  /** JPEG detailní varianty v base64, bez `data:` prefixu. */
  imageBase64: string;
  /** JPEG náhledu v base64, bez `data:` prefixu. */
  thumbBase64: string;
  width: number;
  height: number;
  imageBytes: number;
  thumbBytes: number;
  /** Lokální URI detailní varianty — pro okamžitý náhled, než doběhne upload. */
  previewUri: string;
  /** Velikost původní fotky, pokud ji jde zjistit. Jinak 0. */
  originalBytes: number;
}

/**
 * Připraví fotku z galerie/foťáku k nahrání. `sourceUri` může být lokální
 * soubor i `data:` URI.
 */
export async function preparePhotoForUpload(
  sourceUri: string,
  options: { originalBytes?: number } = {}
): Promise<PreparedPhoto> {
  if (!sourceUri.trim()) {
    throw new Error('Chybí zdrojová fotka.');
  }

  const originalRef = await ImageManipulator.manipulate(sourceUri).renderAsync();
  const sourceWidth = originalRef.width;
  const sourceHeight = originalRef.height;

  if (!sourceWidth || !sourceHeight) {
    throw new Error('Fotku se nepovedlo načíst — zkuste jinou.');
  }

  const image = await renderVariant({
    sourceUri,
    sourceWidth,
    sourceHeight,
    steps: PHOTO_STEPS,
    targetBytes: PHOTO_TARGET_BYTES,
  });

  const thumb = await renderVariant({
    sourceUri,
    sourceWidth,
    sourceHeight,
    steps: THUMB_STEPS,
    targetBytes: THUMB_TARGET_BYTES,
  });

  return {
    imageBase64: image.base64,
    thumbBase64: thumb.base64,
    width: image.width,
    height: image.height,
    imageBytes: image.byteSize,
    thumbBytes: thumb.byteSize,
    previewUri: image.uri,
    originalBytes: options.originalBytes ?? 0,
  };
}

interface RenderedVariant {
  base64: string;
  uri: string;
  width: number;
  height: number;
  byteSize: number;
}

async function renderVariant({
  sourceUri,
  sourceWidth,
  sourceHeight,
  steps,
  targetBytes,
}: {
  sourceUri: string;
  sourceWidth: number;
  sourceHeight: number;
  steps: CompressionStep[];
  targetBytes: number;
}): Promise<RenderedVariant> {
  // Render na stejné rozlišení se opakuje pro několik kvalit, tak ať se dělá
  // jen jednou — uložení už je levné.
  const refCache = new Map<number, ImageRef>();
  let lastResult: RenderedVariant | null = null;

  for (const step of steps) {
    const ref = await resolveRef({ refCache, sourceUri, sourceWidth, sourceHeight, edge: step.edge });
    const saved = await ref.saveAsync({
      compress: step.quality,
      format: SaveFormat.JPEG,
      base64: true,
    });

    if (!saved.base64) {
      throw new Error('Kompresi fotky se nepovedlo dokončit.');
    }

    lastResult = {
      base64: saved.base64,
      uri: saved.uri,
      width: saved.width,
      height: saved.height,
      byteSize: base64ByteLength(saved.base64),
    };

    if (lastResult.byteSize <= targetBytes) {
      return lastResult;
    }
  }

  if (!lastResult) {
    throw new Error('Kompresi fotky se nepovedlo dokončit.');
  }

  // I nejnižší krok může u extrémní fotky přelézt limit. Pustíme to dál a ať
  // to případně odmítne server s konkrétní hláškou — ticho je horší.
  return lastResult;
}

async function resolveRef({
  refCache,
  sourceUri,
  sourceWidth,
  sourceHeight,
  edge,
}: {
  refCache: Map<number, ImageRef>;
  sourceUri: string;
  sourceWidth: number;
  sourceHeight: number;
  edge: number;
}): Promise<ImageRef> {
  const cached = refCache.get(edge);
  if (cached) {
    return cached;
  }

  const context = ImageManipulator.manipulate(sourceUri);
  const size = resizeToLongestEdge(sourceWidth, sourceHeight, edge);
  if (size) {
    context.resize(size);
  }

  const ref = await context.renderAsync();
  refCache.set(edge, ref);
  return ref;
}

/**
 * Zmenšení na delší hranu se zachováním poměru. Menší fotky se nezvětšují,
 * z upscalu se ostrost nevezme a bajty navíc ano.
 */
export function resizeToLongestEdge(
  width: number,
  height: number,
  maxEdge: number
): { width: number } | { height: number } | null {
  const longestEdge = Math.max(width, height);
  if (longestEdge <= maxEdge) {
    return null;
  }
  return width >= height ? { width: maxEdge } : { height: maxEdge };
}

/** Počet bajtů, které base64 řetězec nese. */
export function base64ByteLength(base64: string): number {
  const normalized = base64.replace(/[\r\n]/g, '');
  if (!normalized) {
    return 0;
  }
  const padding = normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0;
  return Math.floor((normalized.length * 3) / 4) - padding;
}

/** Velikost pro uživatele: „242 kB“. */
export function formatPhotoSize(bytes: number): string {
  if (bytes <= 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} kB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
