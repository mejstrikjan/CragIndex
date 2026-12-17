import {
  ClimbingRoute,
  GradeSystem,
  PublicCatalogAreaSummary,
  PublicRouteBundle,
  PublicRouteComment,
  CatalogPhoto,
  CatalogPhotoTargetKind,
  PublicRouteReport,
  PublicRouteReportReasonCode,
  PublicRouteValidationSignal,
  PublicRouteValidationVerdict,
  RouteType,
} from '../types';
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
import { preparePhotoForUpload } from './imageCompression';
import { appVersionHeaders } from '../config/appVersion';
import { reportUnsupportedAppVersion } from './appVersionGate';
import { getAllRoutes, getRouteById, setRoutePublishedState } from '../database/routeRepository';
import {
  getAreaById,
  getAreasWithLocalPreview,
  replaceAreaPreviewUri,
} from '../database/areaRepository';
import { getPendingAreaPublishIds, unqueueAreaForPublish } from '../database/preferencesRepository';
import { getCragById } from '../database/cragRepository';
import { getSectorById } from '../database/sectorRepository';
import {
  hasChangesRequestedPublishSubmission,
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
  deleted_ids?: string[];
  server_timestamp?: string;
}

interface CatalogAreaResponse {
  items?: PublicCatalogAreaSummary[];
}

interface CatalogWatchAreasResponse {
  areaIds?: string[];
}

interface CatalogRouteRatingResponse {
  item: PublicRouteBundle;
}

interface CatalogPhotosResponse {
  items: CatalogPhoto[];
}

interface CatalogPhotoResponse {
  item: CatalogPhoto;
}

interface CatalogRouteCommentsResponse {
  items: PublicRouteComment[];
}

interface CatalogRouteCommentResponse {
  item: PublicRouteComment;
}

interface CatalogRouteReportResponse {
  item: PublicRouteReport;
}

interface CatalogHistoryResponse {
  items: PublicRouteVersion[];
}

interface CatalogRouteValidationResponse {
  item: PublicRouteBundle;
}

export interface PublicCatalogFilters {
  queryText?: string;
  type?: RouteType | null;
  gradeSystem?: GradeSystem | null;
  scope?: 'all' | 'watchlist';
  /** Omezení na vybrané oblasti. Používá offline balíček i kontext session. */
  areaIds?: string[];
  hasDescription?: boolean | null;
  minGradeIndex?: number | null;
  maxGradeIndex?: number | null;
}

export interface DuplicateMatchSummary {
  similarityScore?: number | null;
  confidence?: 'high' | 'medium' | 'low' | null;
  reasonLabels?: string[];
}

export interface PublicRouteVersion {
  id: string;
  catalogRouteId: string;
  versionNumber: number;
  action: 'created' | 'updated' | 'retired' | 'reactivated' | 'deleted';
  snapshot: PublicRouteBundle | null;
  diff: Array<{
    fieldCode: string;
    label: string;
    previousValue: string | null;
    nextValue: string | null;
    changed: boolean;
  }>;
  actorAdminId?: string | null;
  actorAdminName?: string | null;
  actorUserId?: string | null;
  actorUsername?: string | null;
  sourceKind?: string | null;
  sourceSubmissionId?: string | null;
  sourceReviewId?: string | null;
  sourceReason?: string | null;
  createdAt: string;
}

interface PendingCatalogSubmission {
  id: string;
  submissionStatus: 'pending' | 'approved' | 'changes_requested' | 'rejected';
  targetCatalogId?: string | null;
  duplicateCatalogId?: string | null;
  createdAt: string;
  updatedAt: string;
  rejectedReason: string | null;
  reviewOutcome?: ClimbingRoute['publish_review_outcome'];
  reviewComment?: string | null;
  reviewFieldCodes?: ClimbingRoute['publish_review_field_codes'];
  reviewedAt?: string | null;
  revisionNumber?: number | null;
  duplicateItem?: PublicRouteBundle | null;
  duplicateMatch?: DuplicateMatchSummary | null;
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
  duplicateMatch?: DuplicateMatchSummary | null;
}

/** Důvody, proč se cesta při hromadném zveřejnění přeskočila. */
export type SkipReason =
  | 'no_area'
  | 'pending_review'
  | 'needs_changes'
  | 'already_published';

