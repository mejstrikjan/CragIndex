import { APP_VERSION, compareVersions } from '../config/appVersion';
import { findReleaseNote, type ReleaseNote } from '../config/releaseNotes';
import { getLastSeenVersion, saveLastSeenVersion } from '../database/preferencesRepository';

/**
 * Rozhoduje, kdy po aktualizaci ukázat novinky.
 *
 * Pravidlo je jednoduché: novinky patří tomu, kdo appku **aktualizoval**.
 * Čerstvá instalace je nedostane — pro ni se nic nezměnilo a „co je nového"
 * by bylo bez kontextu. Ukazují se právě jednou; i když je uživatel zavře,
 * verze je zapsaná a podruhé nevyskočí.
 */

export interface ReleaseNotesDecision {
  /** Novinky k zobrazení, nebo `null` když se nic ukazovat nemá. */
  note: ReleaseNote | null;
  /** Z jaké verze se aktualizovalo. `null` u čerstvé instalace. */
  previousVersion: string | null;
}

/**
 * Zjistí, jestli se mají novinky ukázat, a **rovnou si poznamená** aktuální
 * verzi jako viděnou.
 *
 * Zápis se dělá hned, ne až po zavření panelu: když appku uživatel zabije
 * s panelem otevřeným, je lepší novinky jednou nezobrazit než je mít na očích
 * při každém dalším spuštění.
 */
export async function resolveReleaseNotesOnStartup(): Promise<ReleaseNotesDecision> {
  const previousVersion = await getLastSeenVersion();
  await saveLastSeenVersion(APP_VERSION);

  // Čerstvá instalace: není z čeho aktualizovat.
  if (!previousVersion) {
    return { note: null, previousVersion: null };
  }

  // Stejná verze, nebo i downgrade — v obou případech není co oslavovat.
  if (compareVersions(previousVersion, APP_VERSION) >= 0) {
    return { note: null, previousVersion };
  }

  return { note: findReleaseNote(APP_VERSION), previousVersion };
}

/**
 * Novinky k aktuální verzi bez ohledu na to, jestli už je uživatel viděl.
 * Pro opakované prohlédnutí z nastavení.
 */
export function getCurrentReleaseNote(): ReleaseNote | null {
  return findReleaseNote(APP_VERSION);
}
