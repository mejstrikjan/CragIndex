import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  endActiveSession,
  getActiveSession,
  getSessionLastActivityAt,
} from '../database/sessionRepository';

/**
 * Hlídač zapomenuté session.
 *
 * Nejčastější stížnost ze zpětné vazby: „zapnu si ji a pak to zapomenu
 * vypnout a uvědomím si to po dvou dnech." Řeší se ve dvou krocích, oba bez
 * GPS a bez nového oprávnění:
 *
 * 1. lokální notifikace po {@link IDLE_REMINDER_HOURS} hodinách bez zapsaného
 *    výstupu, s akcemi Pokračovat / Ukončit session
 * 2. automatické ukončení po {@link AUTO_END_HOURS} hodinách nečinnosti,
 *    s `ended_at` odvozeným od poslední aktivity
 *
 * Krok 2 funguje i bez povolených notifikací - kontroluje se při každém
 * probuzení aplikace do popředí.
 */

export const IDLE_REMINDER_HOURS = 5;
export const AUTO_END_HOURS = 12;

/** Kategorie notifikace s akčními tlačítky. */
export const SESSION_IDLE_CATEGORY = 'session-idle';
export const SESSION_IDLE_ACTION_CONTINUE = 'session-idle-continue';
export const SESSION_IDLE_ACTION_END = 'session-idle-end';

const HOUR_MS = 60 * 60 * 1000;

export interface SessionGuardState {
  /** Běžící session, nebo `null`. */
  sessionId: string | null;
  sessionName: string | null;
  lastActivityAt: string | null;
  idleHours: number | null;
}

export interface StaleSessionResult {
  closed: boolean;
  sessionName: string | null;
  endedAt: string | null;
  idleHours: number | null;
}

let categoryRegistered = false;

/** Zaregistruje akce u notifikace. Na webu se přeskočí. */
export async function ensureSessionIdleCategory(): Promise<void> {
  if (categoryRegistered || Platform.OS === 'web') {
    return;
  }

  try {
    await Notifications.setNotificationCategoryAsync(SESSION_IDLE_CATEGORY, [
      {
        identifier: SESSION_IDLE_ACTION_CONTINUE,
        buttonTitle: 'Pokračuju',
        options: { opensAppToForeground: false },
      },
      {
        identifier: SESSION_IDLE_ACTION_END,
        buttonTitle: 'Ukončit session',
        options: { opensAppToForeground: false },
      },
    ]);
    categoryRegistered = true;
  } catch (error) {
    // Bez kategorie přijde notifikace bez tlačítek. Pořád lepší než nic.
    console.warn(
      '[session-guard] registrace akcí selhala:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
}

/** Stav hlídače: co běží a jak dlouho se v tom nic nestalo. */
export async function getSessionGuardState(): Promise<SessionGuardState> {
  const session = await getActiveSession();
  if (!session) {
    return { sessionId: null, sessionName: null, lastActivityAt: null, idleHours: null };
  }

  const lastActivityAt = (await getSessionLastActivityAt(session.id)) || session.started_at;
  return {
    sessionId: session.id,
    sessionName: session.name,
    lastActivityAt,
    idleHours: calculateIdleHours(lastActivityAt),
  };
}

/**
 * Ukončí session, která je nečinná déle než {@link AUTO_END_HOURS}.
 *
 * `ended_at` se nastaví na poslední aktivitu, takže délka session odpovídá
 * tomu, co se opravdu lezlo.
 */
export async function closeStaleSessionIfNeeded(): Promise<StaleSessionResult> {
  const state = await getSessionGuardState();
  if (!state.sessionId || state.idleHours === null || state.idleHours < AUTO_END_HOURS) {
    return { closed: false, sessionName: state.sessionName, endedAt: null, idleHours: state.idleHours };
  }

  await endActiveSession({ endedAt: state.lastActivityAt ?? undefined });
  await cancelSessionIdleReminders();

  return {
    closed: true,
    sessionName: state.sessionName,
    endedAt: state.lastActivityAt,
    idleHours: state.idleHours,
  };
}

/**
 * Srovná naplánovanou připomínku se skutečným stavem: bez session žádná,
 * s session jedna, naplánovaná na poslední aktivitu + X hodin.
 *
 * Nikdy nehází. Volá se až po zápisu výstupu nebo spuštění session, a když
 * tu chyba probublala ven, uživatel dostal „Nepodařilo se uložit", přestože
 * se uložilo - a uložil to podruhé. Připomínka je pojistka, ne podmínka.
 */
export async function syncSessionIdleReminder(): Promise<{ scheduled: boolean; reason?: string }> {
  try {
    return await syncSessionIdleReminderUnsafe();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[session-guard] naplánování připomínky selhalo:', message);
    return { scheduled: false, reason: message };
  }
}

async function syncSessionIdleReminderUnsafe(): Promise<{ scheduled: boolean; reason?: string }> {
  if (Platform.OS === 'web') {
    return { scheduled: false, reason: 'web' };
  }

  const state = await getSessionGuardState();
  await cancelSessionIdleReminders();

  if (!state.sessionId || !state.lastActivityAt) {
    return { scheduled: false, reason: 'bez aktivní session' };
  }

  // Oprávnění si tu nevynucujeme: o notifikace se žádá u push notifikací.
  // Když povolené nejsou, zůstane jen automatické ukončení.
  const permissions = await Notifications.getPermissionsAsync();
  if (permissions.status !== 'granted') {
    return { scheduled: false, reason: 'notifikace nejsou povolené' };
  }

  const triggerAt = new Date(new Date(state.lastActivityAt).getTime() + IDLE_REMINDER_HOURS * HOUR_MS);
  const now = Date.now();
  // Když už je čas připomínky dávno za námi (appka byla zavřená), posuneme ji
  // na nejbližší minutu, ať se uživatel dozví hned po otevření.
  const fireDate = triggerAt.getTime() <= now ? new Date(now + 60 * 1000) : triggerAt;

  await ensureSessionIdleCategory();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Lezeš ještě?',
      body: `Session "${state.sessionName}" běží ${formatIdleHours(
        calculateIdleHours(state.lastActivityAt)
      )} bez zapsaného výstupu.`,
      categoryIdentifier: SESSION_IDLE_CATEGORY,
      data: {
        type: 'session_idle',
        sessionId: state.sessionId,
        lastActivityAt: state.lastActivityAt,
      },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireDate },
  });

  return { scheduled: true };
}

