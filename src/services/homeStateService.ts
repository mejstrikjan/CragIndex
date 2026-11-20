import { ClimbingRoute } from '../types';
import {
  getActiveSessionSummary,
  getLastFinishedSessionSummary,
  getSessionSectorProgress,
  type SessionSectorProgress,
  type SessionSummary,
} from '../database/sessionRepository';
import { getUnclimbedRoutesInArea, getWishlistRoutes } from '../database/routeRepository';
import { getAreaById } from '../database/areaRepository';
import { getAscentCountForDate } from '../database/ascentRepository';
import { getTodayStoredDate } from '../utils/date';

/**
 * Domovská obrazovka podle stavu (krok 3 kontextového UI).
 *
 * Běží session → nahoře oblast, rozlezené sektory a nevylezené cesty tady.
 * Neběží → wishlist a poslední session. Je to jeden blok nad seznamem cest,
 * ne nová záložka: appka se používá jednou rukou v rukavici, takže přidat
 * šestou ikonu do lišty by byla daň, ne pomoc.
 *
 * Služba jen skládá data z repozitářů, aby obrazovka neřešila sedm dotazů.
 */

/** Kolik cest se vypíše jmenovitě; zbytek je jen počet. */
const ROUTE_PREVIEW_LIMIT = 3;
/** Kolik sektorů se vypíše v řádku „rozlezeno". */
const SECTOR_PREVIEW_LIMIT = 3;

export interface HomeSessionState {
  kind: 'session';
  session: SessionSummary;
  /** Oblast session. `null`, když ji session nemá (starší, nebo bez GPS). */
  areaId: string | null;
  areaName: string | null;
  /** Jak dlouho session běží, v minutách. */
  runningMinutes: number;
  sectors: SessionSectorProgress[];
  /** Nevylezené cesty v oblasti session. Bez oblasti zůstává prázdné. */
  unclimbedRoutes: ClimbingRoute[];
  unclimbedCount: number;
}

export interface HomeIdleState {
  kind: 'idle';
  /** Oblíbené a nevylezené cesty - nejbližší ekvivalent wishlistu. */
  wishlistRoutes: ClimbingRoute[];
  wishlistCount: number;
  lastSession: SessionSummary | null;
  /** Výstupy zapsané dnes, ať je vidět, že se dnes už něco dělo. */
  todayAscentCount: number;
}

export type HomeState = HomeSessionState | HomeIdleState;

export async function loadHomeState(): Promise<HomeState> {
  const session = await getActiveSessionSummary();

  if (session) {
    const area = session.area_id ? await getAreaById(session.area_id) : null;
    const [sectors, unclimbed] = await Promise.all([
      getSessionSectorProgress(session.id),
      area
        ? getUnclimbedRoutesInArea(area.id, ROUTE_PREVIEW_LIMIT)
        : Promise.resolve({ items: [], totalCount: 0 }),
    ]);

    return {
      kind: 'session',
      session,
      areaId: area?.id ?? null,
      areaName: area?.name ?? null,
      runningMinutes: calculateRunningMinutes(session.started_at),
      sectors: sectors.slice(0, SECTOR_PREVIEW_LIMIT),
      unclimbedRoutes: unclimbed.items,
      unclimbedCount: unclimbed.totalCount,
    };
  }

  const [wishlist, lastSession, todayAscentCount] = await Promise.all([
    getWishlistRoutes(ROUTE_PREVIEW_LIMIT),
    getLastFinishedSessionSummary(),
    getAscentCountForDate(getTodayStoredDate()),
  ]);

  return {
    kind: 'idle',
    wishlistRoutes: wishlist.items,
    wishlistCount: wishlist.totalCount,
    lastSession,
    todayAscentCount,
  };
}

export function calculateRunningMinutes(startedAt: string): number {
  const timestamp = new Date(startedAt).getTime();
  if (Number.isNaN(timestamp)) {
    return 0;
  }
  return Math.max(0, Math.round((Date.now() - timestamp) / 60000));
}

/** Doba běhu session jako „2 h 15 min". */
export function formatRunningTime(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Souhrn rozlezených sektorů do jednoho řádku. */
export function formatSectorProgress(sectors: SessionSectorProgress[]): string {
  if (sectors.length === 0) {
    return 'Zatím bez zapsaného výstupu';
  }

  return sectors
    .map((sector) => `${sector.sectorName} ${sector.ascentCount}`)
    .join(' · ');
}
