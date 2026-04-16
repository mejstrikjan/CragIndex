import {
  Notification,
  NotificationPreferences,
  WatchlistItem,
  WatchlistEntityType,
  WatchlistFeedItem,
} from '../types';
import { getSyncAccount } from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';

interface NotificationsResponse {
  items: Notification[];
}

interface UnreadCountResponse {
  count: number;
}

interface NotificationResponse {
  item: Notification;
}

interface PreferencesResponse {
  preferences: NotificationPreferences;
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

  const response = await fetch(`${serverUrl}/notification-preferences`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(updates),
  });
  if (!response.ok) {
    throw new Error(`Nepodařilo se uložit nastavení: ${response.status}`);
  }

  const data: PreferencesResponse = await response.json();
  return data.preferences;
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

export function getNotificationIcon(type: Notification['type']): string {
  switch (type) {
    case 'submission_approved':
      return '✅';
    case 'submission_rejected':
      return '❌';
    case 'submission_changes_requested':
      return '✏️';
    case 'new_route_in_watched_area':
      return '🆕';
    case 'route_updated':
      return '🔄';
    case 'report_resolved':
      return '📋';
    case 'mention':
      return '💬';
    case 'new_submission_pending':
      return '📥';
    case 'new_report':
      return '⚠️';
    default:
      return '🔔';
  }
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
