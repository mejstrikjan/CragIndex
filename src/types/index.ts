import type { IconName } from '../components/Icon';

export type RouteType = 'boulder' | 'sport' | 'trad' | 'indoor';

export type GradeSystem = 'UIAA' | 'French' | 'V-scale' | 'Česká';

export const DEFAULT_GRADE_SYSTEM_BY_TYPE: Record<RouteType, GradeSystem> = {
  sport: 'French',
  trad: 'French',
  boulder: 'V-scale',
  indoor: 'Česká',
};

export const ROUTE_TYPE_OPTIONS: Array<{ value: RouteType; label: string; icon: IconName }> = [
  { value: 'sport', label: 'Sport', icon: 'bolt' },
  { value: 'boulder', label: 'Boulder', icon: 'boulder' },
  { value: 'trad', label: 'Trad', icon: 'routes' },
  { value: 'indoor', label: 'Indoor', icon: 'building' },
];

export type RockType = '' | 'sandstone' | 'limestone' | 'granite' | 'gneiss' | 'basalt' | 'conglomerate' | 'other';

export const ROCK_TYPE_OPTIONS: Array<{ value: RockType; label: string }> = [
  { value: '', label: 'Bez určení' },
  { value: 'sandstone', label: 'Pískovec' },
  { value: 'limestone', label: 'Vápenec' },
  { value: 'granite', label: 'Žula' },
  { value: 'gneiss', label: 'Rula' },
  { value: 'basalt', label: 'Čedič' },
  { value: 'conglomerate', label: 'Slepenec' },
  { value: 'other', label: 'Jiná skála' },
];

export const INDOOR_COLOR_OPTIONS = [
  'Červená',
  'Modrá',
  'Zelená',
  'Žlutá',
  'Oranžová',
  'Fialová',
  'Černá',
  'Bílá',
  'Růžová',
  'Šedá',
] as const;

export type IndoorColor = '' | (typeof INDOOR_COLOR_OPTIONS)[number];

export type AscentStyle =
  | 'flash'
  | 'redpoint'
  | 'onsight'
  | 'project'
  | 'toprope'
  /** Lanová cesta přelezená s předem zavěšenými expreskami. */
  | 'pinkpoint'
  /** Přelez boulderu, který nebyl flash. Na laně nedává smysl, tam je redpoint. */
  | 'solo';
export type AscentCategory = '' | 'training' | 'trip' | 'milestone' | 'competition';
export type RouteStatus = '' | 'wishlist' | 'project' | 'sent' | 'retired';
export type VerificationStatus = 'unverified' | 'verified';
export type PublishSubmissionStatus = 'pending' | 'approved' | 'changes_requested' | 'rejected';
export type PublishReviewOutcome =
  | 'approved'
  | 'merged_into_existing'
  | 'changes_requested'
  | 'duplicate_confirmed'
  | 'rejected_invalid'
  | 'rejected';
export type PublishReviewFieldCode =
  | 'route_name'
  | 'route_grade'
  | 'route_type'
  | 'route_status'
  | 'location'
  | 'description'
  | 'author_name'
  | 'uploaded_by'
  | 'coordinates';

export const ROUTE_STATUS_OPTIONS: Array<{ value: RouteStatus; label: string; icon: IconName | null }> = [
  { value: '', label: 'Bez stavu', icon: null },
  { value: 'wishlist', label: 'Wishlist', icon: 'star' },
  { value: 'project', label: 'Projekt', icon: 'target' },
  { value: 'sent', label: 'Vylezeno', icon: 'check' },
  { value: 'retired', label: 'Retired', icon: 'ban' },
];

