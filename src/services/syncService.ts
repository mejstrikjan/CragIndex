import { ClimbingRoute, PublicRouteBundle } from '../types';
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
import { getAllRoutes, getRouteById, setRoutePublishedState } from '../database/routeRepository';
import { getAreaById } from '../database/areaRepository';
import { getCragById } from '../database/cragRepository';
import { getSectorById } from '../database/sectorRepository';
import {
  hasPendingPublishSubmission,
  hasRejectedPublishSubmission,
  routeNeedsPublishRefresh,
  routeNeedsSubmissionRefresh,
} from '../utils/publishState';

interface PullResponse {
  cursor: number;
  next_since: string | null;
  changes: Partial<Record<SyncEntityName, SyncPullChange[]>>;
}

interface CatalogResponse {
  items: PublicRouteBundle[];
}

interface PendingCatalogSubmission {
  id: string;
  submissionStatus: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
  rejectedReason: string | null;
  duplicateItem?: PublicRouteBundle | null;
}

interface PublishCatalogResponse {
  publication?: {
    mode: 'published';
    item: PublicRouteBundle;
  } | {
    mode: 'pending_review';
    submission: PendingCatalogSubmission;
  };
  item?: PublicRouteBundle;
}

interface DuplicateCandidateResponse {
  code?: string;
  existingItem?: PublicRouteBundle;
  message?: string;
}

export interface PublishAllRoutesSummary {
  created: number;
  updated: number;
  submitted: number;
  skipped: number;
  failed: Array<{ routeId: string; routeName: string; reason: string }>;
}

export type PublishRouteResult =
  | { mode: 'published'; item: PublicRouteBundle }
  | { mode: 'pending_review'; submission: PendingCatalogSubmission };

export interface SyncRunSummary {
  pushed: number;
  upserted: number;
  deleted: number;
  lastCursor: number;
  lastSyncedAt: string | null;
}

export class DuplicateCatalogCandidateError extends Error {
  existingItem: PublicRouteBundle;

  constructor(message: string, existingItem: PublicRouteBundle) {
    super(message);
    this.name = 'DuplicateCatalogCandidateError';
    this.existingItem = existingItem;
  }
}

class SyncRequestError extends Error {
  statusCode: number;
  payload: unknown;

  constructor(message: string, statusCode: number, payload: unknown) {
    super(message);
    this.name = 'SyncRequestError';
    this.statusCode = statusCode;
    this.payload = payload;
  }
}

export async function syncNow(): Promise<SyncRunSummary> {
  const payload = await buildPendingSyncPayload();
  const account = await getSyncAccount();
  if (!account.profile || !account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const pushUrl = `${normalizeServerUrl(payload.serverUrl)}/sync/push`;
  const pullUrl = `${normalizeServerUrl(payload.serverUrl)}/sync/pull?cursor=${payload.cursor}`;
  const authHeaders = {
    Authorization: `Bearer ${account.config.auth_token}`,
  };

  if (payload.mutations.length > 0) {
    await fetchJson(pushUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        userId: payload.userId,
        mutations: payload.mutations,
      }),
    });

    await markMutationsSynced(payload.mutations);
  }

  const pull = await fetchJson<PullResponse>(pullUrl, {
    headers: authHeaders,
  });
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

export async function fetchPublicRouteCatalog(search = ''): Promise<PublicRouteBundle[]> {
  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const url = `${serverUrl}/catalog/routes${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`;
  const response = await fetchJson<CatalogResponse>(url);
  return response.items ?? [];
}

export async function downloadPublicRoute(bundle: PublicRouteBundle, syncAfterImport = false): Promise<{
  alreadyPresent: boolean;
  linkedExisting: boolean;
  syncSummary: SyncRunSummary | null;
}> {
  const imported = await importPublicRouteBundle(bundle);
  if (imported.alreadyPresent) {
    return {
      alreadyPresent: true,
      linkedExisting: false,
      syncSummary: null,
    };
  }

  if (!syncAfterImport) {
    return {
      alreadyPresent: false,
      linkedExisting: imported.linkedExisting,
      syncSummary: null,
    };
  }

  return {
    alreadyPresent: false,
    linkedExisting: imported.linkedExisting,
    syncSummary: await syncNow(),
  };
}

export async function publishRouteToCatalog(
  routeId: string,
  options?: { targetCatalogId?: string | null }
): Promise<PublishRouteResult> {
  const accountContext = await getPublishAccountContext();
  const route = await getRouteById(routeId);
  if (!route) {
    throw new Error('Cesta nebyla nalezena.');
  }
  return publishLoadedRouteToCatalog(route, accountContext, options);
}

