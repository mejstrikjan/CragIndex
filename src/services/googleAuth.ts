import type {
  GoogleSignin as GoogleSigninType,
  isErrorWithCode as isErrorWithCodeType,
  isSuccessResponse as isSuccessResponseType,
  statusCodes as statusCodesType,
} from '@react-native-google-signin/google-signin';
import {
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_WEB_CLIENT_ID,
  IS_GOOGLE_SIGN_IN_CONFIGURED,
} from '../config/googleAuth';

/** Uživatel dialog zavřel - není to chyba, jen se nic nestalo. */
export class GoogleSignInCancelledError extends Error {
  constructor() {
    super('Přihlášení přes Google bylo zrušeno.');
    this.name = 'GoogleSignInCancelledError';
  }
}

interface GoogleSignInModule {
  GoogleSignin: typeof GoogleSigninType;
  isErrorWithCode: typeof isErrorWithCodeType;
  isSuccessResponse: typeof isSuccessResponseType;
  statusCodes: typeof statusCodesType;
}

let cachedModule: GoogleSignInModule | null = null;
let configured = false;

/**
 * Nativní modul se načítá líně.
 *
 * Balíček volá `TurboModuleRegistry.getEnforcing` už při importu, takže
 * staticky importovaný by shodil celou appku při startu v buildu, kde nativní
 * část chybí. Takhle se ho dotkneme teprve ve chvíli, kdy uživatel na tlačítko
 * fakt klikne - a to se stane jen při zapnutém `IS_GOOGLE_SIGN_IN_CONFIGURED`.
 */
function loadGoogleSignInModule(): GoogleSignInModule {
  if (cachedModule) {
    return cachedModule;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedModule = require('@react-native-google-signin/google-signin') as GoogleSignInModule;
  } catch {
    throw new Error(
      'Nativní modul pro přihlášení přes Google v tomto buildu chybí. ' +
        'Je potřeba znovu vytvořit nativní projekt (expo prebuild).'
    );
  }

  return cachedModule;
}

function ensureConfigured(): GoogleSignInModule {
  if (!IS_GOOGLE_SIGN_IN_CONFIGURED) {
    throw new Error('Přihlášení přes Google není v této verzi aplikace dostupné.');
  }

  const module = loadGoogleSignInModule();

  if (!configured) {
    module.GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      ...(GOOGLE_IOS_CLIENT_ID ? { iosClientId: GOOGLE_IOS_CLIENT_ID } : {}),
      // Server potřebuje jen identitu, žádná Google API za uživatele nevoláme.
      scopes: ['email', 'profile'],
      offlineAccess: false,
    });
    configured = true;
  }

  return module;
}

/**
 * Otevře nativní výběr Google účtu a vrátí ID token pro náš sync server.
 * Vyhodí `GoogleSignInCancelledError`, když uživatel výběr zruší.
 */
export async function signInWithGoogle(): Promise<string> {
  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = ensureConfigured();

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

    // Odhlášení před každým pokusem, aby šel účet přepnout a token byl svěží.
    await GoogleSignin.signOut().catch(() => undefined);

    const response = await GoogleSignin.signIn();

    if (!isSuccessResponse(response)) {
      throw new GoogleSignInCancelledError();
    }

    const idToken = response.data.idToken?.trim();
    if (!idToken) {
      throw new Error(
        'Google nevrátil ID token. Zkontrolujte, že webClientId odpovídá projektu v Google Cloud.'
      );
    }

    return idToken;
  } catch (error) {
    if (error instanceof GoogleSignInCancelledError) {
      throw error;
    }

    if (isErrorWithCode(error)) {
      switch (error.code) {
        case statusCodes.SIGN_IN_CANCELLED:
          throw new GoogleSignInCancelledError();
        case statusCodes.IN_PROGRESS:
          throw new Error('Přihlášení přes Google už probíhá.');
        case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
          throw new Error('Na tomto zařízení chybí Google Play services.');
        default:
          // DEVELOPER_ERROR = špatné SHA-1 nebo package name v Google Cloud konzoli.
          throw new Error(`Přihlášení přes Google selhalo (${error.code}): ${error.message}`);
      }
    }

    throw error;
  }
}

/**
 * Po odhlášení z appky zahodíme i lokální Google session.
 *
 * Volá se z `logoutSyncAccount()`, tedy i u účtů přihlášených heslem - proto
 * se při vypnutém Google loginu musí tiše vrátit a nikdy nic nevyhodit.
 */
export async function signOutFromGoogle(): Promise<void> {
  if (!IS_GOOGLE_SIGN_IN_CONFIGURED || !configured) {
    return;
  }

  try {
    const { GoogleSignin } = loadGoogleSignInModule();
    await GoogleSignin.signOut();
  } catch {
    // Odhlášení z Googlu je best effort, lokální session mažeme vždy.
  }
}
