import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { IconName } from '../components/Icon';
import {
  Notification,
  NotificationChannels,
  NotificationPreferences,
  WatchlistItem,
  WatchlistEntityType,
  WatchlistFeedItem,
} from '../types';
import { getSyncAccount } from '../database/syncRepository';
import {
  clearStoredPushToken,
  getStoredPushToken,
  saveStoredPushToken,
} from '../database/preferencesRepository';
import { normalizeServerUrl } from '../config/sync';
import { appVersionHeaders } from '../config/appVersion';

interface NotificationsResponse {
  items: Notification[];
}

interface UnreadCountResponse {
  count: number;
}

interface NotificationHistoryResponse {
  items: Notification[];
  total: number;
}

interface NotificationResponse {
  item: Notification;
}

interface PreferencesResponse {
  preferences: NotificationPreferences;
}

interface NotificationDeviceResponse {
  item: {
    id: string;
    expoPushToken: string;
  };
}

interface WatchlistResponse {
  items: WatchlistItem[];
}

interface WatchlistItemResponse {
  item: WatchlistItem;
}

interface WatchlistFeedResponse {
  items: WatchlistFeedItem[];
}

async function getAuthHeaders(): Promise<HeadersInit> {
  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }
  return {
    ...appVersionHeaders(),
    Authorization: `Bearer ${account.config.auth_token}`,
    'Content-Type': 'application/json',
  };
}

async function getServerUrl(): Promise<string> {
  const account = await getSyncAccount();
  return normalizeServerUrl(account.config.server_url);
}

export async function fetchNotifications(options: {
  limit?: number;
  offset?: number;
  unreadOnly?: boolean;
} = {}): Promise<Notification[]> {
  const { limit = 50, offset = 0, unreadOnly = false } = options;
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const params = new URLSearchParams();
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  if (unreadOnly) {
    params.set('unread_only', '1');
  }

  const response = await fetch(`${serverUrl}/notifications?${params}`, { headers });
  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst notifikace: ${response.status}`);
  }

  const data: NotificationsResponse = await response.json();
  return data.items || [];
}

/** Filtry notification centra (O14). */
export interface NotificationHistoryFilters {
  limit?: number;
  offset?: number;
  /** `all` bere i archiv, `inbox` jen nearchivované. */
  status?: 'all' | 'inbox' | 'unread' | 'read' | 'archived';
  type?: Notification['type'] | null;
  queryText?: string;
  /** ISO datum, včetně. */
  from?: string | null;
  to?: string | null;
  /**
   * Komu je zpráva určená.
   *
   * Moderátorovi chodí do téže schránky upozornění na nové návrhy a reporty
   * jako běžné zprávy. Server to umí rozlišit, klient ten parametr dosud
   * nikdy neposlal - takže se mu všechno míchalo dohromady.
   */
  audience?: 'all' | 'user' | 'moderator';
}

export interface NotificationHistoryPage {
  items: Notification[];
  total: number;
}

/**
 * Historie notifikací včetně přečtených a archivovaných.
 *
 * `total` je počet záznamů odpovídajících filtru, ne velikost stránky - z něj
 * se pozná, jestli má smysl nabízet "načíst starší".
 */
export async function fetchNotificationHistory(
  filters: NotificationHistoryFilters = {}
): Promise<NotificationHistoryPage> {
  const {
    limit = 30, offset = 0, status = 'all', type = null, queryText = '',
    from = null, to = null, audience = 'all',
  } = filters;
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const params = new URLSearchParams();
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  params.set('status', status);
  if (audience !== 'all') {
    params.set('audience', audience);
  }
  if (type) {
    params.set('type', type);
  }
  if (queryText.trim()) {
    params.set('q', queryText.trim());
  }
  if (from) {
    params.set('from', from);
  }
  if (to) {
    params.set('to', to);
  }

  const response = await fetch(`${serverUrl}/notifications/history?${params}`, { headers });
  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst historii notifikací: ${response.status}`);
  }

  const data: NotificationHistoryResponse = await response.json();
  return { items: data.items || [], total: data.total || 0 };
}

/**
 * Zaznamená otevření notifikace. Zároveň ji označí jako přečtenou, takže
 * nahrazuje `markNotificationAsRead` při tapnutí.
 */
export async function markNotificationAsClicked(notificationId: string): Promise<Notification> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(
    `${serverUrl}/notifications/${encodeURIComponent(notificationId)}/clicked`,
    { method: 'PATCH', headers }
  );
  if (!response.ok) {
    throw new Error(`Nepodařilo se označit notifikaci: ${response.status}`);
  }

  const data: NotificationResponse = await response.json();
  return data.item;
}

