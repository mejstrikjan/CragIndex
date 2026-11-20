import {
  AscentFilter,
  DateAddedPreset,
  FilterState,
  GradeSystem,
  ROUTE_STATUS_OPTIONS,
  ROUTE_TYPE_OPTIONS,
  RouteStatus,
  SortField,
  SortState,
  getGradesForSystem,
} from '../types';
import { formatStoredDate, parseStoredDate, toStoredDate } from './date';

export const DEFAULT_ROUTE_FILTER: FilterState = {
  types: [],
  areaIds: [],
  sectorIds: [],
  gradeMin: '',
  gradeMax: '',
  gradeSystem: 'French',
  minRating: 0,
  statuses: [],
  favoritesOnly: false,
  ascentState: 'all',
  dateAddedPreset: 'any',
  dateAddedFrom: '',
  dateAddedTo: '',
};

export const DATE_ADDED_PRESETS: Array<{ value: DateAddedPreset; label: string }> = [
  { value: 'any', label: 'Kdykoli' },
  { value: 'last7', label: '7 dní' },
  { value: 'last30', label: '30 dní' },
  { value: 'last90', label: '3 měsíce' },
  { value: 'thisYear', label: 'Letos' },
  { value: 'custom', label: 'Vlastní' },
];

export const ASCENT_FILTER_OPTIONS: Array<{ value: AscentFilter; label: string }> = [
  { value: 'all', label: 'Vše' },
  { value: 'unclimbed', label: 'Nevylezené' },
  { value: 'climbed', label: 'Vylezené' },
];

/**
 * Filtr vylezenosti z FilterState, tolerantně.
 *
 * Stejně jako u `resolveDateAddedRange`: filtr poskládaný jinde než z
 * `DEFAULT_ROUTE_FILTER` pole nemusí mít vůbec, a to nemá shodit dotaz.
 */
export function resolveAscentFilter(filter: FilterState): AscentFilter {
  return filter.ascentState === 'unclimbed' || filter.ascentState === 'climbed'
    ? filter.ascentState
    : 'all';
}

/** Popisek filtru vylezenosti pro štítek v liště. */
export function describeAscentFilter(value: AscentFilter): string {
  return ASCENT_FILTER_OPTIONS.find((option) => option.value === value)?.label ?? 'Vše';
}

export const DEFAULT_ROUTE_SORT: SortState = {
  field: 'updated_at',
  direction: 'desc',
};

export const ROUTE_SORT_OPTIONS: Array<{ field: SortField; label: string }> = [
  { field: 'updated_at', label: 'Naposledy upravené' },
  { field: 'created_at', label: 'Datum přidání' },
  { field: 'name', label: 'Název' },
  { field: 'grade', label: 'Obtížnost' },
  { field: 'rating', label: 'Hodnocení' },
];

export const GRADE_SYSTEMS: GradeSystem[] = ['French', 'Česká', 'UIAA', 'V-scale'];

/** Počet aktivních filtrů pro odznak na tlačítku. Řazení se nepočítá. */
/**
 * Vybrané sektory, tolerantně.
 *
 * Stejný důvod jako u `resolveDateAddedRange`: filtr poskládaný jinde než
 * z `DEFAULT_ROUTE_FILTER` tohle pole mít nemusí (třeba uložený ze starší
 * verze aplikace) a to nesmí shodit dotaz.
 */
export function resolveSectorIds(filter: FilterState): string[] {
  return Array.isArray(filter.sectorIds) ? filter.sectorIds : [];
}

/**
 * Vybrané oblasti, tolerantně - ze stejného důvodu jako u sektorů.
 *
 * Tohle pole nese i kontext běžící session, takže se na něj dívá i lišta nad
 * seznamem (štítek „Oblast X“).
 */
export function resolveAreaIds(filter: FilterState): string[] {
  return Array.isArray(filter.areaIds) ? filter.areaIds : [];
}

export function countActiveRouteFilters(filter: FilterState): number {
  return (
    filter.types.length +
    resolveAreaIds(filter).length +
    resolveSectorIds(filter).length +
    filter.statuses.length +
    (filter.minRating > 0 ? 1 : 0) +
    (filter.gradeMin || filter.gradeMax ? 1 : 0) +
    (filter.favoritesOnly ? 1 : 0) +
    (resolveAscentFilter(filter) !== 'all' ? 1 : 0) +
    (isDateAddedActive(filter) ? 1 : 0)
  );
}

