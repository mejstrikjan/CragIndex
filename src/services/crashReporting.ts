import { Platform } from 'react-native';
import * as Updates from 'expo-updates';

/**
 * Hlášení pádů přes Firebase Crashlytics.
 *
 * Neošetřené JS výjimky a odmítnuté promise chytá knihovna sama, jakmile se
 * poprvé zavolá `getCrashlytics()`. Tady je navíc jen to, co si sama
 * nezjistí: které OTA aktualizace se pád týká, a ruční hlášení chyb, které
 * aplikace zachytila a přežila (typicky `AppErrorBoundary`).
 *
 * Do hlášení se schválně neposílá identita uživatele ani obsah deníku.
 *
 * Firebase je nastavený jen pro Android (`google-services.json`). Jinde se
 * modul vůbec nenačte a všechna volání jsou tichá. V debug buildu knihovna
 * sběr sama vypíná.
 */

type CrashlyticsModule = typeof import('@react-native-firebase/crashlytics');

let cached: CrashlyticsModule | null | undefined;

function loadModule(): CrashlyticsModule | null {
  if (cached !== undefined) {
    return cached;
  }
  if (Platform.OS !== 'android') {
    cached = null;
    return cached;
  }
  try {
    cached = require('@react-native-firebase/crashlytics') as CrashlyticsModule;
  } catch (error) {
    // Starý dev klient bez nativního modulu. Hlášení pádů není důvod, aby
    // kvůli němu appka nenaběhla.
    console.warn(
      '[crash] Crashlytics není k dispozici:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
    cached = null;
  }
  return cached;
}

/** Zavolat co nejdřív po startu, ať se stihnou zachytit i rané pády. */
export function initCrashReporting(): void {
  const mod = loadModule();
  if (!mod) {
    return;
  }
  try {
    const crashlytics = mod.getCrashlytics();
    // Verzi a versionCode zná Crashlytics z balíčku. OTA aktualizaci ne,
    // a bez ní by nešlo poznat, jestli pád patří k buildu, nebo až k updatu.
    void mod.setAttributes(crashlytics, {
      ota_update_id: Updates.updateId ?? 'embedded',
      ota_channel: Updates.channel ?? 'none',
    });
  } catch (error) {
    console.warn(
      '[crash] inicializace selhala:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
}

/** Nahlásí chybu, kterou aplikace zachytila a běží dál. */
export function reportError(error: unknown, context?: string): void {
  const mod = loadModule();
  if (!mod) {
    return;
  }
  try {
    const crashlytics = mod.getCrashlytics();
    if (context) {
      mod.log(crashlytics, context);
    }
    mod.recordError(crashlytics, error instanceof Error ? error : new Error(String(error)));
  } catch {
    // Hlášení chyby nesmí samo shodit aplikaci.
  }
}