/** Přesune notifikaci do archivu, nebo ji z něj vrátí. */
export async function setNotificationArchived(
  notificationId: string,
  archived: boolean
): Promise<Notification> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(
    `${serverUrl}/notifications/${encodeURIComponent(notificationId)}/${archived ? 'archive' : 'unarchive'}`,
    { method: 'PATCH', headers }
  );
  if (!response.ok) {
    throw new Error(`Nepodařilo se změnit archivaci: ${response.status}`);
  }

  const data: NotificationResponse = await response.json();
  return data.item;
}

/**
 * Kanály, které server umí doručit.
 *
 * Bez nastaveného e-mailového providera by přepínač e-mailů jen tiše nic
 * nedělal, takže ho appka podle téhle odpovědi nechá zamčený.
 */
export async function fetchNotificationChannels(): Promise<NotificationChannels> {
  const serverUrl = await getServerUrl();
  const response = await fetch(`${serverUrl}/notification-channels`, {
    headers: appVersionHeaders(),
  });

  if (!response.ok) {
    throw new Error(`Nepodařilo se zjistit kanály notifikací: ${response.status}`);
  }

  return response.json();
}

export async function fetchUnreadCount(): Promise<number> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/notifications/unread-count`, { headers });
  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst počet nepřečtených: ${response.status}`);
  }

  const data: UnreadCountResponse = await response.json();
  return data.count || 0;
}

export async function markNotificationAsRead(notificationId: string): Promise<Notification> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(
    `${serverUrl}/notifications/${encodeURIComponent(notificationId)}/read`,
    { method: 'PATCH', headers }
  );
  if (!response.ok) {
    throw new Error(`Nepodařilo se označit notifikaci: ${response.status}`);
  }

  const data: NotificationResponse = await response.json();
  return data.item;
}

export async function markAllNotificationsAsRead(): Promise<void> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/notifications/read-all`, {
    method: 'PATCH',
    headers,
  });
  if (!response.ok) {
    throw new Error(`Nepodařilo se označit všechny: ${response.status}`);
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(
    `${serverUrl}/notifications/${encodeURIComponent(notificationId)}`,
    { method: 'DELETE', headers }
  );
  if (!response.ok) {
    throw new Error(`Nepodařilo se smazat notifikaci: ${response.status}`);
  }
}

export async function deleteAllNotifications(): Promise<void> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/notifications`, {
    method: 'DELETE',
    headers,
  });
  if (!response.ok) {
    throw new Error(`Nepodařilo se smazat notifikace: ${response.status}`);
  }
}

export async function fetchNotificationPreferences(): Promise<NotificationPreferences> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/notification-preferences`, { headers });
  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst nastavení: ${response.status}`);
  }

  const data: PreferencesResponse = await response.json();
  return data.preferences;
}

export async function updateNotificationPreferences(
  updates: Partial<Omit<NotificationPreferences, 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<NotificationPreferences> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();
  const normalizedUpdates = mapPreferenceUpdatesToApi(updates);

  const response = await fetch(`${serverUrl}/notification-preferences`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(normalizedUpdates),
  });
  if (!response.ok) {
    throw new Error(`Nepodařilo se uložit nastavení: ${response.status}`);
  }

  const data: PreferencesResponse = await response.json();
  return data.preferences;
}

export async function registerPushNotifications(): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('Push notifikace jsou dostupné jen v mobilní aplikaci.');
  }

  const currentPermissions = await Notifications.getPermissionsAsync();
  let status = currentPermissions.status;

  if (status !== 'granted') {
    const requestedPermissions = await Notifications.requestPermissionsAsync();
    status = requestedPermissions.status;
  }

  if (status !== 'granted') {
    throw new Error('Push notifikace nejsou v zařízení povolené.');
  }

  let expoPushToken: string;
  try {
    const tokenResponse = await Notifications.getExpoPushTokenAsync();
    expoPushToken = tokenResponse.data;
  } catch (error) {
    // Technický detail si necháme v logu, uživateli ukážeme česky a srozumitelně.
    console.warn('[notifications] Získání push tokenu selhalo:', error);
    throw new Error(describePushTokenError(error));
  }

  if (!expoPushToken) {
    throw new Error('Nepodařilo se získat push token zařízení.');
  }

  await registerNotificationDevice(expoPushToken);
  await saveStoredPushToken(expoPushToken);
  return expoPushToken;
}

