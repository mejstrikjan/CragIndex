import { FilterState } from '../types';
import { getActiveSession } from '../database/sessionRepository';
import { getAreaById } from '../database/areaRepository';
import {
  clearDismissedSessionAreaContext,
  getDismissedSessionAreaContext,
  saveDismissedSessionAreaContext,
} from '../database/preferencesRepository';

/**
 * Oblast jako kontext, ne jako filtr.
 *
 * Když běží session a ví se, ve které oblasti, seznam cest se na ni sám
 * omezí. Pořád je to normální filtr - uživatel omezení zruší jedním klepnutím
 * a to se zapamatuje, aby se kontext nevracel při každém přepnutí obrazovky.
 */

export interface SessionAreaContext {
  sessionId: string;
  sessionName: string;
  areaId: string;
  areaName: string;
}

/** Kontext běžící session, nebo `null`, když není co nasazovat. */
export async function getSessionAreaContext(): Promise<SessionAreaContext | null> {
  const session = await getActiveSession();
  if (!session?.area_id) {
    return null;
  }

  const area = await getAreaById(session.area_id);
  if (!area) {
    // Oblast se mezitím smazala. Kontext bez jména by byl v liště k ničemu.
    return null;
  }

  return {
    sessionId: session.id,
    sessionName: session.name,
    areaId: area.id,
    areaName: area.name,
  };
}

/**
 * Zrušil už uživatel kontext u téhle session?
 *
 * Druhá podmínka pro nasazení - vlastní výběr oblastí ve filtru - se
 * vyhodnocuje až v obrazovce, která aktuální filtr drží.
 */
export async function isSessionAreaContextDismissed(sessionId: string): Promise<boolean> {
  const dismissedSessionId = await getDismissedSessionAreaContext();
  return dismissedSessionId === sessionId;
}

/** Nasadí oblast session do filtru. Ostatní podmínky nechá být. */
export function applySessionAreaContext(
  filter: FilterState,
  context: SessionAreaContext
): FilterState {
  return { ...filter, areaIds: [context.areaId] };
}

/**
 * Zapamatuje si, že uživatel u téhle session omezení zrušil.
 *
 * Volá se i při ručním odebrání štítku oblasti v liště - jinak by se kontext
 * hned vrátil a vypadalo by to jako chyba.
 */
export async function dismissSessionAreaContext(sessionId: string): Promise<void> {
  await saveDismissedSessionAreaContext(sessionId);
}

/**
 * Zruší zapamatované odmítnutí kontextu.
 *
 * Volá se, když uživatel omezení sám zapne zpátky - to je výslovné „tohle
 * chci", takže nemá smysl si dál pamatovat, že ho kdysi vypnul.
 */
export async function restoreSessionAreaContext(): Promise<void> {
  await clearDismissedSessionAreaContext();
}
