import Constants from 'expo-constants';

/**
 * Verze aplikace a porovnávání verzí.
 *
 * Verze se posílá na server v hlavičce `X-App-Version` při každém volání.
 * Server má nastavenou nejnižší povolenou verzi a starší klienty odmítne
 * s 426 Upgrade Required — klient i server si drží společný kontrakt (sync,
 * katalog, fotky) a stará aplikace by na nové odpovědi reagovala rozbitě.
 *
 * Zdrojem pravdy je `version` v `app.json`, takže se verze zvedá na jednom
 * místě a nikde se nepíše ručně.
 */

export const APP_VERSION_HEADER = 'X-App-Version';

export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0';

/** Hlavička s verzí pro přidání k requestu. */
export function appVersionHeaders(): Record<string, string> {
  return { [APP_VERSION_HEADER]: APP_VERSION };
}

/**
 * Porovná verze `x.y.z`: <0, 0, >0 jako každý comparator.
 *
 * Předvolba (`2.2.0-beta.1`) se zahazuje, chybějící části jsou nuly — tedy
 * `2.2` == `2.2.0`. Musí to odpovídat `sync-server/app-version.js`, jinak by
 * klient tvrdil něco jiného než server.
 */
export function compareVersions(left: string, right: string): number {
  const leftParts = parseVersion(left);
  const rightParts = parseVersion(right);

  for (let index = 0; index < 3; index += 1) {
    const difference = leftParts[index] - rightParts[index];
    if (difference !== 0) {
      return difference < 0 ? -1 : 1;
    }
  }

  return 0;
}

export function parseVersion(value: string): [number, number, number] {
  const normalized = normalizeVersionString(value);
  const core = normalized.split('-')[0];
  const parts = core.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });

  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function normalizeVersionString(value: string | null | undefined): string {
  if (typeof value !== 'string') {
    return '';
  }
  const match = /^v?(\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?)$/.exec(value.trim());
  return match ? match[1] : '';
}

/** Je `version` aspoň `minimum`? Nesmyslné minimum nic neblokuje. */
export function isVersionAtLeast(version: string, minimum: string): boolean {
  if (!normalizeVersionString(minimum)) {
    return true;
  }
  return compareVersions(version, minimum) >= 0;
}