export async function unregisterStoredPushNotifications(): Promise<void> {
  const storedToken = await getStoredPushToken();
  if (!storedToken) {
    return;
  }

  try {
    await unregisterNotificationDevice(storedToken);
  } finally {
    await clearStoredPushToken();
  }
}

export async function syncPushNotificationsForCurrentUser(): Promise<void> {
  const preferences = await fetchNotificationPreferences();
  if (!preferences.pushEnabled) {
    await unregisterStoredPushNotifications();
    return;
  }

  const storedToken = await getStoredPushToken();

  try {
    const nextToken = await registerPushNotifications();
    if (storedToken && storedToken !== nextToken) {
      await saveStoredPushToken(nextToken);
    }
  } catch (error) {
    console.warn(
      '[push] registration failed:',
      error instanceof Error ? error.message : 'unknown error'
    );
  }
}

// Watchlist functions

export async function fetchWatchlistItems(entityType?: WatchlistEntityType): Promise<WatchlistItem[]> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const params = entityType ? `?type=${entityType}` : '';
  const response = await fetch(`${serverUrl}/watchlist${params}`, { headers });
  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst sledované: ${response.status}`);
  }

  const data: WatchlistResponse = await response.json();
  return data.items || [];
}

export async function addToWatchlist(
  entityType: WatchlistEntityType,
  entityId: string
): Promise<WatchlistItem> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/watchlist`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ entityType, entityId }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || `Nepodařilo se přidat: ${response.status}`);
  }

  const data: WatchlistItemResponse = await response.json();
  return data.item;
}

export async function removeFromWatchlist(
  entityType: WatchlistEntityType,
  entityId: string
): Promise<void> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(
    `${serverUrl}/watchlist/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`,
    { method: 'DELETE', headers }
  );
  if (!response.ok) {
    throw new Error(`Nepodařilo se odebrat: ${response.status}`);
  }
}

export async function fetchWatchlistFeed(options: {
  limit?: number;
  since?: string | null;
} = {}): Promise<WatchlistFeedItem[]> {
  const { limit = 50, since = null } = options;
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (since) {
    params.set('since', since);
  }

  const response = await fetch(`${serverUrl}/watchlist/feed?${params}`, { headers });
  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst feed: ${response.status}`);
  }

  const data: WatchlistFeedResponse = await response.json();
  return data.items || [];
}

async function registerNotificationDevice(expoPushToken: string): Promise<void> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/notification-devices`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      expoPushToken,
      platform: Platform.OS,
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || `Nepodařilo se zaregistrovat zařízení: ${response.status}`);
  }

  await response.json().catch(() => ({} as NotificationDeviceResponse));
}

async function unregisterNotificationDevice(expoPushToken: string): Promise<void> {
  const serverUrl = await getServerUrl();
  const headers = await getAuthHeaders();

  const response = await fetch(`${serverUrl}/notification-devices`, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({
      expoPushToken,
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || `Nepodařilo se odregistrovat zařízení: ${response.status}`);
  }
}

function mapPreferenceUpdatesToApi(
  updates: Partial<Omit<NotificationPreferences, 'userId' | 'createdAt' | 'updatedAt'>>
) {
  const map: Record<string, string> = {
    submissionApproved: 'submission_approved',
    submissionRejected: 'submission_rejected',
    submissionChangesRequested: 'submission_changes_requested',
    newRouteInWatchedArea: 'new_route_in_watched_area',
    routeUpdated: 'route_updated',
    reportResolved: 'report_resolved',
    mention: 'mention',
    pushEnabled: 'push_enabled',
    emailEnabled: 'email_enabled',
    emailWeeklyDigest: 'email_weekly_digest',
  };

  return Object.entries(updates).reduce<Record<string, boolean>>((result, [key, value]) => {
    const apiKey = map[key];
    if (apiKey && typeof value === 'boolean') {
      result[apiKey] = value;
    }
    return result;
  }, {});
}

/** Jméno ikony pro typ notifikace. Vykresluje ho komponenta Icon. */
export function getNotificationIcon(type: Notification['type']): IconName {
  switch (type) {
    case 'submission_approved':
      return 'check';
    case 'submission_rejected':
      return 'close';
    case 'submission_changes_requested':
      return 'pencil';
    case 'new_route_in_watched_area':
      return 'routes';
    case 'route_updated':
      return 'sync';
    case 'report_resolved':
      return 'logbook';
    case 'mention':
      return 'comment';
    case 'new_submission_pending':
      return 'download';
    case 'new_report':
      return 'warning';
    case 'submission_flagged':
      return 'warning';
    case 'high_priority_report':
      return 'warning';
    case 'moderator_digest':
      return 'logbook';
    case 'friend_added':
    case 'session_invite':
      return 'friends';
    default:
      return 'bell';
  }
}

/** Lidské názvy typů notifikací pro filtry a historii. */
export const NOTIFICATION_TYPE_LABELS: Record<Notification['type'], string> = {
  submission_approved: 'Schválené návrhy',
  submission_rejected: 'Zamítnuté návrhy',
  submission_changes_requested: 'Požadované změny',
  new_route_in_watched_area: 'Nové cesty v okolí',
  route_updated: 'Změny sledovaných cest',
  report_resolved: 'Vyřešená nahlášení',
  mention: 'Zmínky',
  new_submission_pending: 'Návrhy ve frontě',
  new_report: 'Nová nahlášení',
  submission_flagged: 'Podezřelé návrhy',
  high_priority_report: 'Prioritní nahlášení',
  moderator_digest: 'Souhrny fronty',
  admin_message: 'Zprávy od správce',
  announcement: 'Oznámení',
  maintenance: 'Údržba',
  friend_added: 'Noví přátelé',
  session_invite: 'Pozvánky do session',
};

/** Den notifikace jako popisek sekce ("Dnes", "Včera", jinak datum). */
export function formatNotificationDayLabel(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return createdAt;
  }

  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);

  if (diffDays === 0) {
    return 'Dnes';
  }
  if (diffDays === 1) {
    return 'Včera';
  }

  return date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Notifikace seskupené podle dne, se zachovaným řazením od nejnovější. */
