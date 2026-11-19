import { getDatabase } from './database';

export type ThemePreference = 'light' | 'dark' | 'system';
export type SyncMode = 'auto' | 'manual';

const THEME_PREFERENCE_KEY = 'theme_preference';
const PUSH_TOKEN_KEY = 'push_token';
const SYNC_MODE_KEY = 'sync_mode';
const LAST_SEEN_VERSION_KEY = 'last_seen_version';

export async function getThemePreference(): Promise<ThemePreference> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [THEME_PREFERENCE_KEY]
  );

  if (row?.value === 'dark' || row?.value === 'light') {
    return row.value;
  }

  // Bez uloženého nastavení se řídíme systémem, stejně jako `app.json`
  // (`userInterfaceStyle: "automatic"`).
  return 'system';
}

export async function saveThemePreference(theme: ThemePreference): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [THEME_PREFERENCE_KEY, theme]
  );
}

export async function getStoredPushToken(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [PUSH_TOKEN_KEY]
  );

  return row?.value?.trim() ? row.value : null;
}

export async function saveStoredPushToken(token: string): Promise<void> {
  const normalizedToken = token.trim();
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [PUSH_TOKEN_KEY, normalizedToken]
  );
}

export async function clearStoredPushToken(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM app_preferences WHERE key = ?', [PUSH_TOKEN_KEY]);
}

export async function getSyncMode(): Promise<SyncMode> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [SYNC_MODE_KEY]
  );

  return row?.value === 'manual' ? 'manual' : 'auto';
}

export async function saveSyncMode(mode: SyncMode): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [SYNC_MODE_KEY, mode]
  );
}

/**
 * Verze aplikace, kterou uživatel naposledy viděl.
 *
 * Z toho se pozná, že se po aktualizaci mají jednou ukázat novinky. `null`
 * znamená, že se to ještě nikdy neuložilo — tedy čerstvá instalace, které
 * novinky zobrazovat nemáme, protože se pro ni nic nezměnilo.
 */
export async function getLastSeenVersion(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [LAST_SEEN_VERSION_KEY]
  );

  return row?.value?.trim() ? row.value.trim() : null;
}

export async function saveLastSeenVersion(version: string): Promise<void> {
  const normalizedVersion = version.trim();
  if (!normalizedVersion) {
    return;
  }

  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [LAST_SEEN_VERSION_KEY, normalizedVersion]
  );
}
