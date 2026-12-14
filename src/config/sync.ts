/**
 * Adresa serveru. Je daná sestavením aplikace a uživatel ji nastavit nemůže;
 * proměnná prostředí slouží jen vývoji proti místnímu serveru.
 */
export const SYNC_SERVER_URL = normalizeServerUrl(
  process.env.EXPO_PUBLIC_SYNC_SERVER_URL?.trim() || 'https://cragindex-production.up.railway.app'
);

export function normalizeServerUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

/**
 * Adresy, na kterých tentýž server běžel dřív.
 *
 * Adresa se dřív ukládala do telefonu při prvním přihlášení. Po přejmenování
 * z OpenClimb tak některým uživatelům zůstala stará doména. Databáze za ní je
 * stejná, takže přihlášení i pozice synchronizace uložené pod starou adresou
 * platí dál.
 */
const RETIRED_SYNC_SERVER_URLS = ['https://openclimb-production.up.railway.app'];

/**
 * Patří uložená adresa současnému serveru?
 *
 * Než adresa přestala jít nastavit, mohl mít uživatel uložený vlastní server.
 * Přihlášení a kurzor z něj na současném serveru neplatí a zahodí se.
 */
export function isCurrentServerUrl(stored: string | null | undefined): boolean {
  if (!stored) {
    return true;
  }
  const normalized = normalizeServerUrl(stored).toLowerCase();
  return (
    normalized === SYNC_SERVER_URL.toLowerCase() || RETIRED_SYNC_SERVER_URLS.includes(normalized)
  );
}