/** Zruší naplánované připomínky session. Ostatní notifikace nechá být. */
export async function cancelSessionIdleReminders(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((item) => item.content?.data?.type === 'session_idle')
        .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier))
    );
  } catch (error) {
    console.warn(
      '[session-guard] rušení připomínek selhalo:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
}

/**
 * Reakce na tlačítko v notifikaci.
 *
 * `Ukončit session` ji uzavře k poslední aktivitě (stejně jako automatické
 * ukončení), `Pokračuju` jen naplánuje další připomínku.
 */
export async function handleSessionIdleAction(actionIdentifier: string): Promise<{
  ended: boolean;
  endedAt: string | null;
}> {
  if (actionIdentifier === SESSION_IDLE_ACTION_END) {
    const state = await getSessionGuardState();
    if (!state.sessionId) {
      await cancelSessionIdleReminders();
      return { ended: false, endedAt: null };
    }

    await endActiveSession({ endedAt: state.lastActivityAt ?? undefined });
    await cancelSessionIdleReminders();
    return { ended: true, endedAt: state.lastActivityAt };
  }

  // Pokračuju (i tapnutí na notifikaci): posuneme připomínku o další okno.
  try {
    await scheduleReminderFromNow();
  } catch (error) {
    console.warn(
      '[session-guard] posunutí připomínky selhalo:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
  return { ended: false, endedAt: null };
}

/** Posune připomínku o další okno od teď, bez ohledu na poslední výstup. */
async function scheduleReminderFromNow(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  const state = await getSessionGuardState();
  await cancelSessionIdleReminders();
  if (!state.sessionId) {
    return;
  }

  const permissions = await Notifications.getPermissionsAsync();
  if (permissions.status !== 'granted') {
    return;
  }

  await ensureSessionIdleCategory();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Lezeš ještě?',
      body: `Session "${state.sessionName}" pořád běží.`,
      categoryIdentifier: SESSION_IDLE_CATEGORY,
      data: {
        type: 'session_idle',
        sessionId: state.sessionId,
        lastActivityAt: state.lastActivityAt,
      },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(Date.now() + IDLE_REMINDER_HOURS * HOUR_MS),
    },
  });
}

export function calculateIdleHours(lastActivityAt: string | null): number | null {
  if (!lastActivityAt) {
    return null;
  }

  const timestamp = new Date(lastActivityAt).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return Math.max(0, (Date.now() - timestamp) / HOUR_MS);
}

export function formatIdleHours(idleHours: number | null): string {
  if (idleHours === null) {
    return 'chvíli';
  }
  if (idleHours < 1) {
    return `${Math.max(1, Math.round(idleHours * 60))} min`;
  }
  const rounded = Math.round(idleHours);
  if (rounded === 1) {
    return '1 hodinu';
  }
  if (rounded < 5) {
    return `${rounded} hodiny`;
  }
  return `${rounded} hodin`;
}
