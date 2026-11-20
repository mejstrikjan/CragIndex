import {
  PublicRouteBundle,
  PublicRouteCommunitySignals,
  PublicRouteQualityMetadata,
  PublicRouteValidationSignal,
  ROUTE_TYPE_OPTIONS,
} from '../types';
import type { PublicRouteVersion } from '../services/syncService';
import type { CatalogUiFilters } from '../components/CatalogFilterSheet';

/** Oblast katalogu se vnořenými skupinami podle skály a sektoru. */
export interface CatalogAreaGroup {
  key: string;
  label: string;
  totalCount: number;
  locations: Array<{ key: string; label: string; items: PublicRouteBundle[] }>;
}

/** Odebíratelný štítek aktivního filtru katalogu. */
export interface CatalogFilterChip {
  key: string;
  label: string;
  clear: (filters: CatalogUiFilters) => CatalogUiFilters;
}

/**
 * Aktivní filtry jako štítky pro lištu nad seznamem. Hledaný text se do
 * štítků nedává — ten má v liště vlastní pole s křížkem.
 */
export function buildCatalogFilterChips(filters: CatalogUiFilters): CatalogFilterChip[] {
  const chips: CatalogFilterChip[] = [];

  if (filters.type) {
    const typeLabel =
      ROUTE_TYPE_OPTIONS.find((option) => option.value === filters.type)?.label || filters.type;
    chips.push({
      key: 'type',
      label: typeLabel,
      clear: (current) => ({ ...current, type: '' }),
    });
  }
  if (filters.gradeSystem) {
    chips.push({
      key: 'gradeSystem',
      label: filters.gradeSystem,
      clear: (current) => ({ ...current, gradeSystem: '' }),
    });
  }
  if (filters.hasDescription) {
    chips.push({
      key: 'hasDescription',
      label: 'S popisem',
      clear: (current) => ({ ...current, hasDescription: false }),
    });
  }
  if (filters.undownloadedOnly) {
    chips.push({
      key: 'undownloadedOnly',
      label: 'Nové pro mě',
      clear: (current) => ({ ...current, undownloadedOnly: false }),
    });
  }

  return chips;
}

/**
 * Kolik z už načtených cest by filtr propustil.
 *
 * Slouží jen jako odhad pro tlačítko v panelu filtrů. Hledaný text se
 * vyhodnocuje na serveru, takže se do odhadu nezapočítává.
 */
export function countMatchingCatalogItems(
  items: PublicRouteBundle[],
  filters: CatalogUiFilters,
  localCatalogIds: Set<string>
): number {
  return items.filter((bundle) => {
    if (filters.type && bundle.route.type !== filters.type) {
      return false;
    }
    if (filters.gradeSystem && bundle.route.grade_system !== filters.gradeSystem) {
      return false;
    }
    if (filters.hasDescription && !bundle.route.description) {
      return false;
    }
    if (filters.undownloadedOnly && localCatalogIds.has(bundle.id)) {
      return false;
    }
    return true;
  }).length;
}

/** Popis místa ve formátu "Skála > Sektor" pro hlavičku karty. */
export function buildSectionLocationLabel(bundle: PublicRouteBundle): string {
  return buildLocationGroupLabel(bundle);
}

export function groupCatalogByArea(items: PublicRouteBundle[]): CatalogAreaGroup[] {
  const sorted = [...items].sort((left, right) =>
    [
      left.area?.name || 'Bez oblasti',
      left.crag?.name || '',
      left.sector?.name || '',
      left.route.name || '',
    ]
      .join('\u0000')
      .localeCompare(
        [
          right.area?.name || 'Bez oblasti',
          right.crag?.name || '',
          right.sector?.name || '',
          right.route.name || '',
        ].join('\u0000'),
        'cs'
      )
  );

  return sorted.reduce<CatalogAreaGroup[]>((groups, item) => {
    const areaLabel = item.area?.name?.trim() || 'Bez oblasti';
    const areaKey = item.area?.id || `area-${areaLabel.toLowerCase()}`;
    const locationLabel = buildLocationGroupLabel(item);
    const locationKey = buildLocationGroupKey(item, areaKey, locationLabel);
    let areaGroup = groups[groups.length - 1];

    if (!areaGroup || areaGroup.key !== areaKey) {
      areaGroup = { key: areaKey, label: areaLabel, totalCount: 0, locations: [] };
      groups.push(areaGroup);
    }

    areaGroup.totalCount += 1;
    let locationGroup = areaGroup.locations[areaGroup.locations.length - 1];
    if (!locationGroup || locationGroup.key !== locationKey) {
      locationGroup = { key: locationKey, label: locationLabel, items: [] };
      areaGroup.locations.push(locationGroup);
    }

    locationGroup.items.push(item);
    return groups;
  }, []);
}