export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  no_area: 'Chybí oblast',
  pending_review: 'Už čeká na schválení',
  needs_changes: 'Moderátor si vyžádal úpravy',
  already_published: 'Už zveřejněno bez změn',
};

export interface PublishAllRoutesSummary {
  created: number;
  updated: number;
  submitted: number;
  skipped: number;
  /**
   * Které cesty se přeskočily a proč. Samotný počet uživateli nestačí -
   * „Přeskočeno: 5“ mu neřekne, jestli má pět cest bez oblasti, nebo jen
   * pět už zveřejněných bez změny.
   */
  skippedRoutes: Array<{ routeId: string; routeName: string; reason: SkipReason }>;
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
  duplicateMatch: DuplicateMatchSummary | null;

  constructor(message: string, existingItem: PublicRouteBundle, duplicateMatch: DuplicateMatchSummary | null = null) {
    super(message);
    this.name = 'DuplicateCatalogCandidateError';
    this.existingItem = existingItem;
    this.duplicateMatch = duplicateMatch;
  }
}

/** Vytáhne z odmítnuté odpovědi minimální verzi a odkaz na aktualizaci. */
function readAppVersionRejection(payload: unknown): {
  minVersion: string | null;
  updateUrl: string | null;
} {
  const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  return {
    minVersion: typeof record.minVersion === 'string' ? record.minVersion : null,
    updateUrl: typeof record.updateUrl === 'string' ? record.updateUrl : null,
  };
}

