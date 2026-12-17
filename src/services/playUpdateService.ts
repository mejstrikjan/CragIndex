import { Alert, Platform } from 'react-native';
import { getPlayUpdatePrompt, savePlayUpdatePrompt } from '../database/preferencesRepository';

/**
 * Aktualizace přes Google Play přímo v aplikaci.
 *
 * Při startu se aplikace zeptá Obchodu Play, jestli pro tohle zařízení není
 * novější verze. Když je, Play ukáže vlastní okno s nabídkou aktualizace,
 * stáhne ji na pozadí a aplikace se pak zeptá, jestli se má restartovat.
 *
 * Na rozdíl od pruhu „Je k dispozici nová verze" se tady nic nenastavuje na
 * serveru: co je venku, ví Play sám, včetně toho, jestli je uživatel
 * v betě. Proto to funguje jen u instalace z Obchodu Play. U APK nahraného
 * ručně a ve vývojovém buildu dotaz selže a nic se neukáže.
 *
 * Vynucení minimální verze (viz `appVersionGate.ts`) zůstává beze změny.
 */

type InAppUpdatesModule = typeof import('expo-in-app-updates');

/** Jak dlouho po odmítnutí se stejná verze znovu nenabízí. */
const PROMPT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

let cached: InAppUpdatesModule | null | undefined;
let started = false;

function loadModule(): InAppUpdatesModule | null {
  if (cached !== undefined) {
    return cached;
  }
  if (Platform.OS !== 'android' || __DEV__) {
    cached = null;
    return cached;
  }
  try {
    cached = require('expo-in-app-updates') as InAppUpdatesModule;
  } catch (error) {
    // Starší build bez nativního modulu. Bez nabídky aktualizace se obejde.
    console.warn(
      '[play-update] modul není k dispozici:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
    cached = null;
  }
  return cached;
}

function promptRestart(mod: InAppUpdatesModule): void {
  Alert.alert(
    'Aktualizace je stažená',
    'Nová verze se nainstaluje po restartu aplikace. Vaše data zůstanou.',
    [
      { text: 'Později', style: 'cancel' },
      {
        text: 'Restartovat',
        onPress: () => {
          void mod.completeUpdate().catch((error) => {
            console.warn(
              '[play-update] instalace selhala:',
              error instanceof Error ? error.message : 'neznámá chyba'
            );
          });
        },
      },
    ]
  );
}

/**
 * Zavolat jednou po startu. Nikdy nehází: nabídka aktualizace je doplněk
 * a nesmí aplikaci zdržet ani shodit.
 */
export async function checkPlayUpdateOnStart(): Promise<void> {
  if (started) {
    return;
  }
  started = true;

  const mod = loadModule();
  if (!mod) {
    return;
  }

  try {
    mod.addUpdateListener('updateDownloaded', () => promptRestart(mod));

    const info = await mod.checkForUpdate();
    if (!info.updateAvailable) {
      return;
    }

    // Staženo už z minula (uživatel zvolil „Později" nebo aplikaci zavřel).
    if (info.readyToInstall) {
      promptRestart(mod);
      return;
    }

    if (!info.updateInProgress) {
      if (!info.flexibleAllowed) {
        return;
      }
      const version = info.storeVersion ?? '';
      const last = await getPlayUpdatePrompt();
      if (last && last.version === version && Date.now() - last.at < PROMPT_COOLDOWN_MS) {
        return;
      }
      await savePlayUpdatePrompt({ version, at: Date.now() });
    }

    // Bez `autoComplete` by se aplikace restartovala sama, jakmile se
    // stahování dokončí - třeba uprostřed zapisování výstupu.
    await mod.startUpdate(false, { autoComplete: false });
  } catch (error) {
    console.warn(
      '[play-update] kontrola aktualizace selhala:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
}