function buildLocationGroupLabel(bundle: PublicRouteBundle): string {
  const parts = [bundle.crag?.name, bundle.sector?.name].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  return parts.length > 0 ? parts.join(' > ') : 'Bez bližší lokace';
}

function buildLocationGroupKey(bundle: PublicRouteBundle, areaKey: string, locationLabel: string): string {
  return [
    areaKey,
    bundle.crag?.id || 'no-crag',
    bundle.sector?.id || 'no-sector',
    locationLabel.toLowerCase(),
  ].join('::');
}

export function formatCatalogVersionAction(action: PublicRouteVersion['action']): string {
  switch (action) {
    case 'created':
      return 'Založení veřejné trasy';
    case 'updated':
      return 'Úprava veřejné trasy';
    case 'retired':
      return 'Retire';
    case 'reactivated':
      return 'Obnovení';
    case 'deleted':
      return 'Smazání';
    default:
      return action;
  }
}

export function buildCatalogVersionActorLabel(version: PublicRouteVersion): string {
  if (version.actorAdminName || version.actorAdminId) {
    return `Moderátor: ${version.actorAdminName || version.actorAdminId}`;
  }
  if (version.actorUsername || version.actorUserId) {
    return `Publisher: ${version.actorUsername || version.actorUserId}`;
  }
  return '';
}

export function formatCatalogTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('cs-CZ');
}

export function buildRouteQualityBadges(quality: PublicRouteQualityMetadata): Array<{
  label: string;
  tone: 'success' | 'warning' | 'primary';
}> {
  const badges: Array<{ label: string; tone: 'success' | 'warning' | 'primary' }> = [];
  const lastCheckAgeDays = calculateAgeInDays(quality.last_quality_check_at);
  const validationCount = quality.community_validation_count ?? 0;
  const disputeCount = quality.community_dispute_count ?? 0;

  if (quality.community_confirmation_count >= 1 || validationCount >= 1) {
    badges.push({ label: 'Potvrzeno komunitou', tone: 'success' });
  }
  if (quality.publisher_verification_status === 'verified') {
    badges.push({ label: 'Ověřený publisher', tone: 'primary' });
  }
  if (lastCheckAgeDays !== null && lastCheckAgeDays <= 120) {
    badges.push({ label: 'Nedávno upraveno', tone: 'success' });
  }
  // Rozpor od komunity je silnější signál než stáří poslední kontroly:
  // záznam, který někdo aktivně rozporuje, potřebuje kontrolu vždycky.
  if (
    disputeCount > 0 ||
    badges.length === 0 ||
    lastCheckAgeDays === null ||
    lastCheckAgeDays > 365
  ) {
    badges.push({ label: 'Potřebuje kontrolu', tone: 'warning' });
  }

  return badges;
}

const EMPTY_COMMUNITY_SIGNALS: PublicRouteCommunitySignals = {
  signals: {
    existence: { confirm_count: 0, dispute_count: 0, my_verdict: null, my_note: null },
    grade: { confirm_count: 0, dispute_count: 0, my_verdict: null, my_note: null },
    location: { confirm_count: 0, dispute_count: 0, my_verdict: null, my_note: null },
  },
  confirm_total: 0,
  dispute_total: 0,
  disputed: false,
};

/**
 * Komunitní signály bundlu s doplněnými nulami.
 *
 * Starší server ani starší záznam v lokální cache katalogu signály neposílá,
 * takže UI nesmí spoléhat na to, že v bundlu jsou.
 */