/** Přidá k requestu hlavičku s verzí aplikace, ať už headers přišly jakkoli. */
function withAppVersionHeader(init?: RequestInit): RequestInit {
  return {
    ...init,
    headers: {
      ...appVersionHeaders(),
      ...(init?.headers as Record<string, string> | undefined),
    },
  };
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

/** Oblasti, u kterých nahrání ikony v tomhle běhu aplikace selhalo. */
const failedAreaIconUploads = new Set<string>();

/**
 * Nahraje na server ikony oblastí, které jsou zatím jen v telefonu, a v
 * databázi je nahradí veřejnou adresou.
 *
 * Běží před odesláním změn, takže nová adresa odejde hned v téže
 * synchronizaci. Nikdy nehází: ikona je ozdoba a synchronizace deníku na ní
 * nesmí viset. Neúspěšná ikona se znovu zkusí až po dalším spuštění, ne při
 * každém běhu - jinak by se tatáž fotka komprimovala každých pár minut.
 */
async function uploadPendingAreaIcons(): Promise<void> {
  try {
    const account = await getSyncAccount();
    if (!account.isAuthenticated || !account.config.auth_token) {
      return;
    }
    const serverUrl = normalizeServerUrl(account.config.server_url);
    const pending = await getAreasWithLocalPreview();

    for (const area of pending) {
      if (failedAreaIconUploads.has(area.id)) {
        continue;
      }
      try {
        const photo = await preparePhotoForUpload(area.preview_uri);
        const response = await fetchJson<{ item?: { url?: string } }>(
          `${serverUrl}/catalog/area-icons/${encodeURIComponent(area.id)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${account.config.auth_token}`,
            },
            body: JSON.stringify({
              imageBase64: photo.imageBase64,
              thumbBase64: photo.thumbBase64,
              width: photo.width,
              height: photo.height,
            }),
          }
        );
        const url = response.item?.url;
        if (!url || !/^https?:\/\//i.test(url)) {
          throw new Error('Server nevrátil adresu ikony.');
        }
        await replaceAreaPreviewUri(area.id, area.preview_uri, url);
      } catch (error) {
        failedAreaIconUploads.add(area.id);
        console.warn(
          `[area-icon] nahrání ikony oblasti ${area.id} selhalo:`,
          error instanceof Error ? error.message : 'neznámá chyba'
        );
      }
    }
  } catch (error) {
    console.warn(
      '[area-icon] kontrola ikon selhala:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
}

/** Oblasti, jejichž zveřejnění v tomhle běhu aplikace selhalo jinak než sítí. */
const failedAreaPublishes = new Set<string>();

/**
 * Zveřejní do katalogu oblasti založené v telefonu, i když v nich zatím není
 * žádná cesta.
 *
 * Běží až po nahrání ikon, takže oblast odchází rovnou s veřejnou adresou
 * obrázku. Když se ikona nahrát nepovedla, oblast se zveřejní bez ní a server
 * ji doplní sám, jakmile ikona dorazí. Nikdy nehází, ze stejného důvodu jako
 * nahrávání ikon.
 */
async function publishPendingAreas(): Promise<void> {
  try {
    const pendingIds = await getPendingAreaPublishIds();
    if (pendingIds.length === 0) {
      return;
    }
    const account = await getSyncAccount();
    if (!account.isAuthenticated || !account.config.auth_token) {
      return;
    }
    const serverUrl = normalizeServerUrl(account.config.server_url);

    for (const areaId of pendingIds) {
      if (failedAreaPublishes.has(areaId)) {
        continue;
      }
      const area = await getAreaById(areaId);
      if (!area) {
        await unqueueAreaForPublish(areaId);
        continue;
      }
      try {
        await fetchJson(`${serverUrl}/catalog/areas`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${account.config.auth_token}`,
          },
          body: JSON.stringify({
            area: {
              id: area.id,
              name: area.name,
              type: area.type,
              preview_uri: keepRemoteUri(area.preview_uri),
              latitude: area.latitude,
              longitude: area.longitude,
            },
          }),
        });
        await unqueueAreaForPublish(areaId);
      } catch (error) {
        // Odpověď serveru (limit, odmítnutá data) se do příštího spuštění
        // nezmění, výpadek sítě ano - ten se zkusí při další synchronizaci.
        if (error instanceof SyncRequestError) {
          failedAreaPublishes.add(areaId);
          if (error.statusCode === 400) {
            await unqueueAreaForPublish(areaId);
          }
        }
        console.warn(
          `[area-publish] zveřejnění oblasti ${areaId} selhalo:`,
          error instanceof Error ? error.message : 'neznámá chyba'
        );
      }
    }
  } catch (error) {
    console.warn(
      '[area-publish] kontrola oblastí ke zveřejnění selhala:',
      error instanceof Error ? error.message : 'neznámá chyba'
    );
  }
}

export async function syncNow(): Promise<SyncRunSummary> {
  await uploadPendingAreaIcons();
  await publishPendingAreas();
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

export interface CatalogFetchResult {
  items: PublicRouteBundle[];
  deletedIds: string[];
  serverTimestamp: string | null;
  isIncremental: boolean;
}

export async function fetchPublicRouteCatalog(filters: PublicCatalogFilters = {}): Promise<PublicRouteBundle[]> {
  const result = await fetchPublicRouteCatalogWithMeta(filters);
  return result.items;
}

export async function fetchPublicRouteCatalogWithMeta(
  filters: PublicCatalogFilters = {},
  updatedSince?: string | null
): Promise<CatalogFetchResult> {
  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const params = new URLSearchParams();
  const headers: HeadersInit = {};

  if (filters.queryText?.trim()) {
    params.set('q', filters.queryText.trim());
  }
  if (filters.type) {
    params.set('type', filters.type);
  }
  if (filters.gradeSystem) {
    params.set('grade_system', filters.gradeSystem);
  }
  if (filters.scope === 'watchlist') {
    params.set('scope', 'watchlist');
  }
  if (filters.areaIds && filters.areaIds.length > 0) {
    params.set('area_ids', filters.areaIds.join(','));
  }
  if (filters.hasDescription === true) {
    params.set('has_description', '1');
  } else if (filters.hasDescription === false) {
    params.set('has_description', '0');
  }
  if (typeof filters.minGradeIndex === 'number') {
    params.set('min_grade_index', String(filters.minGradeIndex));
  }
  if (typeof filters.maxGradeIndex === 'number') {
    params.set('max_grade_index', String(filters.maxGradeIndex));
  }
  if (updatedSince) {
    params.set('updated_since', updatedSince);
  }

  const url = `${serverUrl}/catalog/routes${params.size > 0 ? `?${params.toString()}` : ''}`;
  if (account.isAuthenticated && account.config.auth_token) {
    headers.Authorization = `Bearer ${account.config.auth_token}`;
  }
  const response = await fetchJson<CatalogResponse>(url, Object.keys(headers).length > 0 ? { headers } : undefined);
  
  return {
    items: response.items ?? [],
    deletedIds: response.deleted_ids ?? [],
    serverTimestamp: response.server_timestamp ?? null,
    isIncremental: !!updatedSince,
  };
}

/**
 * Jeden záznam z veřejného katalogu podle jeho ID.
 *
 * Detail cesty dřív musel katalogový záznam dostat předaný v parametrech
 * navigace, takže se dal otevřít jen ze seznamu katalogu. Díky tomuhle umí
 * detail dohledat veřejnou stránku i u cesty, kterou má uživatel u sebe —
 * a ukázat u ní hodnocení a komentáře vedle vlastního deníku výstupů.
 *
 * Posílá i token, když je po ruce: bez něj server nevrátí `my_rating`
 * a vlastní hlasy v potvrzeních od komunity.
 */
export async function fetchPublicRoute(catalogRouteId: string): Promise<PublicRouteBundle> {
  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const headers: HeadersInit = {};
  if (account.isAuthenticated && account.config.auth_token) {
    headers.Authorization = `Bearer ${account.config.auth_token}`;
  }

  const response = await fetchJson<{ item?: PublicRouteBundle }>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}`,
    Object.keys(headers).length > 0 ? { headers } : undefined
  );

  if (!response.item) {
    throw new Error(`Cesta "${catalogRouteId}" ve veřejném katalogu není.`);
  }

  return response.item;
}

export async function fetchPublicCatalogAreas(): Promise<PublicCatalogAreaSummary[]> {
  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogAreaResponse>(`${serverUrl}/catalog/areas`);
  return Array.isArray(response.items) ? response.items : [];
}

export async function fetchWatchedCatalogAreaIds(): Promise<string[]> {
  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    return [];
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogWatchAreasResponse>(
    `${serverUrl}/catalog/watch-areas`,
    {
      headers: {
        Authorization: `Bearer ${account.config.auth_token}`,
      },
    }
  );
  return Array.isArray(response.areaIds) ? response.areaIds : [];
}

export async function watchPublicCatalogArea(areaId: string): Promise<void> {
  if (!areaId.trim()) {
    throw new Error('Chybí ID oblasti.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  await fetchJson(
    `${serverUrl}/catalog/watch-areas`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({ areaId }),
    }
  );
}

export async function unwatchPublicCatalogArea(areaId: string): Promise<void> {
  if (!areaId.trim()) {
    throw new Error('Chybí ID oblasti.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  await fetchJson(
    `${serverUrl}/catalog/watch-areas/${encodeURIComponent(areaId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${account.config.auth_token}`,
      },
    }
  );
}

export async function ratePublicRoute(catalogRouteId: string, rating: number): Promise<PublicRouteBundle> {
  if (!catalogRouteId.trim()) {
    throw new Error('Chybí ID veřejné cesty.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogRouteRatingResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/rating`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({ rating }),
    }
  );

  if (!response.item) {
    throw new Error('Server nevrátil aktualizovanou veřejnou cestu.');
  }

  return response.item;
}

/**
 * Lehká komunitní validace (O6): potvrzení nebo rozporování jednoho signálu.
 *
 * Server vrací celý aktualizovaný bundle, takže detail cesty se dá rovnou
 * přepsat a nemusí se dotahovat zvlášť souhrn signálů.
 */
export async function submitPublicRouteValidation(
  catalogRouteId: string,
  signal: PublicRouteValidationSignal,
  verdict: PublicRouteValidationVerdict,
  note?: string | null
): Promise<PublicRouteBundle> {
  if (!catalogRouteId.trim()) {
    throw new Error('Chybí ID veřejné cesty.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogRouteValidationResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/validations/${encodeURIComponent(signal)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({ verdict, note: note?.trim() ? note.trim() : null }),
    }
  );

  if (!response.item) {
    throw new Error('Server nevrátil aktualizovanou veřejnou cestu.');
  }

  return response.item;
}

/** Odebrání vlastního komunitního signálu u veřejné cesty. */
export async function withdrawPublicRouteValidation(
  catalogRouteId: string,
  signal: PublicRouteValidationSignal
): Promise<PublicRouteBundle> {
  if (!catalogRouteId.trim()) {
    throw new Error('Chybí ID veřejné cesty.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogRouteValidationResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/validations/${encodeURIComponent(signal)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${account.config.auth_token}`,
      },
    }
  );

  if (!response.item) {
    throw new Error('Server nevrátil aktualizovanou veřejnou cestu.');
  }

  return response.item;
}

export async function fetchPublicRouteComments(catalogRouteId: string): Promise<PublicRouteComment[]> {
  if (!catalogRouteId.trim()) {
    return [];
  }

  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogRouteCommentsResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/comments`
  );
  return Array.isArray(response.items) ? response.items : [];
}

export async function createPublicRouteComment(catalogRouteId: string, comment: string): Promise<PublicRouteComment> {
  if (!catalogRouteId.trim()) {
    throw new Error('Chybí ID veřejné cesty.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogRouteCommentResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/comments`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({ comment }),
    }
  );

  if (!response.item) {
    throw new Error('Server nevrátil uložený komentář.');
  }

  return response.item;
}