export function groupNotificationsByDay(
  items: Notification[]
): Array<{ key: string; label: string; items: Notification[] }> {
  return items.reduce<Array<{ key: string; label: string; items: Notification[] }>>(
    (groups, item) => {
      const label = formatNotificationDayLabel(item.createdAt);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.items.push(item);
        return groups;
      }
      groups.push({ key: `${label}-${item.id}`, label, items: [item] });
      return groups;
    },
    []
  );
}

export function formatNotificationTime(createdAt: string): string {
  const date = new Date(createdAt);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'právě teď';
  if (diffMins < 60) return `před ${diffMins} min`;
  if (diffHours < 24) return `před ${diffHours} h`;
  if (diffDays < 7) return `před ${diffDays} dny`;

  return date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'short' });
}

/**
 * Přeloží chyby z `expo-notifications` do českých zpráv.
 *
 * Bez tohohle se uživateli v toastu zobrazí surová anglická věta včetně odkazu
 * na dokumentaci Expa - viz `PushTokenModule.kt` a `getExpoPushTokenAsync.ts`,
 * které chybu formulují pro vývojáře, ne pro uživatele.
 */
function describePushTokenError(error: unknown): string {
  const code = typeof (error as { code?: unknown })?.code === 'string'
    ? ((error as { code: string }).code)
    : '';
  const message = error instanceof Error ? error.message : String(error);

  switch (code) {
    // Chybí `projectId` v manifestu, případně FCM konfigurace na straně Expa.
    case 'ERR_NOTIFICATIONS_NO_EXPERIENCE_ID':
    case 'ERR_NOTIFICATIONS_NO_APPLICATION_ID':
    case 'ERR_NOTIFICATIONS_SERVER_ERROR':
      return 'Push notifikace nejsou v této verzi aplikace správně nastavené. Zkuste to prosím znovu po aktualizaci aplikace.';

    case 'ERR_NOTIFICATIONS_NETWORK_ERROR':
      return 'Nepodařilo se spojit s notifikační službou. Zkontrolujte připojení k internetu a zkuste to znovu.';

    case 'E_REGISTRATION_FAILED':
      // Firebase není v buildu inicializovaný (chybí google-services.json).
      if (message.includes('fcm-credentials') || message.includes('FirebaseApp')) {
        return 'Push notifikace nejsou v této verzi aplikace k dispozici. Budou fungovat po aktualizaci z Google Play.';
      }
      // Jinak se token nepodařilo vyzvednout z Google Play services.
      return 'Zařízení se nepodařilo zaregistrovat pro push notifikace. Zkontrolujte, že máte aktuální Google Play services a připojení k internetu.';

    default:
      break;
  }

  if (message.includes('Google Play')) {
    return 'Na tomto zařízení chybí Google Play services, bez kterých push notifikace nefungují.';
  }

  return 'Push notifikace se nepodařilo zapnout. Zkuste to prosím znovu později.';
}
