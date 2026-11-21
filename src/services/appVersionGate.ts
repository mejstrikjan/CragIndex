import {
  APP_VERSION,
  appVersionHeaders,
  isVersionAtLeast,
  normalizeVersionString,
} from '../config/appVersion';

/**
 * Hlídání nejnižší povolené verze aplikace na straně klienta.
 *
 * Server starší klienty odmítá sám (426 Upgrade Required), ale uživateli je
 * potřeba říct, co se děje, místo aby mu u každé akce vyskočila chyba. Proto
 * se sem sbíhají dvě cesty:
 *
 *   1. `checkAppVersionRequirement()` se zeptá serveru při startu
 *   2. jakýkoli request, kterému server vrátí 426, to ohlásí sem
 *
 * Výsledek si drží modul a `AppVersionProvider` na něj přepne obrazovku.
 */

export interface AppVersionRequirement {
  minVersion: string;
  latestVersion?: string;
  enforced: boolean;
  updateUrl: string | null;
}

export interface AppVersionStatus {
  supported: boolean;
  appVersion: string;
  minVersion: string | null;
  /**
   * Nejnovější vydaná verze podle serveru.
   *
   * Oddělené od `minVersion` schválně: aplikace může být plně podporovaná
   * a přesto zastaralá. Podle tohohle se ve schránce ukáže pruh, že je něco
   * nového, aniž by se aktualizace vynucovala.
   */
  latestVersion: string | null;
  updateUrl: string | null;
}

const SUPPORTED: AppVersionStatus = {
  supported: true,
  appVersion: APP_VERSION,
  minVersion: null,
  latestVersion: null,
  updateUrl: null,
};

let status: AppVersionStatus = SUPPORTED;
let listeners: Array<(value: AppVersionStatus) => void> = [];

export function getAppVersionStatus(): AppVersionStatus {
  return status;
}

export function addAppVersionListener(listener: (value: AppVersionStatus) => void): () => void {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
  };
}

/**
 * Označí aplikaci za nepodporovanou. Volá se z fetch vrstvy při 426 a po
 * kontrole na startu. Jednou nastavený stav se nevrací zpět sám — server už
 * řekl ne a bez aktualizace se to nezmění.
 */
export function reportUnsupportedAppVersion(options: {
  minVersion?: string | null;
  updateUrl?: string | null;
} = {}): void {
  const next: AppVersionStatus = {
    supported: false,
    appVersion: APP_VERSION,
    minVersion: normalizeVersionString(options.minVersion) || status.minVersion,
    latestVersion: status.latestVersion,
    updateUrl: options.updateUrl ?? status.updateUrl,
  };

  if (status.supported === false && status.minVersion === next.minVersion) {
    return;
  }

  status = next;
  listeners.forEach((listener) => {
    try {
      listener(status);
    } catch (error) {
      console.warn('[app-version] listener failed:', error);
    }
  });
}

/**
 * Zeptá se serveru na nejnižší povolenou verzi.
 *
 * Když server neodpoví (offline, starší server bez tohohle endpointu),
 * aplikace běží dál. Je to offline-first appka a nedostupný server nesmí
 * znamenat zamčenou appku — vynucení si server stejně ohlídá sám u každého
 * požadavku.
 */
export async function checkAppVersionRequirement(serverUrl: string): Promise<AppVersionStatus> {
  if (!serverUrl.trim()) {
    return status;
  }

  try {
    const response = await fetch(`${serverUrl.replace(/\/+$/, '')}/app-version`, {
      headers: appVersionHeaders(),
    });

    if (response.status === 426) {
      const payload = await safeJson(response);
      reportUnsupportedAppVersion({
        minVersion: typeof payload?.minVersion === 'string' ? payload.minVersion : null,
      });
      return status;
    }

    if (!response.ok) {
      return status;
    }

    const payload = (await safeJson(response)) as Partial<AppVersionRequirement> | null;

    // Nejnovější verzi si pamatujeme vždycky, i když se nic nevynucuje -
    // právě to je případ „vyšla nová verze, ale nemusíš hned".
    const latestVersion = normalizeVersionString(payload?.latestVersion);
    if (latestVersion && !isVersionAtLeast(APP_VERSION, latestVersion)) {
      status = {
        ...status,
        latestVersion,
        updateUrl: payload?.updateUrl ?? status.updateUrl,
      };
      listeners.forEach((listener) => listener(status));
    }

    const minVersion = normalizeVersionString(payload?.minVersion);
    if (!minVersion || payload?.enforced === false) {
      return status;
    }

    if (!isVersionAtLeast(APP_VERSION, minVersion)) {
      reportUnsupportedAppVersion({
        minVersion,
        updateUrl: payload?.updateUrl ?? null,
      });
    }

    return status;
  } catch {
    // Offline nebo starší server: necháme aplikaci být.
    return status;
  }
}

async function safeJson(response: Response): Promise<any | null> {
  try {
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}