export async function createPublicRouteReport(
  catalogRouteId: string,
  reasonCode: PublicRouteReportReasonCode,
  comment: string
): Promise<PublicRouteReport> {
  if (!catalogRouteId.trim()) {
    throw new Error('Chybí ID veřejné cesty.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogRouteReportResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/report`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({ reasonCode, comment }),
    }
  );

  if (!response.item) {
    throw new Error('Server nevrátil uložené nahlášení.');
  }

  return response.item;
}

export async function fetchPublicRouteHistory(catalogRouteId: string, limit = 12): Promise<PublicRouteVersion[]> {
  if (!catalogRouteId.trim()) {
    return [];
  }

  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogHistoryResponse>(
    `${serverUrl}/catalog/routes/${encodeURIComponent(catalogRouteId)}/history?limit=${encodeURIComponent(String(limit))}`
  );
  return Array.isArray(response.items) ? response.items : [];
}

export async function downloadPublicRoute(bundle: PublicRouteBundle, syncAfterImport = false): Promise<{
  alreadyPresent: boolean;
  linkedExisting: boolean;
  localRouteId: string | null;
  syncSummary: SyncRunSummary | null;
}> {
  const imported = await importPublicRouteBundle(bundle);
  if (imported.alreadyPresent) {
    return {
      alreadyPresent: true,
      linkedExisting: false,
      localRouteId: imported.localRouteId,
      syncSummary: null,
    };
  }

  if (!syncAfterImport) {
    return {
      alreadyPresent: false,
      linkedExisting: imported.linkedExisting,
      localRouteId: imported.localRouteId,
      syncSummary: null,
    };
  }

  return {
    alreadyPresent: false,
    linkedExisting: imported.linkedExisting,
    localRouteId: imported.localRouteId,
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
    skippedRoutes: [],
    failed: [],
  };

  const skip = (route: { id: string; name: string }, reason: SkipReason): void => {
    summary.skipped += 1;
    summary.skippedRoutes.push({ routeId: route.id, routeName: route.name, reason });
  };

  for (const route of routes) {
    if (!route.area_id) {
      skip(route, 'no_area');
      continue;
    }

    if (hasPendingPublishSubmission(route) && !routeNeedsSubmissionRefresh(route)) {
      skip(route, 'pending_review');
      continue;
    }

    if ((hasChangesRequestedPublishSubmission(route) || hasRejectedPublishSubmission(route)) && !routeNeedsSubmissionRefresh(route)) {
      skip(route, 'needs_changes');
      continue;
    }

    if (route.catalog_route_id && !routeNeedsPublishRefresh(route) && !hasPendingPublishSubmission(route)) {
      skip(route, 'already_published');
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
  verificationStatus: 'unverified' | 'verified';
  verifiedAt: string | null;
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
    verificationStatus: account.profile.verification_status,
    verifiedAt: account.profile.verified_at,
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
    verificationStatus: 'unverified' | 'verified';
    verifiedAt: string | null;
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
          quality: {
            approved_edit_count: 0,
            community_confirmation_count: 0,
            last_quality_check_at: route.updated_at,
            publisher_verification_status: accountContext.verificationStatus,
            publisher_verified_at: accountContext.verifiedAt,
          },
          rating_summary: {
            average_rating: route.rating > 0 ? route.rating : null,
            rating_count: route.rating > 0 ? 1 : 0,
            my_rating: route.rating > 0 ? route.rating : null,
          },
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
            route_status: route.route_status || '',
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
        throw new DuplicateCatalogCandidateError(duplicate.message, duplicate.existingItem, duplicate.duplicateMatch);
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
      publishReviewOutcome: submission.reviewOutcome ?? null,
      publishReviewComment: submission.reviewComment ?? null,
      publishReviewFieldCodes: submission.reviewFieldCodes ?? null,
      publishReviewedAt: submission.reviewedAt ?? null,
      publishSubmissionRevision: submission.revisionNumber ?? null,
    });

    // Fotka musí nahoru i tady, ne jen u rovnou zveřejněné cesty.
    //
    // Neověřený publisher tvoří návrh do fronty, a dřív se v téhle větvi
    // fotka nenahrála vůbec. Při schválení už ji nebylo kde vzít: v uloženém
    // payloadu návrhu je `photo_uri` vynulované, protože adresa souboru
    // z cizího telefonu je pro ostatní k ničemu. Fotka se tím ztrácela
    // každému, kdo není ověřený - tedy skoro všem.
    await publishRoutePhotoIfAny(route, submission.id, 'submission');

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
    publishReviewOutcome: null,
    publishReviewComment: null,
    publishReviewFieldCodes: null,
    publishReviewedAt: null,
    publishSubmissionRevision: null,
  });

  // Fotka cesty se při zveřejnění nahraje do katalogu.
  //
  // Dřív se nenahrávala vůbec: autor ji viděl u sebe (lokální soubor), ale
  // ve veřejné cestě nebyla žádná. Zpětná vazba to popsala jako „obrázky se
  // v katalogu nezobrazují, ale když si cestu najdu, tak tam jsou".
  await publishRoutePhotoIfAny(route, publishedItem.id);

  return {
    mode: 'published',
    item: publishedItem,
  };
}

