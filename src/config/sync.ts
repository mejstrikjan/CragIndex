export const DEFAULT_SYNC_SERVER_URL =
  process.env.EXPO_PUBLIC_SYNC_SERVER_URL?.trim() || 'https://cragindex-production.up.railway.app';

export function normalizeServerUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

/**
 * Adresy, na kterých server běžel dřív a už neběží.
 *
 * Adresa serveru se ukládá do telefonu při prvním přihlášení, takže změna
 * výchozí adresy se k už přihlášeným nedostane sama. Po přejmenování
 * z OpenClimb zůstala těmhle uživatelům v telefonu stará doména; ta dnes vrací
 * od Railway 404 „Application not found", ověření přihlášení na ní padá
 * a aplikace se tvářila jako napůl odhlášená.
 */
const RETIRED_SYNC_SERVER_URLS = ['https://openclimb-production.up.railway.app'];

/** Uložená adresa serveru; vyřazená se nahradí tou současnou. */
export function resolveStoredServerUrl(value: string | null | undefined): string {
  const normalized = normalizeServerUrl(value || DEFAULT_SYNC_SERVER_URL);
  return RETIRED_SYNC_SERVER_URLS.includes(normalized.toLowerCase())
    ? normalizeServerUrl(DEFAULT_SYNC_SERVER_URL)
    : normalized;
}
