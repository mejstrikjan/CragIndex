import { PublicRouteBundle } from '../types';
import {
  applyPullChanges,
  buildPendingSyncPayload,
  getSyncAccount,
  importPublicRouteBundle,
  markMutationsSynced,
  SyncPullChange,
  SyncEntityName,
  updateSyncCursor,
} from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';

interface PullResponse {
  cursor: number;
  next_since: string | null;
  changes: Partial<Record<SyncEntityName, SyncPullChange[]>>;
}

interface CatalogResponse {
  items: PublicRouteBundle[];
}

export interface SyncRunSummary {
  pushed: number;
  upserted: number;
  deleted: number;
  lastCursor: number;
  lastSyncedAt: string | null;
}

export async function syncNow(): Promise<SyncRunSummary> {
  const payload = await buildPendingSyncPayload();
  const account = await getSyncAccount();
  if (!account.profile) {
    throw new Error('Sync ucet zatim neni nastaveny.');
  }

  await ensureRemoteAccount({
    serverUrl: payload.serverUrl,
    userId: payload.userId,
    username: account.profile.username,
    email: account.profile.email,
  });

  const pushUrl = `${normalizeServerUrl(payload.serverUrl)}/sync/push`;
  const pullUrl = `${normalizeServerUrl(payload.serverUrl)}/sync/pull?cursor=${payload.cursor}&userId=${encodeURIComponent(payload.userId)}`;

  if (payload.mutations.length > 0) {
    await fetchJson(pushUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: payload.userId,
        mutations: payload.mutations,
      }),
    });

    await markMutationsSynced(payload.mutations);
  }

  const pull = await fetchJson<PullResponse>(pullUrl);
  const applied = await applyPullChanges(pull.changes ?? {});
  await updateSyncCursor(pull.cursor ?? payload.cursor, pull.next_since ?? new Date().toISOString());

  return {
    pushed: payload.mutations.length,
    upserted: applied.upserted,
    deleted: applied.deleted,
    lastCursor: pull.cursor ?? payload.cursor,
    lastSyncedAt: pull.next_since ?? null,
  };
}

export async function ensureRemoteAccount(input: {
  serverUrl: string;
  userId: string;
  username: string;
  email: string;
}): Promise<void> {
  await fetchJson(`${normalizeServerUrl(input.serverUrl)}/accounts/upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: input.userId,
      username: input.username,
      email: input.email,
    }),
  });
}

export async function fetchPublicRouteCatalog(search = ''): Promise<PublicRouteBundle[]> {
  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const url = `${serverUrl}/catalog/routes${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`;
  const response = await fetchJson<CatalogResponse>(url);
  return response.items ?? [];
}

export async function downloadPublicRoute(bundle: PublicRouteBundle, syncAfterImport = false): Promise<{
  alreadyPresent: boolean;
  syncSummary: SyncRunSummary | null;
}> {
  const imported = await importPublicRouteBundle(bundle);
  if (imported.alreadyPresent) {
    return {
      alreadyPresent: true,
      syncSummary: null,
    };
  }

  if (!syncAfterImport) {
    return {
      alreadyPresent: false,
      syncSummary: null,
    };
  }

  return {
    alreadyPresent: false,
    syncSummary: await syncNow(),
  };
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new Error(`Nepodarilo se spojit se sync serverem na ${url}: ${String(error)}`);
  }

  const text = await response.text();
  let parsed: unknown = null;

  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(`Sync server vratil neplatny JSON: ${String(error)}`);
    }
  }

  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && 'message' in parsed && typeof parsed.message === 'string'
        ? parsed.message
        : `HTTP ${response.status}`;
    throw new Error(message);
  }

  return parsed as T;
}