/**
 * Nahraje lokální fotku cesty k její veřejné verzi.
 *
 * Selhání se jen zaloguje. Zveřejnění cesty je ta podstatná operace a
 * nepovedená fotka ho nesmí shodit - uživatel by jinak musel publikovat
 * znovu a vznikl by duplicitní návrh.
 */
async function publishRoutePhotoIfAny(
  route: ClimbingRoute,
  targetId: string,
  targetKind: 'route' | 'submission' = 'route'
): Promise<void> {
  const uri = route.photo_uri;
  // Vzdálená adresa znamená, že fotka na serveru už je.
  if (!uri || /^https?:\/\//i.test(uri)) {
    return;
  }

  try {
    // U návrhu se neptáme, co tam už je: fotky návrhu nejsou veřejně čitelné
    // a návrh je vždycky čerstvý, takže by to byl jen request navíc.
    if (targetKind === 'route') {
      const existing = await fetchCatalogPhotos('route', targetId);
      if (existing.length > 0) {
        return;
      }
    }

    const prepared = await preparePhotoForUpload(uri, { originalBytes: 0 });
    await uploadCatalogPhoto(targetKind, targetId, prepared);
  } catch (error) {
    console.warn('[catalog] fotku cesty se nepodařilo nahrát při zveřejnění', error);
  }
}

