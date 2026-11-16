import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getSyncAccount } from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';
import { APP_VERSION, appVersionHeaders } from '../config/appVersion';
import {
  countQueuedFeedback,
  deleteQueuedFeedback,
  enqueueFeedback,
  getQueuedFeedback,
  recordFeedbackAttempt,
  type QueuedFeedback,
} from '../database/feedbackQueueRepository';

/**
 * Odesílání zpětné vazby a hlášení chyb.
 *
 * Zpráva se **vždycky nejdřív uloží do lokální fronty** a teprve pak se zkusí
 * odeslat. Aplikace je offline-first a na chybu se narazí klidně na skále bez
 * signálu — uživatel tedy zprávu napíše jednou a odejde, až bude síť. Fronta
 * se zkouší vyprázdnit při startu aplikace a po každém novém hlášení.
 *
 * Odeslání nevyžaduje přihlášení. Když uživatel přihlášený je, přiloží se
 * token a server si účet spáruje sám — appka o identitě neposílá nic.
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

export interface SubmitFeedbackResult {
  /** `true` = odešlo hned, `false` = leží ve frontě a odejde později. */
  delivered: boolean;
  /** Kolik zpráv ve frontě ještě čeká. */
  pendingCount: number;
  /** Proč to nešlo hned. Jen pro informaci, zpráva není ztracená. */
  reason?: string;
}

