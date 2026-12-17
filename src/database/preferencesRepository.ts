import { getDatabase } from './database';

export type ThemePreference = 'light' | 'dark' | 'system';
export type LoginMethod = 'password' | 'google';

const THEME_PREFERENCE_KEY = 'theme_preference';
const PUSH_TOKEN_KEY = 'push_token';
const LAST_SEEN_VERSION_KEY = 'last_seen_version';
const LOGIN_METHOD_KEY = 'login_method';
const AREA_MODE_AREA_KEY = 'area_mode_area_id';
const AREA_SESSION_PROMPT_KEY = 'area_mode_session_prompt_answered';
const ADMIN_MODE_KEY = 'admin_mode_enabled';
const PENDING_AREA_PUBLISH_KEY = 'pending_area_publish_ids';
const PLAY_UPDATE_PROMPT_KEY = 'play_update_prompt';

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
 * Oblast, ve které uživatel právě je (režim oblasti).
 *
 * Ukládá se do databáze, a ne jen do stavu komponenty, protože pod skalami se
 * aplikace zavírá a znovu otevírá pořád - a kdo zavřel appku v Hřensku, je po
 * jejím otevření pořád v Hřensku. Restartem se tedy režim neztrácí.
 *
 * Je to schválně oddělené od aktivní session: v oblasti jde být i bez session
 * („jen se rozhlédnu") a session může přežít odchod z oblasti.
 */
export async function getAreaModeAreaId(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [AREA_MODE_AREA_KEY]
  );
  return row?.value?.trim() ? row.value.trim() : null;
}

export async function saveAreaModeAreaId(areaId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [AREA_MODE_AREA_KEY, areaId]
  );
}

export async function clearAreaModeAreaId(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM app_preferences WHERE key = ?', [AREA_MODE_AREA_KEY]);
}

/**
 * ID oblasti, u které už uživatel na nabídku session odpověděl.
 *
 * Nabídka „Lezeš tady?" se ukazuje jednou při vstupu do oblasti. Bez
 * zapamatování by vyskočila při každém návratu na rozcestník, což je přesně ta
 * otravnost, kvůli které lidi takové dialogy nenávidí. Maže se při odchodu
 * z oblasti, takže příští příchod se zeptá znovu.
 */
export async function getAreaSessionPromptAnswered(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [AREA_SESSION_PROMPT_KEY]
  );
  return row?.value?.trim() ? row.value.trim() : null;
}

export async function saveAreaSessionPromptAnswered(areaId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [AREA_SESSION_PROMPT_KEY, areaId]
  );
}

export async function clearAreaSessionPromptAnswered(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM app_preferences WHERE key = ?', [AREA_SESSION_PROMPT_KEY]);
}

/**
 * Je zapnutý admin režim?
 *
 * Drží se stejně jako režim oblasti, tedy přes restart: kdo zavřel aplikaci
 * ve frontě návrhů, má ji po otevření zase před sebou. Sám o sobě nic
 * neodemyká — pořád platí, co řekne server o roli. Tohle je jen „chci teď
 * vidět moderaci místo svého deníku".
 */
export async function getAdminModeEnabled(): Promise<boolean> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [ADMIN_MODE_KEY]
  );
  return row?.value === 'true';
}

export async function saveAdminModeEnabled(enabled: boolean): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [ADMIN_MODE_KEY, enabled ? 'true' : 'false']
  );
}

/**
 * Oblasti, které čekají na zveřejnění do katalogu.
 *
 * Oblast se zveřejňuje hned po založení, jenže v tu chvíli nemusí být síť.
 * ID se proto odloží sem a odešle ho až synchronizace. Seznam je krátký
 * (oblasti se nezakládají po desítkách), takže stačí jeden řádek s JSONem.
 */
export async function getPendingAreaPublishIds(): Promise<string[]> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [PENDING_AREA_PUBLISH_KEY]
  );
  if (!row?.value) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(row.value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

async function savePendingAreaPublishIds(ids: string[]): Promise<void> {
  const db = await getDatabase();
  if (ids.length === 0) {
    await db.runAsync('DELETE FROM app_preferences WHERE key = ?', [PENDING_AREA_PUBLISH_KEY]);
    return;
  }
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [PENDING_AREA_PUBLISH_KEY, JSON.stringify(ids)]
  );
}

export async function queueAreaForPublish(areaId: string): Promise<void> {
  const ids = await getPendingAreaPublishIds();
  if (!ids.includes(areaId)) {
    await savePendingAreaPublishIds([...ids, areaId]);
  }
}

export async function unqueueAreaForPublish(areaId: string): Promise<void> {
  const ids = await getPendingAreaPublishIds();
  if (ids.includes(areaId)) {
    await savePendingAreaPublishIds(ids.filter((id) => id !== areaId));
  }
}

/**
 * Kdy a pro kterou verzi se naposledy ukázala nabídka aktualizace z Obchodu
 * Play. Hlídá, aby okno neskákalo při každém spuštění, když ho uživatel zavřel.
 */
export interface PlayUpdatePrompt {
  /** `versionCode` nabízené verze, jak ho hlásí Play. */
  version: string;
  /** Čas zobrazení v milisekundách. */
  at: number;
}

export async function getPlayUpdatePrompt(): Promise<PlayUpdatePrompt | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    [PLAY_UPDATE_PROMPT_KEY]
  );
  if (!row?.value) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<PlayUpdatePrompt> | null;
    return parsed && typeof parsed.version === 'string' && typeof parsed.at === 'number'
      ? { version: parsed.version, at: parsed.at }
      : null;
  } catch {
    return null;
  }
}

export async function savePlayUpdatePrompt(prompt: PlayUpdatePrompt): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO app_preferences (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [PLAY_UPDATE_PROMPT_KEY, JSON.stringify(prompt)]
  );
}