function keepRemoteUri(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? value.trim() : null;
}

/**
 * Komunitní fotky k oblastem a cestám.
 *
 * Bajty se nepřenáší v JSONu zpátky — výpis vrací jen metadata a klient si
 * obrázky natáhne přes `buildCatalogPhotoUri()`. Tím se dá nechat cachování
 * na `<Image>` a HTTP vrstvě místo toho, aby se base64 vozilo do paměti.
 */
const PHOTO_TARGET_SEGMENTS: Record<CatalogPhotoTargetKind, string> = {
  area: 'areas',
  route: 'routes',
  submission: 'submissions',
};

function photosEndpoint(serverUrl: string, targetKind: CatalogPhotoTargetKind, targetId: string): string {
  return `${serverUrl}/catalog/${PHOTO_TARGET_SEGMENTS[targetKind]}/${encodeURIComponent(targetId)}/photos`;
}

/** Manifest fotek oblasti pro offline balíček (krok 4). */
export interface CatalogAreaOfflineManifest {
  area: { id: string; name: string; routeCount: number };
  photos: CatalogPhoto[];
  totals: { photoCount: number; fullBytes: number; thumbBytes: number };
}

/**
 * Jeden request na všechny fotky oblasti i jejích cest.
 *
 * Bez tohohle by se offline balíček skládal z requestu na oblast plus jednoho
 * na každou cestu - pod skalami na pomalém připojení nejhorší možný tvar.
 */
