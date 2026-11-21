import { PublisherReputation } from '../types';
import { getSyncAccount } from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';
import { appVersionHeaders } from '../config/appVersion';

/**
 * Moderace z mobilu.
 *
 * Volá namespace `/moderation/*`, ne `/admin/api/*`. Důvod je na serveru:
 * aplikace drží aplikační token, kdežto admin rozhraní běží na oddělených
 * admin session. `/moderation/*` ten token přijme, ověří, že k e-mailu
 * existuje aktivní admin účet s rolí, a vystaví jen agendy, které dávají
 * smysl na telefonu. Správa účtů, hesel a provozní sweepy zůstávají webu.
 */

export type ModeratorRole = 'admin' | 'moderator';

export interface ModeratorIdentity {
  role: ModeratorRole;
  name: string | null;
}

export interface ModerationSummary {
  pendingSubmissions: number;
  openReports: number;
  /** Nebezpečné a zavřené cesty. Prodleva u nich může někomu ublížit. */
  urgentReports: number;
  newFeedback: number;
}

export type SubmissionStatus = 'pending' | 'approved' | 'changes_requested' | 'rejected';

export interface ModerationSubmission {
  id: string;
  userId: string;
  username: string | null;
  email: string | null;
  verificationStatus: string | null;
  submissionStatus: SubmissionStatus;
  reviewOutcome: string | null;
  reviewComment: string | null;
  revisionNumber: number | null;
  createdAt: string | null;
  routeName: string | null;
  routeGrade: string | null;
  locationLabel: string | null;
  duplicateCatalogId: string | null;
  /** Rozdíl proti katalogu, když server nějaký spočítal. */
  diff?: Array<{ fieldCode?: string; label?: string; before?: string | null; after?: string | null }>;
}

export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'rejected';

export interface ModerationReport {
  id: string;
  catalogRouteId: string;
  routeName: string | null;
  routeGrade: string | null;
  locationLabel: string | null;
  reporterUsername: string | null;
  reasonCode: string;
  comment: string | null;
  status: ReportStatus;
  createdAt: string | null;
  resolutionNote: string | null;
}

export type FeedbackStatus = 'new' | 'triaged' | 'resolved' | 'rejected';

export interface ModerationFeedback {
  id: string;
  kind: string;
  message: string;
  status: FeedbackStatus;
  contactEmail: string | null;
  appVersion: string | null;
  platform: string | null;
  createdAt: string | null;
  adminNote: string | null;
}

async function moderationRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetch(`${serverUrl}${path}`, {
    ...init,
    headers: {
      ...appVersionHeaders(),
      'Content-Type': 'application/json',
      Authorization: `Bearer ${account.config.auth_token}`,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new Error('Server vrátil neplatnou odpověď.');
  }

  if (!response.ok) {
    // 403 tu není chyba programu, ale normální stav: uživatel prostě
    // moderátor není. Volající to pozná podle textu, ne podle pádu.
    throw new Error(payload?.message || `Požadavek selhal (${response.status}).`);
  }

  return payload as T;
}

/**
 * Je přihlášený uživatel moderátor?
 *
 * Vrací `null` i při chybě sítě - sekce moderace se pak prostě nenabídne.
 * Je to doplněk rozhraní, ne něco, kvůli čemu má aplikace hlásit chybu.
 */
export async function fetchModeratorIdentity(): Promise<ModeratorIdentity | null> {
  try {
    const result = await moderationRequest<{ moderator: ModeratorIdentity | null }>('/moderation/me');
    return result.moderator ?? null;
  } catch {
    return null;
  }
}

export async function fetchModerationSummary(): Promise<ModerationSummary> {
  const result = await moderationRequest<{ summary: ModerationSummary }>('/moderation/summary');
  return result.summary;
}

export async function fetchModerationSubmissions(
  status: SubmissionStatus | 'all' = 'pending'
): Promise<ModerationSubmission[]> {
  const result = await moderationRequest<{ items?: ModerationSubmission[] }>(
    `/moderation/submissions?status=${encodeURIComponent(status)}`
  );
  return Array.isArray(result.items) ? result.items : [];
}

/** Rozhodnutí o návrhu. Komentář je u vrácení i zamítnutí povinný. */
export async function reviewSubmission(
  submissionId: string,
  action: 'approve' | 'changes-requested' | 'reject',
  options: { comment?: string; outcome?: string; targetCatalogId?: string | null } = {}
): Promise<void> {
  await moderationRequest(`/moderation/submissions/${encodeURIComponent(submissionId)}/${action}`, {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

export async function fetchModerationReports(
  status: ReportStatus | 'all' = 'open'
): Promise<ModerationReport[]> {
  const result = await moderationRequest<{ items?: ModerationReport[] }>(
    `/moderation/reports?status=${encodeURIComponent(status)}`
  );
  return Array.isArray(result.items) ? result.items : [];
}

export async function updateReportStatus(
  reportId: string,
  status: ReportStatus,
  resolutionNote?: string
): Promise<void> {
  await moderationRequest(`/moderation/reports/${encodeURIComponent(reportId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, resolutionNote }),
  });
}

export async function fetchModerationFeedback(
  status: FeedbackStatus | 'all' = 'new'
): Promise<ModerationFeedback[]> {
  const result = await moderationRequest<{ items?: ModerationFeedback[] }>(
    `/moderation/feedback?status=${encodeURIComponent(status)}`
  );
  return Array.isArray(result.items) ? result.items : [];
}

export async function updateFeedbackStatus(
  feedbackId: string,
  status: FeedbackStatus,
  adminNote?: string
): Promise<void> {
  await moderationRequest(`/moderation/feedback/${encodeURIComponent(feedbackId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, adminNote }),
  });
}

export async function fetchPublisherCandidates(
  recommendedOnly = true
): Promise<PublisherReputation[]> {
  const result = await moderationRequest<{ items?: PublisherReputation[] }>(
    `/moderation/publishers?recommended=${recommendedOnly ? '1' : '0'}&limit=50`
  );
  return Array.isArray(result.items) ? result.items : [];
}

export async function verifyPublisher(
  userId: string,
  verified: boolean
): Promise<void> {
  await moderationRequest(`/moderation/publishers/${encodeURIComponent(userId)}/verify`, {
    method: 'POST',
    body: JSON.stringify({ verificationStatus: verified ? 'verified' : 'unverified' }),
  });
}

export type BroadcastType = 'admin_message' | 'announcement' | 'maintenance';

export interface BroadcastRecord {
  id: string;
  type: BroadcastType;
  title: string;
  body: string | null;
  audience: string;
  recipientCount: number;
  createdAt: string | null;
  createdByName: string | null;
}

/** Co už se uživatelům rozeslalo. Brání tomu poslat totéž dvakrát. */
export async function fetchBroadcasts(): Promise<BroadcastRecord[]> {
  const result = await moderationRequest<{ items?: BroadcastRecord[] }>('/moderation/broadcasts');
  return Array.isArray(result.items) ? result.items : [];
}

/** Rozešle zprávu do schránek uživatelů. Smí jen role admin. */
export async function sendBroadcast(input: {
  type: BroadcastType;
  title: string;
  body?: string;
}): Promise<{ recipientCount: number }> {
  const result = await moderationRequest<{ broadcast: { recipientCount: number } }>(
    '/moderation/broadcasts',
    { method: 'POST', body: JSON.stringify(input) }
  );
  return { recipientCount: result.broadcast?.recipientCount ?? 0 };
}