export async function publishAllRoutesToCatalog(): Promise<PublishAllRoutesSummary> {
  const accountContext = await getPublishAccountContext();
  const routes = await getAllRoutes();
  const summary: PublishAllRoutesSummary = {
    created: 0,
    updated: 0,
    submitted: 0,
    skipped: 0,
    failed: [],
  };

  for (const route of routes) {
    if (!route.area_id) {
      summary.skipped += 1;
      continue;
    }

    if (hasPendingPublishSubmission(route) && !routeNeedsSubmissionRefresh(route)) {
      summary.skipped += 1;
      continue;
    }

    if (hasRejectedPublishSubmission(route) && !routeNeedsSubmissionRefresh(route)) {
      summary.skipped += 1;
      continue;
    }

    if (route.catalog_route_id && !routeNeedsPublishRefresh(route) && !hasPendingPublishSubmission(route)) {
      summary.skipped += 1;
      continue;
    }

    try {
      const result = await publishLoadedRouteToCatalog(route, accountContext);
      if (result.mode === 'pending_review') {
        summary.submitted += 1;
      } else if (route.published_to_catalog || route.catalog_route_id) {
        summary.updated += 1;
      } else {
        summary.created += 1;
      }
    } catch (error) {
      summary.failed.push({
        routeId: route.id,
        routeName: route.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return summary;
}

async function getPublishAccountContext(): Promise<{
  userId: string;
  username: string;
  email: string;
  serverUrl: string;
  authToken: string;
}> {
  const account = await getSyncAccount();
  if (!account.profile || !account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se v profilu přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  return {
    userId: account.profile.id,
    username: account.profile.username,
    email: account.profile.email,
    serverUrl,
    authToken: account.config.auth_token,
  };
}

async function publishLoadedRouteToCatalog(
  route: ClimbingRoute,
  accountContext: {
    userId: string;
    username: string;
    email: string;
    serverUrl: string;
    authToken: string;
  },
  options?: { targetCatalogId?: string | null }
): Promise<PublishRouteResult> {
  if (!route.area_id) {
    throw new Error('Pro zveřejnění musí být cesta přiřazená k oblasti.');
  }

  const [area, crag, sector] = await Promise.all([
    getAreaById(route.area_id),
    route.crag_id ? getCragById(route.crag_id) : Promise.resolve(null),
    route.sector_id ? getSectorById(route.sector_id) : Promise.resolve(null),
  ]);

  if (!area) {
    throw new Error('Pro zveřejnění musí mít cesta platnou oblast.');
  }

  const targetCatalogId = options?.targetCatalogId ?? route.published_catalog_id ?? route.catalog_route_id ?? null;

  let response: PublishCatalogResponse;
  try {
    response = await fetchJson<PublishCatalogResponse>(`${accountContext.serverUrl}/catalog/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accountContext.authToken}`,
      },
      body: JSON.stringify({
        targetCatalogId,
        item: {
          id: `published-${route.id}`,
          source: 'ClimbApp',
          source_url: '',
          area: {
            ...area,
            favorite: false,
            preview_uri: keepRemoteUri(area.preview_uri),
          },
          crag,
          sector,
          route: {
            ...route,
            uploaded_by_name: accountContext.username,
            photo_uri: keepRemoteUri(route.photo_uri),
            route_status: '',
            favorite: false,
            last_ascent_date: null,
            ascent_count: 0,
          },
        } satisfies PublicRouteBundle,
      }),
    });
  } catch (error) {
    if (error instanceof SyncRequestError) {
      const duplicate = extractDuplicateCandidate(error.payload);
      if (duplicate) {
        throw new DuplicateCatalogCandidateError(duplicate.message, duplicate.existingItem);
      }
    }
    throw error;
  }

  if (response.publication?.mode === 'pending_review' && response.publication.submission) {
    const submission = response.publication.submission;
    await setRoutePublishedState({
      routeId: route.id,
      publishSubmissionId: submission.id,
      publishSubmissionStatus: submission.submissionStatus,
      publishSubmissionCreatedAt: submission.createdAt,
      publishSubmissionUpdatedAt: submission.updatedAt,
      publishRejectedReason: submission.rejectedReason ?? null,
    });
    return {
      mode: 'pending_review',
      submission,
    };
  }

  const publishedItem = response.publication?.mode === 'published'
    ? response.publication.item
    : response.item;
  if (!publishedItem) {
    throw new Error('Sync server nevrátil výsledek zveřejnění.');
  }

  await setRoutePublishedState({
    routeId: route.id,
    published: true,
    publishedCatalogId: publishedItem.id,
    publishedAt: publishedItem.route.updated_at ?? new Date().toISOString(),
    uploadedByName: accountContext.username,
    catalogRouteId: publishedItem.id,
    catalogSource: publishedItem.source ?? 'ClimbApp',
    catalogRouteUpdatedAt: publishedItem.route.updated_at ?? null,
    publishSubmissionId: null,
    publishSubmissionStatus: null,
    publishSubmissionCreatedAt: null,
    publishSubmissionUpdatedAt: null,
    publishRejectedReason: null,
  });

  return {
    mode: 'published',
    item: publishedItem,
  };
}

function keepRemoteUri(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? value.trim() : null;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new Error(`Nepodařilo se spojit se sync serverem na ${url}: ${String(error)}`);
  }

  const text = await response.text();
  let parsed: unknown = null;

  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(`Sync server vrátil neplatný JSON: ${String(error)}`);
    }
  }

  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && 'message' in parsed && typeof parsed.message === 'string'
        ? parsed.message
        : `HTTP ${response.status}`;
    if (response.status === 401) {
      throw new SyncRequestError(
        'Přihlášení už neplatí. Přihlaste se prosím v profilu znovu.',
        response.status,
        parsed
      );
    }
    if (response.status === 403) {
      throw new SyncRequestError(message || 'Pro tuhle akci nemáte oprávnění.', response.status, parsed);
    }
    throw new SyncRequestError(message, response.status, parsed);
  }

  return parsed as T;
}

function extractDuplicateCandidate(payload: unknown): {
  existingItem: PublicRouteBundle;
  message: string;
} | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const candidate = payload as DuplicateCandidateResponse;
  if (candidate.code !== 'duplicate_candidate' || !candidate.existingItem) {
    return null;
  }

  return {
    existingItem: candidate.existingItem,
    message: candidate.message || 'V otevřené databázi už existuje podobná cesta.',
  };
}