export async function fetchCatalogAreaOfflineManifest(
  areaId: string
): Promise<CatalogAreaOfflineManifest> {
  if (!areaId.trim()) {
    throw new Error('Chybí ID oblasti.');
  }

  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  return fetchJson<CatalogAreaOfflineManifest>(
    `${serverUrl}/catalog/areas/${encodeURIComponent(areaId)}/offline-manifest`
  );
}

export async function fetchCatalogPhotos(
  targetKind: CatalogPhotoTargetKind,
  targetId: string
): Promise<CatalogPhoto[]> {
  if (!targetId.trim()) {
    return [];
  }

  const account = await getSyncAccount();
  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogPhotosResponse>(
    photosEndpoint(serverUrl, targetKind, targetId)
  );
  return Array.isArray(response.items) ? response.items : [];
}

export async function uploadCatalogPhoto(
  targetKind: CatalogPhotoTargetKind,
  targetId: string,
  photo: { imageBase64: string; thumbBase64: string; width: number; height: number },
  caption = ''
): Promise<CatalogPhoto> {
  if (!targetId.trim()) {
    throw new Error('Chybí ID cíle fotky.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetchJson<CatalogPhotoResponse>(
    photosEndpoint(serverUrl, targetKind, targetId),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({
        imageBase64: photo.imageBase64,
        thumbBase64: photo.thumbBase64,
        width: photo.width,
        height: photo.height,
        caption,
      }),
    }
  );

  if (!response.item) {
    throw new Error('Server nevrátil nahranou fotku.');
  }

  return response.item;
}

export async function deleteCatalogPhoto(photoId: string): Promise<void> {
  if (!photoId.trim()) {
    throw new Error('Chybí ID fotky.');
  }

  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  await fetchJson<{ result?: unknown }>(
    `${serverUrl}/catalog/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${account.config.auth_token}`,
      },
    }
  );
}

/** Základ URL pro fotky. Drží se stejné adresy jako zbytek sync API. */
export async function resolveCatalogPhotoBaseUrl(): Promise<string> {
  const account = await getSyncAccount();
  return normalizeServerUrl(account.config.server_url);
}

/**
 * URL bajtů fotky. Endpoint je veřejný a odpověď `immutable`, takže se dá
 * strčit přímo do `<Image source>` a nechat ji nacachovat.
 */
export function buildCatalogPhotoUri(
  baseUrl: string,
  photoId: string,
  variant: 'thumb' | 'full' = 'full'
): string {
  const query = variant === 'thumb' ? '?variant=thumb' : '';
  return `${normalizeServerUrl(baseUrl)}/catalog/photos/${encodeURIComponent(photoId)}/file${query}`;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, withAppVersionHeader(init));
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
    if (response.status === 426) {
      // Server nás odmítl jako starou verzi. Ať to ví i zbytek aplikace,
      // jinak by uživatel viděl jen nicneříkající chybu u každé akce.
      reportUnsupportedAppVersion(readAppVersionRejection(parsed));
      throw new SyncRequestError(message, response.status, parsed);
    }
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
  duplicateMatch: DuplicateMatchSummary | null;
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
    duplicateMatch: normalizeDuplicateMatchSummary(candidate.duplicateMatch),
  };
}

function normalizeDuplicateMatchSummary(value: unknown): DuplicateMatchSummary | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as DuplicateMatchSummary;
  const reasonLabels = Array.isArray(candidate.reasonLabels)
    ? candidate.reasonLabels.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  return {
    similarityScore: typeof candidate.similarityScore === 'number' ? candidate.similarityScore : null,
    confidence:
      candidate.confidence === 'high' || candidate.confidence === 'medium' || candidate.confidence === 'low'
        ? candidate.confidence
        : null,
    reasonLabels,
  };
}
