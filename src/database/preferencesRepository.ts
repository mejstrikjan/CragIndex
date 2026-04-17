import { getDatabase } from './database';

export type ThemePreference = 'light' | 'dark';

const THEME_PREFERENCE_KEY = 'theme_preference';
const PUSH_TOKEN_KEY = 'push_token';

export async function getThemePreference(): Promise<ThemePreference> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [THEME_PREFERENCE_KEY]
  );

  return row?.value === 'dark' ? 'dark' : 'light';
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