/** Omezuje filtr datum přidání? Prázdný vlastní rozsah se nepočítá. */
export function isDateAddedActive(filter: FilterState): boolean {
  if (filter.dateAddedPreset === 'any') {
    return false;
  }
  if (filter.dateAddedPreset === 'custom') {
    return Boolean(filter.dateAddedFrom || filter.dateAddedTo);
  }
  return true;
}

/**
 * Přepočte filtr na konkrétní hranice jako ISO instanty.
 *
 * `created_at` se v databázi ukládá přes `toISOString()`, tedy v UTC, kdežto
 * uživatel vybírá lokální datum. Hranice proto vznikají z lokální půlnoci
 * a až ta se překládá do UTC — jinak by cesta přidaná dnes v 00:30 našeho
 * času (= 22:30 UTC předchozího dne) z dnešního rozsahu vypadla.
 *
 * Horní hranice je nevýlučná: je to lokální půlnoc dne následujícího po
 * `dateAddedTo`, takže se do rozsahu vejde celý poslední den.
 */
export function resolveDateAddedRange(filter: FilterState): {
  fromIso: string | null;
  toIsoExclusive: string | null;
} {
  const startOfToday = startOfLocalDay(new Date());

  switch (filter.dateAddedPreset) {
    case 'any':
      return { fromIso: null, toIsoExclusive: null };

    case 'last7':
      return { fromIso: shiftDays(startOfToday, -6).toISOString(), toIsoExclusive: null };

    case 'last30':
      return { fromIso: shiftDays(startOfToday, -29).toISOString(), toIsoExclusive: null };

    case 'last90':
      return { fromIso: shiftDays(startOfToday, -89).toISOString(), toIsoExclusive: null };

    case 'thisYear':
      return {
        fromIso: new Date(startOfToday.getFullYear(), 0, 1, 0, 0, 0, 0).toISOString(),
        toIsoExclusive: null,
      };

    case 'custom': {
      const fromIso = filter.dateAddedFrom
        ? startOfLocalDay(parseStoredDate(filter.dateAddedFrom)).toISOString()
        : null;
      const toIsoExclusive = filter.dateAddedTo
        ? shiftDays(startOfLocalDay(parseStoredDate(filter.dateAddedTo)), 1).toISOString()
        : null;
      return { fromIso, toIsoExclusive };
    }

    default:
      // Filtr poskládaný mimo DEFAULT_ROUTE_FILTER nemusí pole mít vůbec.
      // Bez omezení je bezpečnější než spadnout v dotazu.
      return { fromIso: null, toIsoExclusive: null };
  }
}

function startOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 0, 0, 0, 0);
}

function shiftDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
}

/** Dnešní datum ve tvaru YYYY-MM-DD pro výchozí hodnotu pickeru. */
export function getTodayFilterDate(): string {
  return toStoredDate(new Date());
}

/** Popisek filtru datum přidání pro štítek v liště. */
export function describeDateAdded(filter: FilterState): string {
  if (filter.dateAddedPreset === 'custom') {
    const from = filter.dateAddedFrom ? formatStoredDate(filter.dateAddedFrom) : null;
    const to = filter.dateAddedTo ? formatStoredDate(filter.dateAddedTo) : null;

    if (from && to) {
      return `${from} – ${to}`;
    }
    if (from) {
      return `od ${from}`;
    }
    if (to) {
      return `do ${to}`;
    }
    return 'Vlastní rozsah';
  }

  const preset = DATE_ADDED_PRESETS.find((option) => option.value === filter.dateAddedPreset);
  return preset ? `Přidáno: ${preset.label}` : 'Datum přidání';
}

export function hasActiveRouteFilters(filter: FilterState): boolean {
  return countActiveRouteFilters(filter) > 0;
}

/**
 * Jeden odebíratelný štítek v liště nad seznamem. `clear` vrací nový stav
 * filtru bez dané podmínky, takže lišta nemusí znát vnitřnosti FilterState.
 */
export interface RouteFilterChip {
  key: string;
  label: string;
  clear: (filter: FilterState) => FilterState;
}

