import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { Area } from '../types';
import { getAllAreas } from '../database/areaRepository';
import { getAllCrags } from '../database/cragRepository';
import { getAllSectors } from '../database/sectorRepository';

/**
 * „Jsem tady" podle GPS.
 *
 * Při spuštění session nabídne nejbližší oblasti podle souřadnic, aby se
 * nemusela hledat v celém seznamu. Stačí foreground poloha, tedy žádné nové
 * oprávnění - `expo-location` už appka používá u výběru lokace cesty.
 *
 * Souřadnice nemají jen oblasti: skály a sektory je mívají vyplněné častěji
 * (zadávají se u konkrétního místa), takže se vzdálenost oblasti počítá jako
 * minimum přes oblast a všechna její místa.
 */

export interface NearestArea {
  area: Area;
  /** Vzdálenost v metrech k nejbližšímu známému bodu oblasti. */
  distanceMeters: number;
  /** Odkud souřadnice byla - pro popisek „podle sektoru X". */
  matchedVia: 'area' | 'crag' | 'sector';
  matchedName: string | null;
}

export interface NearestAreaResult {
  status: 'ok' | 'permission-denied' | 'unavailable' | 'no-coordinates';
  /** Nejbližší oblasti, od nejbližší. Prázdné, když `status !== 'ok'`. */
  items: NearestArea[];
  /** Použitá poloha, pro případné zobrazení v UI. */
  coords: { latitude: number; longitude: number } | null;
  message: string | null;
}

const EARTH_RADIUS_METERS = 6371000;

/** Kolik čekat na GPS fix, než se sáhne po poslední známé poloze. */
const LOCATION_TIMEOUT_MS = 12000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * Je přístup k poloze už povolený?
 *
 * Čte oprávnění, ale o nic nežádá, takže se tím nedá vyvolat systémový dialog.
 * Domovský seznam oblastí to používá k tomu, aby nejbližší oblasti načetl sám,
 * když povolení dávno je - a jinak jen nabídl tlačítko. Vyskočit dialogem na
 * polohu hned po prvním spuštění je přesně to, po čem lidi appky odinstalují.
 */
export async function hasLocationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    return permission.status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Najde nejbližší oblasti. Nevyhazuje - chybějící oprávnění ani vypnutá
 * lokace není chyba, uživatel jen vybere oblast ručně.
 */
export async function findNearestAreas(limit = 5): Promise<NearestAreaResult> {
  if (Platform.OS === 'web') {
    return {
      status: 'unavailable',
      items: [],
      coords: null,
      message: 'Poloha je dostupná jen v mobilní aplikaci.',
    };
  }

  let coords: { latitude: number; longitude: number };
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      return {
        status: 'permission-denied',
        items: [],
        coords: null,
        message: 'Bez přístupu k poloze vyberte oblast ze seznamu.',
      };
    }

    // Pod skalami v kaňonu může první fix trvat desítky sekund, nebo
    // nepřijít vůbec. Bez časového stropu zůstane tlačítko viset v „Hledám"
    // a uživateli se nikdy nic nenapíše - přesně to hlásila zpětná vazba.
    const position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      LOCATION_TIMEOUT_MS
    ).catch(() => null);

    // Poslední známá poloha je lepší než nic: pro seřazení oblastí podle
    // vzdálenosti stačí i fix starý pár minut.
    const fallback = position ?? (await Location.getLastKnownPositionAsync().catch(() => null));
    if (!fallback) {
      return {
        status: 'unavailable',
        items: [],
        coords: null,
        message: 'Polohu se nepodařilo zjistit včas. Zkuste to na otevřeném místě, nebo vyberte oblast ze seznamu.',
      };
    }

    coords = {
      latitude: fallback.coords.latitude,
      longitude: fallback.coords.longitude,
    };
  } catch {
    return {
      status: 'unavailable',
      items: [],
      coords: null,
      message: 'Polohu se nepodařilo zjistit. Vyberte oblast ze seznamu.',
    };
  }

  const items = await rankAreasByDistance(coords, limit);
  if (items.length === 0) {
    return {
      status: 'no-coordinates',
      items: [],
      coords,
      message: 'Žádná oblast, skála ani sektor nemá vyplněné souřadnice.',
    };
  }

  return { status: 'ok', items, coords, message: null };
}

/**
 * Seřadí oblasti podle vzdálenosti od zadaného bodu.
 *
 * Oddělené od načítání polohy, aby šlo testovat bez GPS.
 */
export async function rankAreasByDistance(
  coords: { latitude: number; longitude: number },
  limit = 5
): Promise<NearestArea[]> {
  const [areas, crags, sectors] = await Promise.all([
    getAllAreas(),
    getAllCrags(),
    getAllSectors(),
  ]);

  const bestByArea = new Map<string, NearestArea>();

  const consider = (
    areaId: string | null,
    latitude: number | null,
    longitude: number | null,
    matchedVia: NearestArea['matchedVia'],
    matchedName: string | null
  ) => {
    if (!areaId || latitude === null || longitude === null) {
      return;
    }

    const area = areas.find((item) => item.id === areaId);
    if (!area) {
      return;
    }

    const distanceMeters = distanceInMeters(coords, { latitude, longitude });
    const current = bestByArea.get(areaId);
    if (!current || distanceMeters < current.distanceMeters) {
      bestByArea.set(areaId, { area, distanceMeters, matchedVia, matchedName });
    }
  };

  areas.forEach((area) => consider(area.id, area.latitude, area.longitude, 'area', area.name));
  crags.forEach((crag) => consider(crag.area_id, crag.latitude, crag.longitude, 'crag', crag.name));
  sectors.forEach((sector) =>
    consider(sector.area_id, sector.latitude, sector.longitude, 'sector', sector.name)
  );

  return [...bestByArea.values()]
    .sort((left, right) => left.distanceMeters - right.distanceMeters)
    .slice(0, Math.max(1, limit));
}

/** Haversine. Na vzdálenosti pod skalami je přesnost víc než dostatečná. */
export function distanceInMeters(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number }
): number {
  const fromLatRad = toRadians(from.latitude);
  const toLatRad = toRadians(to.latitude);
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLon = toRadians(to.longitude - from.longitude);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(fromLatRad) * Math.cos(toLatRad) * Math.sin(deltaLon / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Vzdálenost pro popisek. Pod kilometr v metrech, dál v kilometrech. */
export function formatDistance(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters)) {
    return '';
  }
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters / 10) * 10} m`;
  }
  if (distanceMeters < 10000) {
    return `${(distanceMeters / 1000).toFixed(1)} km`;
  }
  return `${Math.round(distanceMeters / 1000)} km`;
}

/** Popisek nejbližší oblasti pro nabídku při startu session. */
export function describeNearestArea(item: NearestArea): string {
  const distance = formatDistance(item.distanceMeters);
  if (item.matchedVia === 'area' || !item.matchedName) {
    return distance;
  }
  return `${distance} · podle ${item.matchedVia === 'crag' ? 'skály' : 'sektoru'} ${item.matchedName}`;
}

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}
