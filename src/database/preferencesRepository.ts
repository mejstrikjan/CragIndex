import { getDatabase } from './database';

export type ThemePreference = 'light' | 'dark' | 'system';
export type SyncMode = 'auto' | 'manual';
export type LoginMethod = 'password' | 'google';

const THEME_PREFERENCE_KEY = 'theme_preference';
const PUSH_TOKEN_KEY = 'push_token';
const SYNC_MODE_KEY = 'sync_mode';
const LAST_SEEN_VERSION_KEY = 'last_seen_version';
const LOGIN_METHOD_KEY = 'login_method';
const SESSION_AREA_CONTEXT_DISMISSED_KEY = 'session_area_context_dismissed';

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

/**
 * Jak se uživatel naposledy přihlásil. Google účet nemá heslo, takže podle
 * tohoto klíče se v nastavení skrývá volba "Změnit heslo".
 */
export async function getLoginMethod(): Promise<LoginMethod> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [LOGIN_METHOD_KEY]
  );

  return row?.value === 'google' ? 'google' : 'password';
}

export async function saveLoginMethod(method: LoginMethod): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [LOGIN_METHOD_KEY, method]
  );
}

export async function clearLoginMethod(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM app_preferences WHERE key = ?', [LOGIN_METHOD_KEY]);
}

/**
 * ID session, u které uživatel zrušil omezení seznamu na její oblast.
 *
 * Bez tohohle by se kontext po návratu na seznam znovu nasadil a zrušení by
 * vydrželo jen do přepnutí obrazovky. Drží se jen poslední ID - starší session
 * už žádný kontext nenasazují.
 */
export async function getDismissedSessionAreaContext(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [SESSION_AREA_CONTEXT_DISMISSED_KEY]
  );
  return row?.value?.trim() ? row.value.trim() : null;
}

export async function saveDismissedSessionAreaContext(sessionId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [SESSION_AREA_CONTEXT_DISMISSED_KEY, sessionId]
  );
}

export async function clearDismissedSessionAreaContext(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM app_preferences WHERE key = ?', [
    SESSION_AREA_CONTEXT_DISMISSED_KEY,
  ]);
}