/** Aktivní filtry jako štítky, v pořadí odpovídajícím sekcím v panelu. */
export function buildRouteFilterChips(
  filter: FilterState,
  /** Jména sektorů podle ID, ať štítek neukazuje UUID. */
  sectorNames: Record<string, string> = {},
  /** Jména oblastí podle ID, ze stejného důvodu. */
  areaNames: Record<string, string> = {}
): RouteFilterChip[] {
  const chips: RouteFilterChip[] = [];

  resolveAreaIds(filter).forEach((areaId) => {
    chips.push({
      key: `area-${areaId}`,
      label: areaNames[areaId] ?? 'Oblast',
      clear: (current) => ({
        ...current,
        areaIds: resolveAreaIds(current).filter((item) => item !== areaId),
      }),
    });
  });

  resolveSectorIds(filter).forEach((sectorId) => {
    chips.push({
      key: `sector-${sectorId}`,
      label: sectorNames[sectorId] ?? 'Sektor',
      clear: (current) => ({
        ...current,
        sectorIds: resolveSectorIds(current).filter((item) => item !== sectorId),
      }),
    });
  });

  filter.types.forEach((type) => {
    const label = ROUTE_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type;
    chips.push({
      key: `type-${type}`,
      label,
      clear: (current) => ({ ...current, types: current.types.filter((item) => item !== type) }),
    });
  });

  if (filter.gradeMin || filter.gradeMax) {
    const grades = getGradesForSystem(filter.gradeSystem);
    const from = filter.gradeMin || grades[0];
    const to = filter.gradeMax || grades[grades.length - 1];
    chips.push({
      key: 'grade',
      label: from === to ? from : `${from} – ${to}`,
      clear: (current) => ({ ...current, gradeMin: '', gradeMax: '' }),
    });
  }

  if (filter.minRating > 0) {
    chips.push({
      key: 'rating',
      label: `${filter.minRating}+ hvězd`,
      clear: (current) => ({ ...current, minRating: 0 }),
    });
  }

  filter.statuses.forEach((status) => {
    const label = ROUTE_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
    chips.push({
      key: `status-${status}`,
      label,
      clear: (current) => ({
        ...current,
        statuses: current.statuses.filter((item) => item !== status),
      }),
    });
  });

  if (filter.favoritesOnly) {
    chips.push({
      key: 'favorites',
      label: 'Oblíbené',
      clear: (current) => ({ ...current, favoritesOnly: false }),
    });
  }

  const ascentState = resolveAscentFilter(filter);
  if (ascentState !== 'all') {
    chips.push({
      key: 'ascentState',
      label: describeAscentFilter(ascentState),
      clear: (current) => ({ ...current, ascentState: 'all' }),
    });
  }

  if (isDateAddedActive(filter)) {
    chips.push({
      key: 'dateAdded',
      label: describeDateAdded(filter),
      clear: (current) => ({
        ...current,
        dateAddedPreset: 'any',
        dateAddedFrom: '',
        dateAddedTo: '',
      }),
    });
  }

  return chips;
}

/** Popisek aktuálního řazení pro lištu. */
export function describeRouteSort(sort: SortState): string {
  const label = ROUTE_SORT_OPTIONS.find((option) => option.field === sort.field)?.label ?? 'Řazení';
  return sort.direction === 'asc' ? `${label} ↑` : `${label} ↓`;
}

/** Přepne typ cesty a u jediného vybraného typu nastaví jeho výchozí stupnici. */
export function toggleRouteType(
  filter: FilterState,
  type: FilterState['types'][number],
  defaultSystemByType: Record<string, GradeSystem>
): FilterState {
  const types = filter.types.includes(type)
    ? filter.types.filter((item) => item !== type)
    : [...filter.types, type];

  if (types.length === 1) {
    return {
      ...filter,
      types,
      gradeSystem: defaultSystemByType[types[0]],
      gradeMin: '',
      gradeMax: '',
    };
  }

  return { ...filter, types };
}

export function toggleRouteStatus(filter: FilterState, status: RouteStatus): FilterState {
  const statuses = filter.statuses.includes(status)
    ? filter.statuses.filter((item) => item !== status)
    : [...filter.statuses, status];

  return { ...filter, statuses };
}