export interface FlushFeedbackResult {
  sent: number;
  /** Hlášení, která server trvale odmítl — z fronty mizí, nemá smysl je opakovat. */
  rejected: number;
  pendingCount: number;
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

export async function getPendingFeedbackCount(): Promise<number> {
  return countQueuedFeedback();
}

/**
 * Uloží zprávu do fronty a hned zkusí odeslat.
 *
 * Nikdy nehodí výjimku kvůli síti — zpráva je v tu chvíli už bezpečně
 * v zařízení a volající má podle `delivered` poznat, co napsat uživateli.
 */
export async function submitFeedback(draft: FeedbackDraft): Promise<SubmitFeedbackResult> {
  const message = draft.message.trim();
  if (!message) {
    throw new Error('Napište prosím, co se stalo.');
  }

  const diagnostics = collectDiagnostics();
  const queuedId = await enqueueFeedback({
    kind: draft.kind,
    message,
    contact_email: draft.contactEmail?.trim() ?? '',
    app_screen: draft.appScreen ?? '',
    app_version: diagnostics.appVersion,
    platform: diagnostics.platform,
    os_version: diagnostics.osVersion,
    device_model: diagnostics.deviceModel,
  });

  const attempt = await deliverQueuedItem(queuedId, message, draft, diagnostics);

  return {
    delivered: attempt.delivered,
    pendingCount: await countQueuedFeedback(),
    reason: attempt.reason,
  };
}

async function deliverQueuedItem(
  queuedId: string,
  message: string,
  draft: FeedbackDraft,
  diagnostics: FeedbackDiagnostics
): Promise<{ delivered: boolean; reason?: string }> {
  const item: QueuedFeedback = {
    id: queuedId,
    kind: draft.kind,
    message,
    contact_email: draft.contactEmail?.trim() ?? '',
    app_screen: draft.appScreen ?? '',
    app_version: diagnostics.appVersion,
    platform: diagnostics.platform,
    os_version: diagnostics.osVersion,
    device_model: diagnostics.deviceModel,
    created_at: new Date().toISOString(),
    attempt_count: 0,
    last_attempt_at: null,
    last_error: '',
  };

  const outcome = await postQueuedFeedback(item);

  if (outcome.kind === 'sent') {
    await deleteQueuedFeedback(queuedId);
    return { delivered: true };
  }

  if (outcome.kind === 'rejected') {
    // Server tuhle zprávu nikdy nepřijme, opakování nemá smysl.
    await deleteQueuedFeedback(queuedId);
    return { delivered: false, reason: outcome.reason };
  }

  await recordFeedbackAttempt(queuedId, outcome.reason);
  return { delivered: false, reason: outcome.reason };
}

/**
 * Zkusí odeslat, co leží ve frontě.
 *
 * Při první přechodné chybě (síť, server) se zastaví — když neprojde jedna
 * zpráva, neprojde ani zbytek a nemá smysl mlít naprázdno. Trvale odmítnuté
 * zprávy se zahodí, jinak by se zkoušely při každém startu znovu.
 */
export async function flushFeedbackQueue(): Promise<FlushFeedbackResult> {
  const queued = await getQueuedFeedback();
  let sent = 0;
  let rejected = 0;

  for (const item of queued) {
    const outcome = await postQueuedFeedback(item);

    if (outcome.kind === 'sent') {
      await deleteQueuedFeedback(item.id);
      sent += 1;
      continue;
    }

    if (outcome.kind === 'rejected') {
      await deleteQueuedFeedback(item.id);
      rejected += 1;
      continue;
    }

    await recordFeedbackAttempt(item.id, outcome.reason);
    break;
  }

  return { sent, rejected, pendingCount: await countQueuedFeedback() };
}

type PostOutcome =
  | { kind: 'sent' }
  /** Trvalá chyba: zpráva je vadná a server ji nepřijme ani později. */
  | { kind: 'rejected'; reason: string }
  /** Přechodná chyba: síť, server, limit. Zkusíme znovu. */
  | { kind: 'retry'; reason: string };

async function postQueuedFeedback(item: QueuedFeedback): Promise<PostOutcome> {
  let serverUrl = '';
  let authToken = '';

  try {
    const account = await getSyncAccount();
    serverUrl = normalizeServerUrl(account.config.server_url);
    authToken = account.config.auth_token ?? '';
  } catch (error) {
    return { kind: 'retry', reason: `Nepovedlo se přečíst nastavení serveru: ${String(error)}` };
  }

  if (!serverUrl) {
    return { kind: 'retry', reason: 'Není nastavená adresa serveru, kam zprávu poslat.' };
  }

  const headers: Record<string, string> = {
    ...appVersionHeaders(),
    'Content-Type': 'application/json',
  };

  // Token je nepovinný: s ním se hlášení spáruje s účtem, bez něj je anonymní.
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${serverUrl}/feedback`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: item.kind,
        message: item.message,
        contactEmail: item.contact_email,
        appScreen: item.app_screen,
        appVersion: item.app_version,
        platform: item.platform,
        osVersion: item.os_version,
        deviceModel: item.device_model,
      }),
    });
  } catch (error) {
    return { kind: 'retry', reason: `Server není dostupný: ${String(error)}` };
  }

  const verdict = classifyFeedbackHttpStatus(response.status);
  if (verdict === 'sent') {
    return { kind: 'sent' };
  }

  return { kind: verdict, reason: await readServerMessage(response) };
}

/**
 * Stavové kódy, po kterých zprávu z fronty zahodíme.
 *
 * Jen ty, které znamenají, že je **vadná sama zpráva** — tu žádné opakování
 * nespraví a bez tohohle by se zkoušela při každém startu aplikace donekonečna.
 */
const PERMANENTLY_INVALID_STATUSES = new Set([
  400, // neprošla validace (krátký nebo dlouhý text)
  413, // tělo nad limit
  422, // nezpracovatelný obsah
]);

/**
 * Co s odpovědí serveru udělat.
 *
 * Default je **zkusit znovu**, a to schválně: zahodit uživateli hlášení chyby
 * je horší než poslat jeden request navíc při spuštění. Takže `426` (stará
 * verze), `401` nebo `404` zprávu ve frontě nechají — po aktualizaci aplikace
 * nebo opravě adresy serveru odejde. Zahazuje se jen vadný obsah.
 */
export function classifyFeedbackHttpStatus(status: number): 'sent' | 'rejected' | 'retry' {
  if (status >= 200 && status < 300) {
    return 'sent';
  }
  if (PERMANENTLY_INVALID_STATUSES.has(status)) {
    return 'rejected';
  }
  return 'retry';
}

async function readServerMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    const parsed = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed.message === 'string') {
      return parsed.message;
    }
  } catch {
    // Necháme HTTP kód, nic lepšího nemáme.
  }
  return `HTTP ${response.status}`;
}
