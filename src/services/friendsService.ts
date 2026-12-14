import { getSyncAccount } from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';
import { appVersionHeaders } from '../config/appVersion';
import {
  getActiveSessionSummary,
  getLatestSessionSummary,
  SessionSummary,
} from '../database/sessionRepository';

/**
 * Přátelé a propojené session.
 *
 * Všechno tu jde rovnou na server a nic se neukládá do telefonu. Je to
 * záměr: cizí výstupy v lokální databázi by se musely mazat při odebrání
 * přítele, při blokaci i při smazání jeho účtu, a stačila by jedna chyba,
 * aby v telefonu zůstalo něco, co už uživatel vidět nemá.
 */

export interface Friend {
  userId: string;
  username: string;
  since: string | null;
}

export interface SessionInvite {
  groupId: string;
  invitedAt: string | null;
  invitedBy: { userId: string; username: string };
}

export interface FriendsOverview {
  code: string;
  qrPayload: string;
  friends: Friend[];
  blocked: Friend[];
  invites: SessionInvite[];
}

export interface LinkedSessionSummary {
  groupId: string;
  sessionId: string;
  joinedAt: string | null;
  friendCount: number;
}

export interface SharedAscent {
  id: string;
  routeName: string;
  grade: string;
  gradeSystem: string;
  routeType: string;
  style: string;
  success: boolean;
  date: string;
  createdAt: string | null;
}

export interface LinkedSessionMember {
  userId: string;
  username: string;
  isMe: boolean;
  status: 'invited' | 'joined';
  joinedAt: string | null;
  session: {
    name: string;
    date: string;
    areaName: string;
    startedAt: string | null;
    endedAt: string | null;
    active: boolean;
  } | null;
  ascents: SharedAscent[];
}

export interface LinkedSessionDetail {
  groupId: string;
  members: LinkedSessionMember[];
  /** Účastníci, které pozval někdo jiný a nejsou to moji přátelé. */
  hiddenMemberCount: number;
}

/** Předpona textu v QR kódu. Musí odpovídat `FRIEND_QR_PREFIX` na serveru. */
export const FRIEND_QR_PREFIX = 'cragindex:friend:';

/** Kód pro zobrazení: `ABCDEFGH` → `ABCD-EFGH`, ať se dá přečíst nahlas. */
export function formatFriendCode(code: string): string {
  const clean = code.replace(/[\s-]/g, '').toUpperCase();
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

/**
 * Vytáhne kód přítele z naskenovaného textu.
 *
 * Bere jen text s naší předponou. Cizí QR kód (jízdenka, odkaz na web) vrátí
 * `null`, aby se obsah neznámého kódu neposílal na server.
 */
export function parseFriendQrPayload(data: string): string | null {
  const trimmed = typeof data === 'string' ? data.trim() : '';
  if (!trimmed.toLowerCase().startsWith(FRIEND_QR_PREFIX)) {
    return null;
  }
  const code = trimmed.slice(FRIEND_QR_PREFIX.length).replace(/[\s-]/g, '').toUpperCase();
  return /^[A-Z0-9]{8}$/.test(code) ? code : null;
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  let response: Response;
  try {
    response = await fetch(`${serverUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...appVersionHeaders(),
        Authorization: `Bearer ${account.config.auth_token}`,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new Error('Server není dostupný. Přátelé a společné session potřebují připojení.');
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      payload && typeof payload.message === 'string' && payload.message
        ? payload.message
        : `Požadavek selhal (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

export function fetchFriendsOverview(): Promise<FriendsOverview> {
  return request<FriendsOverview>('/friends');
}

export async function addFriendByCode(code: string): Promise<{ created: boolean; friend: Friend }> {
  return request('/friends', { method: 'POST', body: { code } });
}

export function regenerateFriendCode(): Promise<{ code: string; qrPayload: string }> {
  return request('/friends/code', { method: 'POST', body: {} });
}

export async function removeFriend(userId: string): Promise<void> {
  await request(`/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

export async function blockUser(userId: string): Promise<void> {
  await request(`/friends/${encodeURIComponent(userId)}/block`, { method: 'POST', body: {} });
}

export async function unblockUser(userId: string): Promise<void> {
  await request(`/friends/${encodeURIComponent(userId)}/block`, { method: 'DELETE' });
}

export async function reportUser(userId: string, reason: string): Promise<void> {
  await request(`/friends/${encodeURIComponent(userId)}/report`, {
    method: 'POST',
    body: { reason },
  });
}

export async function fetchLinkedSessions(): Promise<LinkedSessionSummary[]> {
  const response = await request<{ items: LinkedSessionSummary[] }>('/linked-sessions');
  return Array.isArray(response.items) ? response.items : [];
}

export function inviteFriendsToSession(
  sessionId: string,
  friendUserIds: string[]
): Promise<{ groupId: string; invitedUserIds: string[] }> {
  return request('/linked-sessions', { method: 'POST', body: { sessionId, friendUserIds } });
}

export async function joinLinkedSession(groupId: string, sessionId: string): Promise<void> {
  await request(`/linked-sessions/${encodeURIComponent(groupId)}/join`, {
    method: 'POST',
    body: { sessionId },
  });
}

/** Odmítne pozvánku nebo odejde ze skupiny. */
export async function leaveLinkedSession(groupId: string): Promise<void> {
  await request(`/linked-sessions/${encodeURIComponent(groupId)}`, { method: 'DELETE' });
}

export function fetchLinkedSessionDetail(groupId: string): Promise<LinkedSessionDetail> {
  return request<LinkedSessionDetail>(`/linked-sessions/${encodeURIComponent(groupId)}`);
}

/**
 * Session, kterou dává smysl propojit: běžící, a když žádná neběží, tak
 * poslední. Dodatečné propojení je důležité - pod skálou často není signál
 * a pozvánka se vyřídí až večer.
 */
export async function getSessionToLink(): Promise<SessionSummary | null> {
  return (await getActiveSessionSummary()) ?? (await getLatestSessionSummary());
}
