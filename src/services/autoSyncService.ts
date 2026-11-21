import { AppState, AppStateStatus } from 'react-native';
import { saveSyncMode, SyncMode } from '../database/preferencesRepository';
import { getSyncAccount } from '../database/syncRepository';
import { syncNow, SyncRunSummary } from './syncService';
import { getAppVersionStatus } from './appVersionGate';

type SyncListener = (summary: SyncRunSummary | null, error: Error | null) => void;

const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minut
const MIN_SYNC_INTERVAL_MS = 30 * 1000; // Min 30 sekund mezi syncy
const DEBOUNCE_MS = 2000; // 2 sekundy debounce pro změny

let syncMode: SyncMode = 'auto';
let intervalId: ReturnType<typeof setInterval> | null = null;
let lastSyncTimestamp = 0;
let pendingSyncTimeout: ReturnType<typeof setTimeout> | null = null;
let isSyncing = false;
let listeners: SyncListener[] = [];
let isInitialized = false;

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

export async function initAutoSync(): Promise<void> {
  if (isInitialized) {
    return;
  }
  isInitialized = true;

  // Synchronizace běží vždycky sama.
  //
  // Dřív se dal zapnout manuální režim, ve kterém uživatel spouštěl push
  // a pull ručně. Ta volba z nastavení zmizela, protože je to pojmosloví
  // pro vývojáře - a kdo ji měl zapnutou, neměl by se jak vrátit. Uložená
  // hodnota se proto ignoruje a přepíše.
  syncMode = 'auto';
  await saveSyncMode('auto');

  AppState.addEventListener('change', handleAppStateChange);

  startAutoSyncInterval();
  triggerSync();
}

export async function setSyncModeAndRestart(mode: SyncMode): Promise<void> {
  syncMode = mode;

  stopAutoSyncInterval();

  if (mode === 'auto') {
    startAutoSyncInterval();
    triggerSync();
  }
}

export function getCurrentSyncMode(): SyncMode {
  return syncMode;
}

export function triggerSync(): void {
  if (syncMode !== 'auto') {
    return;
  }

  if (pendingSyncTimeout) {
    clearTimeout(pendingSyncTimeout);
  }

  pendingSyncTimeout = setTimeout(() => {
    pendingSyncTimeout = null;
    void performSyncIfNeeded();
  }, DEBOUNCE_MS);
}

export async function performManualPush(): Promise<SyncRunSummary> {
  return performSyncNow();
}

export async function performManualPull(): Promise<SyncRunSummary> {
  return performSyncNow();
}

async function performSyncIfNeeded(): Promise<void> {
  // Nepodporovanou verzi server odmítne s 426. Zkoušet to na pozadí znovu a
  // znovu by uživateli jen chrlilo chyby, aniž by se cokoli synchronizovalo.
  if (!getAppVersionStatus().supported) {
    return;
  }

  const now = Date.now();
  if (now - lastSyncTimestamp < MIN_SYNC_INTERVAL_MS) {
    return;
  }

  await performSyncNow();
}

async function performSyncNow(): Promise<SyncRunSummary> {
  if (isSyncing) {
    throw new Error('Synchronizace už probíhá.');
  }

  if (!getAppVersionStatus().supported) {
    throw new Error(
      'Synchronizace vyžaduje aktuální verzi aplikace. Aktualizujte ji z Google Play.'
    );
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated) {
    throw new Error('Pro synchronizaci se nejdřív přihlaste.');
  }

  isSyncing = true;
  lastSyncTimestamp = Date.now();

  try {
    const summary = await syncNow();
    notifyListeners(summary, null);
    return summary;
  } catch (error) {
    notifyListeners(null, error instanceof Error ? error : new Error(String(error)));
    throw error;
  } finally {
    isSyncing = false;
  }
}

function startAutoSyncInterval(): void {
  if (intervalId) {
    return;
  }

  intervalId = setInterval(() => {
    void performSyncIfNeeded();
  }, AUTO_SYNC_INTERVAL_MS);
}

function stopAutoSyncInterval(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }

  if (pendingSyncTimeout) {
    clearTimeout(pendingSyncTimeout);
    pendingSyncTimeout = null;
  }
}

function handleAppStateChange(nextState: AppStateStatus): void {
  if (syncMode !== 'auto') {
    return;
  }

  if (nextState === 'active') {
    triggerSync();
  }
}

export function getIsSyncing(): boolean {
  return isSyncing;
}

export function getLastSyncTimestamp(): number {
  return lastSyncTimestamp;
}
