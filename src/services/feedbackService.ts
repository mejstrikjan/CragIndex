import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getSyncAccount } from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';
import { APP_VERSION, appVersionHeaders } from '../config/appVersion';

/**
 * Odesílání zpětné vazby a hlášení chyb.
 *
 * Jde to i bez přihlášení — kdo narazí na chybu, nemá kvůli jejímu nahlášení
 * nejdřív zakládat účet. Když je uživatel přihlášený, server si jeho účet
 * přiřadí sám z tokenu, takže se tady nic o identitě neposílá.
 *
 * Diagnostika (verze, platforma, model) se přikládá automaticky. Bez ní je
 * hlášení chyby většinou nepoužitelné a uživatel ji z hlavy nenapíše.
 */

export type FeedbackKind = 'bug' | 'idea' | 'other';

export const FEEDBACK_MAX_MESSAGE_LENGTH = 4000;

export interface FeedbackDraft {
  kind: FeedbackKind;
  message: string;
  /** Nepovinný kontakt na odpověď. */
  contactEmail?: string;
  /** Odkud se to posílá, pokud to má smysl rozlišovat. */
  appScreen?: string;
}

export interface FeedbackDiagnostics {
  appVersion: string;
  platform: string;
  osVersion: string;
  deviceModel: string;
}

/** Co se k hlášení přiloží. Ukazuje se i uživateli, ať ví, co odesílá. */
export function collectDiagnostics(): FeedbackDiagnostics {
  return {
    appVersion: APP_VERSION,
    platform: Platform.OS,
    osVersion: String(Platform.Version ?? ''),
    deviceModel: Constants.deviceName ?? '',
  };
}

export async function sendFeedback(draft: FeedbackDraft): Promise<void> {
  const message = draft.message.trim();
  if (!message) {
    throw new Error('Napište prosím, co se stalo.');
  }

  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  if (!serverUrl) {
    throw new Error('Není nastavená adresa serveru, kam zprávu poslat.');
  }

  const diagnostics = collectDiagnostics();
  const headers: Record<string, string> = {
    ...appVersionHeaders(),
    'Content-Type': 'application/json',
  };

  // Token je nepovinný: s ním se hlášení spáruje s účtem, bez něj je anonymní.
  if (account.config.auth_token) {
    headers.Authorization = `Bearer ${account.config.auth_token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${serverUrl}/feedback`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: draft.kind,
        message,
        contactEmail: draft.contactEmail?.trim() || '',
        appScreen: draft.appScreen || '',
        ...diagnostics,
      }),
    });
  } catch (error) {
    throw new Error(
      `Zprávu se nepovedlo odeslat — zkontrolujte připojení. (${String(error)})`
    );
  }

  if (!response.ok) {
    let serverMessage = `HTTP ${response.status}`;
    try {
      const text = await response.text();
      const parsed = text ? JSON.parse(text) : null;
      if (parsed && typeof parsed.message === 'string') {
        serverMessage = parsed.message;
      }
    } catch {
      // Necháme HTTP kód, nic lepšího nemáme.
    }
    throw new Error(serverMessage);
  }
}
