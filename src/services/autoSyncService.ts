import { AppState, AppStateStatus } from 'react-native';
import { getDatabase } from '../database/database';
import { getSyncAccount, SYNC_ENTITY_ORDER } from '../database/syncRepository';
import { syncNow, SyncRunSummary } from './syncService';
import { getAppVersionStatus } from './appVersionGate';

/**
 * Synchronizace na pozadí.
 *
 * Běží vždycky a nedá se vypnout ani zapnout: spustí ji `AutoSyncBridge`
 * v App.tsx, jakmile je uživatel přihlášený. Dřív se startovala z obrazovky
 * nastavení, takže kdo ji neotevřel, tomu se data sama neodesílala.
 *
 * Synchronizuje se ve třech chvílích:
 *  - při startu a při návratu aplikace do popředí,
 *  - krátce poté, co v telefonu přibyla neodeslaná změna,
 *  - jednou za pět minut kvůli změnám z jiných zařízení.
 */
type SyncListener = (summary: SyncRunSummary | null, error: Error | null) => void;

const FULL_SYNC_INTERVAL_MS = 5 * 60 * 1000;
/** Jak často se kontroluje, jestli v telefonu čeká neodeslaná změna. */
const PENDING_CHECK_INTERVAL_MS = 20 * 1000;
const MIN_SYNC_INTERVAL_MS = 30 * 1000;
const DEBOUNCE_MS = 2000;

let fullSyncIntervalId: ReturnType<typeof setInterval> | null = null;
let pendingCheckIntervalId: ReturnType<typeof setInterval> | null = null;
let appStateSubscription: { remove: () => void } | null = null;
let lastSyncTimestamp = 0;
let lastFailureTimestamp = 0;
let pendingSyncTimeout: ReturnType<typeof setTimeout> | null = null;
let runningSync: Promise<SyncRunSummary> | null = null;
let listeners: SyncListener[] = [];

export function addSyncListener(listener: SyncListener): () => void {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((l) => l !== listener);
  };
}

function notifyListeners(summary: SyncRunSummary | null, error: Error | null) {
  listeners.forEach((listener) => {
    try {
      listener(summary, error);
    } catch (e) {
      console.warn('Sync listener error:', e);
    }
  });
}

/** Spustí synchronizaci na pozadí. Opakované volání nic nedělá. */
export function startAutoSync(): void {
  if (fullSyncIntervalId) {
    return;
  }

  appStateSubscription = AppState.addEventListener('change', handleAppStateChange);
  fullSyncIntervalId = setInterval(() => {
    void syncInBackground();
  }, FULL_SYNC_INTERVAL_MS);
  pendingCheckIntervalId = setInterval(() => {
    void syncPendingChanges();
  }, PENDING_CHECK_INTERVAL_MS);

  scheduleSync();
}

/** Zastaví synchronizaci na pozadí, typicky po odhlášení. */
export function stopAutoSync(): void {
  appStateSubscription?.remove();
  appStateSubscription = null;
  if (fullSyncIntervalId) {
    clearInterval(fullSyncIntervalId);
    fullSyncIntervalId = null;
  }
  if (pendingCheckIntervalId) {
    clearInterval(pendingCheckIntervalId);
    pendingCheckIntervalId = null;
  }
  if (pendingSyncTimeout) {
    clearTimeout(pendingSyncTimeout);
    pendingSyncTimeout = null;
  }
  // Další přihlášení nesmí čekat na odstup od synchronizace předchozího účtu.
  lastSyncTimestamp = 0;
  lastFailureTimestamp = 0;
}

function scheduleSync(): void {
  if (pendingSyncTimeout) {
    clearTimeout(pendingSyncTimeout);
  }

  pendingSyncTimeout = setTimeout(() => {
    pendingSyncTimeout = null;
    void syncInBackground();
  }, DEBOUNCE_MS);
}

/**
 * Synchronizace hned, na žádost uživatele. Na rozdíl od běhu na pozadí
 * neřeší odstup od poslední synchronizace a chybu vrací volajícímu.
 */
export async function syncImmediately(): Promise<SyncRunSummary> {
  return runSync();
}

async function syncPendingChanges(): Promise<void> {
  if (AppState.currentState !== 'active') {
    return;
  }
  // Po neúspěchu (není signál, server změnu odmítl) se kvůli čekajícím změnám
  // nezkouší znovu každých pár vteřin. Další pokus udělá pravidelný běh nebo
  // návrat aplikace do popředí.
  if (Date.now() - lastFailureTimestamp < FULL_SYNC_INTERVAL_MS) {
    return;
  }
  try {
    if (await hasPendingLocalChanges()) {
      await syncInBackground();
    }
  } catch (error) {
    console.warn('Kontrola neodeslaných změn selhala:', error);
  }
}

async function hasPendingLocalChanges(): Promise<boolean> {
  const db = await getDatabase();
  const parts = SYNC_ENTITY_ORDER.map(
    (entity) => `EXISTS (SELECT 1 FROM ${entity} WHERE synced = 0)`
  );
  parts.push('EXISTS (SELECT 1 FROM sync_deletions)');
  const row = await db.getFirstAsync<{ pending: number }>(
    `SELECT (${parts.join(' OR ')}) AS pending`
  );
  return row?.pending === 1;
}

/**
 * Běh na pozadí nikdy nehází. Bez signálu se prostě nic nestane a neodeslané
 * záznamy počkají na další pokus.
 */
async function syncInBackground(): Promise<void> {
  // Nepodporovanou verzi server odmítne s 426. Zkoušet to na pozadí znovu a
  // znovu by uživateli jen chrlilo chyby, aniž by se cokoli synchronizovalo.
  if (!getAppVersionStatus().supported) {
    return;
  }

  if (runningSync || Date.now() - lastSyncTimestamp < MIN_SYNC_INTERVAL_MS) {
    return;
  }

  try {
    await runSync();
  } catch {
    // Chybu už dostali posluchači; na pozadí ji není komu jinému hlásit.
  }
}

function runSync(): Promise<SyncRunSummary> {
  // Souběžné žádosti sdílejí jeden běh, místo aby druhá skončila chybou.
  if (runningSync) {
    return runningSync;
  }

  runningSync = (async () => {
    if (!getAppVersionStatus().supported) {
      throw new Error(
        'Synchronizace vyžaduje aktuální verzi aplikace. Aktualizujte ji z Google Play.'
      );
    }

    const account = await getSyncAccount();
    if (!account.isAuthenticated) {
      throw new Error('Pro synchronizaci se nejdřív přihlaste.');
    }

    lastSyncTimestamp = Date.now();
    return syncNow();
  })();

  const current = runningSync;
  current
    .then(
      (summary) => {
        lastFailureTimestamp = 0;
        notifyListeners(summary, null);
      },
      (error) => {
        lastFailureTimestamp = Date.now();
        notifyListeners(null, error instanceof Error ? error : new Error(String(error)));
      }
    )
    .finally(() => {
      runningSync = null;
    });

  return current;
}

function handleAppStateChange(nextState: AppStateStatus): void {
  if (nextState === 'active') {
    scheduleSync();
  }
}