export interface Area {
  id: string;
  name: string;
  type: RouteType;
  favorite: boolean;
  preview_uri: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface Crag {
  id: string;
  name: string;
  area_id: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface Sector {
  id: string;
  name: string;
  crag_id: string | null;
  area_id: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface ClimbingRoute {
  id: string;
  name: string;
  grade: string;
  grade_system: GradeSystem;
  grade_index: number;
  type: RouteType;
  description: string;
  rating: number; // 1-5
  latitude: number | null;
  longitude: number | null;
  area_id: string | null;
  crag_id: string | null;
  sector_id: string | null;
  photo_uri: string | null;
  rock_type: RockType;
  indoor_color: IndoorColor;
  author_name: string;
  uploaded_by_name: string;
  route_date: string;
  route_status: RouteStatus;
  favorite: boolean;
  published_to_catalog?: boolean;
  published_catalog_id?: string | null;
  published_at?: string | null;
  catalog_route_id?: string | null;
  catalog_source?: string | null;
  catalog_route_updated_at?: string | null;
  publish_submission_id?: string | null;
  publish_submission_status?: PublishSubmissionStatus | null;
  publish_submission_created_at?: string | null;
  publish_submission_updated_at?: string | null;
  publish_rejected_reason?: string | null;
  publish_review_outcome?: PublishReviewOutcome | null;
  publish_review_comment?: string | null;
  publish_review_field_codes?: PublishReviewFieldCode[] | null;
  publish_reviewed_at?: string | null;
  publish_submission_revision?: number | null;
  last_ascent_date?: string | null;
  ascent_count?: number;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface Ascent {
  id: string;
  route_id: string;
  session_id: string | null;
  date: string;
  style: AscentStyle;
  category: AscentCategory;
  success: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface ClimbingSession {
  id: string;
  name: string;
  notes: string;
  /**
   * S kým uživatel lezl, volným textem. Doplňuje propojení s přáteli,
   * které funguje jen s lidmi, kteří mají aplikaci a účet.
   */
  partners: string;
  date: string;
  /**
   * Oblast, ve které session běží.
   *
   * Slouží jako kontext pro seznam cest, ne jen jako údaj do statistik.
   * Session založená před touhle verzí ji nemá.
   */
  area_id: string | null;
  auto_name: boolean;
  started_at: string;
  ended_at: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

/**
 * Jediný seznam stylů výstupu - pořadí, popisky a pro jaké cesty se nabízí.
 * Dřív byl zkopírovaný ve statistikách, historii, deníku i kartě výstupu a
 * nový styl se musel přidávat na šesti místech.
 *
 * `rope` = jen lanové cesty, `boulder` = jen bouldery, `any` = obojí.
 */
export const ASCENT_STYLES: Array<{
  value: AscentStyle;
  label: string;
  scope: 'any' | 'rope' | 'boulder';
}> = [
  { value: 'onsight', label: 'On-sight', scope: 'any' },
  { value: 'flash', label: 'Flash', scope: 'any' },
  { value: 'redpoint', label: 'Redpoint', scope: 'rope' },
  { value: 'pinkpoint', label: 'Pinkpoint', scope: 'rope' },
  { value: 'solo', label: 'Solo', scope: 'boulder' },
  { value: 'toprope', label: 'Top rope', scope: 'rope' },
  { value: 'project', label: 'Projekt', scope: 'any' },
];

export function getAscentStyleLabel(style: AscentStyle): string {
  return ASCENT_STYLES.find((item) => item.value === style)?.label ?? style;
}

export function createEmptyStyleCounts(): Record<AscentStyle, number> {
  return Object.fromEntries(ASCENT_STYLES.map((item) => [item.value, 0])) as Record<AscentStyle, number>;
}

/**
 * Styly, které dávají smysl pro daný typ cesty. U `indoor` nevíme, jestli
 * jde o boulder nebo lano, takže se nabízí všechno.
 */
export function getAscentStylesForRouteType(routeType: RouteType | null | undefined): AscentStyle[] {
  return ASCENT_STYLES.filter((item) => {
    if (item.scope === 'any' || !routeType || routeType === 'indoor') {
      return true;
    }
    return routeType === 'boulder' ? item.scope === 'boulder' : item.scope === 'rope';
  }).map((item) => item.value);
}

export const ASCENT_CATEGORIES: Array<{ value: AscentCategory; label: string }> = [
  { value: '', label: 'Bez kategorie' },
  { value: 'training', label: 'Trénink' },
  { value: 'trip', label: 'Výjezd' },
  { value: 'milestone', label: 'Milník' },
  { value: 'competition', label: 'Závody' },
];

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  verification_status: VerificationStatus;
  verified_at: string | null;
  verified_by_admin_id: string | null;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface SyncConfig {
  server_url: string;
  current_user_id: string | null;
  last_cursor: number;
  last_synced_at: string | null;
  auth_token: string | null;
  auth_expires_at: string | null;
}

export interface SyncAccount {
  profile: UserProfile | null;
  config: SyncConfig;
  isAuthenticated: boolean;
}

export interface ModerationNotification {
  id: string;
  kind: 'submission_approved' | 'changes_requested' | 'submission_rejected' | 'account_verified';
  route_id: string | null;
  route_name: string | null;
  submission_id: string | null;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
}

export interface PublicRouteQualityMetadata {
  approved_edit_count: number;
  community_confirmation_count: number;
  last_quality_check_at: string | null;
  publisher_verification_status: VerificationStatus;
  publisher_verified_at: string | null;
  /** Počet komunitních potvrzení (lehká validace) přes všechny signály. */
  community_validation_count?: number;
  /** Počet komunitních rozporů přes všechny signály. */
  community_dispute_count?: number;
}

/** Signál lehké komunitní validace veřejné cesty. */
export type PublicRouteValidationSignal = 'existence' | 'grade' | 'location';

/** Hlas uživatele u jednoho signálu. */
export type PublicRouteValidationVerdict = 'confirm' | 'dispute';

export interface PublicRouteValidationSignalSummary {
  confirm_count: number;
  dispute_count: number;
  my_verdict: PublicRouteValidationVerdict | null;
  my_note: string | null;
}

/**
 * Souhrn komunitních signálů jedné veřejné cesty.
 *
 * Servery před verzí s fází O6 ho neposílají, stejně jako starší záznamy
 * v lokální cache katalogu - proto je v bundlu volitelný a UI si ho čte
 * přes `getCommunitySignals`.
 */
export interface PublicRouteCommunitySignals {
  signals: Record<PublicRouteValidationSignal, PublicRouteValidationSignalSummary>;
  confirm_total: number;
  dispute_total: number;
  disputed: boolean;
}

export interface PublicRouteRatingSummary {
  average_rating: number | null;
  rating_count: number;
  my_rating: number | null;
}

export interface PublicRouteComment {
  id: string;
  catalogRouteId: string;
  userId: string;
  username: string;
  comment: string;
  createdAt: string | null;
  updatedAt: string | null;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
}

/**
 * `submission` je návrh čekající na schválení. Fotka se k němu nahraje hned
 * při zveřejnění a při schválení se přepojí na vzniklou katalogovou cestu —
 * jinak by se ztratila, protože v payloadu návrhu je lokální adresa fotky
 * vynulovaná.
 */
export type CatalogPhotoTargetKind = 'area' | 'route' | 'submission';

/** Komunitní fotka u oblasti nebo cesty. Bajty se tahají zvlášť přes URL. */
export interface CatalogPhoto {
  id: string;
  targetKind: CatalogPhotoTargetKind;
  catalogAreaId: string | null;
  catalogRouteId: string | null;
  userId: string;
  username: string;
  caption: string;
  contentType: string;
  width: number;
  height: number;
  /** Velikost detailní varianty v bajtech. */
  byteSize: number;
  /** Velikost náhledu v bajtech. */
  thumbByteSize: number;
  status: 'visible' | 'hidden';
  createdAt: string | null;
  updatedAt: string | null;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
}

export interface PublicCatalogAreaSummary {
  id: string;
  name: string;
  type: RouteType;
  /** Veřejná adresa ikony oblasti. Starší server ji neposílá. */
  previewUri?: string | null;
  routeCount: number;
}

export type PublicRouteReportReasonCode = 'incorrect' | 'unsafe' | 'duplicate' | 'closed' | 'other';
export type PublicRouteReportStatus = 'open' | 'reviewing' | 'resolved' | 'rejected';

export interface PublicRouteReport {
  id: string;
  catalogRouteId: string;
  reporterUserId: string;
  reasonCode: PublicRouteReportReasonCode;
  comment: string | null;
  status: PublicRouteReportStatus;
  createdAt: string | null;
  updatedAt: string | null;
  resolvedAt: string | null;
  resolvedByAdminId: string | null;
  resolutionNote: string | null;
}

export interface PublicRouteBundle {
  id: string;
  source: string;
  source_url: string | null;
  rating_summary: PublicRouteRatingSummary;
  quality: PublicRouteQualityMetadata;
  community_signals?: PublicRouteCommunitySignals;
  area: Area | null;
  crag: Crag | null;
  sector: Sector | null;
  route: ClimbingRoute;
}

export const UIAA_GRADES = [
  'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VII+',
  'VIII-', 'VIII', 'VIII+', 'IX-', 'IX', 'IX+',
  'X-', 'X', 'X+', 'XI-', 'XI', 'XI+', 'XII-', 'XII',
];

export const FRENCH_GRADES = [
  '1', '2', '3', '4a', '4b', '4c',
  '5a', '5b', '5c', '6a', '6a+', '6b', '6b+', '6c', '6c+',
  '7a', '7a+', '7b', '7b+', '7c', '7c+',
  '8a', '8a+', '8b', '8b+', '8c', '8c+',
  '9a', '9a+', '9b', '9b+', '9c',
];

export const V_SCALE_GRADES = [
  'V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8',
  'V9', 'V10', 'V11', 'V12', 'V13', 'V14', 'V15', 'V16', 'V17',
];

export const CZECH_GRADES = [
  '3', '4', '4+',
  '5-', '5', '5+',
  '6-', '6', '6+',
  '7-', '7', '7+',
  '8-', '8', '8+',
  '9-', '9', '9+',
  '10-', '10', '10+',
  '11-', '11', '11+',
  '12-', '12', '12+',
];

export function getGradesForSystem(system: GradeSystem): string[] {
  switch (system) {
    case 'UIAA': return UIAA_GRADES;
    case 'French': return FRENCH_GRADES;
    case 'V-scale': return V_SCALE_GRADES;
    case 'Česká': return CZECH_GRADES;
  }
}

export function getGradeIndex(grade: string, system: GradeSystem): number {
  const grades = getGradesForSystem(system);
  const idx = grades.indexOf(grade);
  return idx >= 0 ? idx : -1;
}

/**
 * Rozsah data přidání cesty do aplikace.
 *
 * Předvolby se drží relativně (ne jako konkrétní datumy), aby „posledních
 * 7 dní“ zůstalo správné i zítra. Na konkrétní hranice se přepočítávají
 * až při dotazu — viz resolveDateAddedRange v utils/routeFilters.
 */
export type DateAddedPreset = 'any' | 'last7' | 'last30' | 'last90' | 'thisYear' | 'custom';

/**
 * Filtr podle toho, jestli je cesta vylezená.
 *
 * `unclimbed` je to, čemu se v UI říká „skrýt vylezené“ — zůstanou jen cesty
 * bez zapsaného výstupu.
 */
export type AscentFilter = 'all' | 'unclimbed' | 'climbed';

export interface FilterState {
  types: RouteType[];
  /**
   * Omezení na vybrané oblasti. Prázdné pole = bez omezení.
   *
   * Předvyplňuje se z oblasti běžící session (kontext), ale je to normální
   * filtr - uživatel ho může zrušit nebo nastavit ručně.
   */
  areaIds: string[];
  /**
   * Omezení na vybrané sektory. Prázdné pole = bez omezení.
   *
   * Drží se ID, ne jména - sektor se dá přejmenovat, aniž by filtr přestal
   * platit.
   */
  sectorIds: string[];
  gradeMin: string;
  gradeMax: string;
  gradeSystem: GradeSystem;
  minRating: number;
  statuses: RouteStatus[];
  favoritesOnly: boolean;
  ascentState: AscentFilter;
  dateAddedPreset: DateAddedPreset;
  /** Jen pro předvolbu 'custom', ve formátu YYYY-MM-DD. */
  dateAddedFrom: string;
  dateAddedTo: string;
}

export type SortField = 'name' | 'grade' | 'rating' | 'updated_at' | 'created_at';
export type SortDirection = 'asc' | 'desc';

export interface SortState {
  field: SortField;
  direction: SortDirection;
}

// Notification types
export type NotificationType =
  | 'submission_approved'
  | 'submission_rejected'
  | 'submission_changes_requested'
  | 'new_route_in_watched_area'
  | 'route_updated'
  | 'report_resolved'
  | 'mention'
  | 'new_submission_pending'
  | 'new_report'
  | 'submission_flagged'
  | 'high_priority_report'
  | 'moderator_digest'
  // Zprávy od správce: schránka, ne událost v aplikaci.
  | 'admin_message'
  | 'announcement'
  | 'maintenance'
  // Přátelé: někdo si mě přidal kódem, někdo mě zve do společné session.
  | 'friend_added'
  | 'session_invite';

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  payload: NotificationPayload | null;
  read: boolean;
  createdAt: string;
  /** Audit doručení (O14). Starší server je neposílá. */
  readAt?: string | null;
  clickedAt?: string | null;
  /** Neprázdné = notifikace je v archivu, ne v inboxu. */
  archivedAt?: string | null;
}

export interface NotificationPayload {
  submissionId?: string;
  catalogRouteId?: string;
  routeName?: string;
  reason?: string;
  comment?: string;
  areaId?: string;
  areaName?: string;
  changeDescription?: string;
  reportId?: string;
  status?: string;
  resolutionNote?: string;
  mentionedBy?: string;
  commentId?: string;
  submitterName?: string;
  /** Jen u notifikací o přátelích. */
  groupId?: string;
  friendUserId?: string;
  friendName?: string;
  reasonCode?: string;
  flagReason?: string;
  priority?: string;
  /** Jen u souhrnu moderátorské fronty. */
  pendingSubmissionCount?: number;
  openReportCount?: number;
  highPriorityReportCount?: number;
  since?: string;
}

export interface NotificationPreferences {
  userId: string;
  submissionApproved: boolean;
  submissionRejected: boolean;
  submissionChangesRequested: boolean;
  newRouteInWatchedArea: boolean;
  routeUpdated: boolean;
  reportResolved: boolean;
  mention: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  /** Týdenní souhrn novinek ve sledovaných oblastech e-mailem (O13). */
  emailWeeklyDigest?: boolean;
  emailDigestSentAt?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * Moderátorské předvolby. Server je posílá všem, ale nastavují se v adminu,
   * takže v mobilní appce jsou volitelné a jen pro čtení.
   */
  newSubmissionPending?: boolean;
  newReport?: boolean;
  submissionFlagged?: boolean;
  highPriorityReport?: boolean;
  moderatorDigest?: boolean;
  moderatorFrequency?: 'immediate' | 'daily' | 'off';
  moderatorDigestSentAt?: string | null;
}

/** Reputace publishera (O8). Server ji počítá, neukládá. */
export interface PublisherReputation {
  userId: string;
  username: string | null;
  email: string | null;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
  stats: {
    approvedCount: number;
    rejectedCount: number;
    changesRequestedCount: number;
    pendingCount: number;
    ownedRouteCount: number;
    describedRouteCount: number;
    communityConfirmCount: number;
    communityDisputeCount: number;
    openReportCount: number;
    lastSubmissionAt: string | null;
    reviewedCount: number;
    approvalRate: number | null;
    rejectionRate: number | null;
  };
  level: {
    level: 'newcomer' | 'contributor' | 'trusted' | 'verified';
    label: string;
    nextLevel: string | null;
    approvedToNext: number;
  };
  recommendation: {
    recommended: boolean;
    reasons: string[];
  };
  /** Konkrétní kroky, čím si uživatel reputaci zvedne. */
  improvements: string[];
}

/** Co server umí doručit. E-mail bez nastaveného providera nefunguje. */
export interface NotificationChannels {
  push: { configured: boolean };
  email: { configured: boolean; provider: string; reason: string | null };
}

// Watchlist types
export type WatchlistEntityType = 'area' | 'crag' | 'sector' | 'route';

export interface WatchlistItem {
  id: string;
  userId: string;
  entityType: WatchlistEntityType;
  entityId: string;
  createdAt: string;
}

export interface WatchlistFeedItem {
  id: string;
  catalogRouteId: string;
  versionNumber: number;
  action: 'created' | 'updated' | 'retired' | 'reactivated' | 'deleted';
  routeName: string;
  areaName: string;
  areaId: string;
  createdAt: string;
}