export function getCommunitySignals(bundle: PublicRouteBundle): PublicRouteCommunitySignals {
  const raw = bundle.community_signals;
  if (!raw || !raw.signals) {
    return EMPTY_COMMUNITY_SIGNALS;
  }

  return {
    signals: {
      existence: { ...EMPTY_COMMUNITY_SIGNALS.signals.existence, ...raw.signals.existence },
      grade: { ...EMPTY_COMMUNITY_SIGNALS.signals.grade, ...raw.signals.grade },
      location: { ...EMPTY_COMMUNITY_SIGNALS.signals.location, ...raw.signals.location },
    },
    confirm_total: raw.confirm_total ?? 0,
    dispute_total: raw.dispute_total ?? 0,
    disputed: Boolean(raw.disputed),
  };
}

/** Texty pro tlačítka lehké validace v detailu veřejné cesty. */
export const COMMUNITY_SIGNAL_LABELS: Record<
  PublicRouteValidationSignal,
  { title: string; confirm: string; dispute: string }
> = {
  existence: {
    title: 'Existence cesty',
    confirm: 'Cesta tam je',
    dispute: 'Cestu jsem nenašel',
  },
  grade: {
    title: 'Obtížnost',
    confirm: 'Obtížnost sedí',
    dispute: 'Obtížnost nesedí',
  },
  location: {
    title: 'Lokace',
    confirm: 'Lokace sedí',
    dispute: 'Lokace nesedí',
  },
};

export const COMMUNITY_SIGNAL_ORDER: PublicRouteValidationSignal[] = [
  'existence',
  'grade',
  'location',
];

/** Jednořádkový souhrn hlasů u jednoho signálu. */
export function formatCommunitySignalMeta(
  summary: { confirm_count: number; dispute_count: number }
): string {
  if (summary.confirm_count === 0 && summary.dispute_count === 0) {
    return 'Zatím bez hlasů';
  }

  const parts: string[] = [];
  if (summary.confirm_count > 0) {
    parts.push(`${summary.confirm_count}× potvrzeno`);
  }
  if (summary.dispute_count > 0) {
    parts.push(`${summary.dispute_count}× rozpor`);
  }
  return parts.join(' · ');
}

export function buildRouteQualitySummary(quality: PublicRouteQualityMetadata): string {
  const parts: string[] = [];

  if (quality.community_confirmation_count > 0) {
    parts.push(
      quality.community_confirmation_count === 1
        ? '1 schválená komunitní úprava'
        : `${quality.community_confirmation_count} schválené komunitní úpravy`
    );
  } else if (quality.approved_edit_count > 0) {
    parts.push(
      quality.approved_edit_count === 1
        ? '1 schválená katalogová úprava'
        : `${quality.approved_edit_count} schválené katalogové úpravy`
    );
  }

  const validationCount = quality.community_validation_count ?? 0;
  if (validationCount > 0) {
    parts.push(
      validationCount === 1 ? '1 potvrzení od komunity' : `${validationCount} potvrzení od komunity`
    );
  }

  const disputeCount = quality.community_dispute_count ?? 0;
  if (disputeCount > 0) {
    parts.push(disputeCount === 1 ? '1 rozpor' : `${disputeCount} rozpory`);
  }

  if (quality.last_quality_check_at) {
    parts.push(`poslední kontrola ${formatCatalogDateOnly(quality.last_quality_check_at)}`);
  }

  return parts.join(' · ');
}

export function formatCommunityRatingMeta(averageRating: number | null, ratingCount: number): string {
  if (averageRating === null || ratingCount <= 0) {
    return 'Zatím bez hlasů';
  }

  const formattedAverage = Number.isInteger(averageRating) ? String(averageRating) : averageRating.toFixed(1);
  return `${formattedAverage}/5 · ${ratingCount} ${ratingCount === 1 ? 'hlas' : ratingCount < 5 ? 'hlasy' : 'hlasů'}`;
}

function calculateAgeInDays(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000));
}

export function formatCatalogDateOnly(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('cs-CZ');
}
