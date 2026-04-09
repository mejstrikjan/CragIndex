export interface RouteNameUniquenessInput {
  name: string;
  area_id: string | null;
  crag_id: string | null;
  sector_id: string | null;
  latitude: number | null;
  longitude: number | null;
}

export const ROUTE_NAME_UNIQUE_INDEX = 'idx_routes_unique_name_per_place';
export const DUPLICATE_ROUTE_NAME_MESSAGE =
  'Na stejném místě už existuje cesta se stejným názvem.';

export function buildRouteNameUniquenessParams(input: RouteNameUniquenessInput): Array<string> {
  const location = buildRouteLocationKeys(input);
  return [
    input.name.trim().toLowerCase(),
    location.areaKey,
    location.cragKey,
    location.sectorKey,
    location.latitudeKey,
    location.longitudeKey,
  ];
}

export function buildRouteNameUniquenessKey(input: RouteNameUniquenessInput): string {
  return buildRouteNameUniquenessParams(input).join('|');
}

export function getRouteNameUniquenessWhereSql(alias = ''): string {
  const prefix = alias ? `${alias}.` : '';
  return `LOWER(TRIM(${prefix}name)) = ?
    AND COALESCE(${prefix}area_id, '') = ?
    AND COALESCE(${prefix}crag_id, '') = ?
    AND COALESCE(${prefix}sector_id, '') = ?
    AND CASE
      WHEN COALESCE(${prefix}area_id, '') <> ''
        OR COALESCE(${prefix}crag_id, '') <> ''
        OR COALESCE(${prefix}sector_id, '') <> ''
      THEN ''
      WHEN ${prefix}latitude IS NULL THEN ''
      ELSE printf('%.5f', ${prefix}latitude)
    END = ?
    AND CASE
      WHEN COALESCE(${prefix}area_id, '') <> ''
        OR COALESCE(${prefix}crag_id, '') <> ''
        OR COALESCE(${prefix}sector_id, '') <> ''
      THEN ''
      WHEN ${prefix}longitude IS NULL THEN ''
      ELSE printf('%.5f', ${prefix}longitude)
    END = ?`;
}

export function getRouteNameUniquenessIndexSql(): string {
  return `LOWER(TRIM(name)),
    COALESCE(area_id, ''),
    COALESCE(crag_id, ''),
    COALESCE(sector_id, ''),
    CASE
      WHEN COALESCE(area_id, '') <> ''
        OR COALESCE(crag_id, '') <> ''
        OR COALESCE(sector_id, '') <> ''
      THEN ''
      WHEN latitude IS NULL THEN ''
      ELSE printf('%.5f', latitude)
    END,
    CASE
      WHEN COALESCE(area_id, '') <> ''
        OR COALESCE(crag_id, '') <> ''
        OR COALESCE(sector_id, '') <> ''
      THEN ''
      WHEN longitude IS NULL THEN ''
      ELSE printf('%.5f', longitude)
    END`;
}

export function isDuplicateRouteNameError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes(ROUTE_NAME_UNIQUE_INDEX) ||
    message.includes('UNIQUE constraint failed')
  );
}

function buildRouteLocationKeys(input: RouteNameUniquenessInput): {
  areaKey: string;
  cragKey: string;
  sectorKey: string;
  latitudeKey: string;
  longitudeKey: string;
} {
  const areaKey = input.area_id ?? '';
  const cragKey = input.crag_id ?? '';
  const sectorKey = input.sector_id ?? '';
  const hasHierarchyLocation = areaKey !== '' || cragKey !== '' || sectorKey !== '';

  return {
    areaKey,
    cragKey,
    sectorKey,
    latitudeKey: hasHierarchyLocation || input.latitude === null ? '' : input.latitude.toFixed(5),
    longitudeKey: hasHierarchyLocation || input.longitude === null ? '' : input.longitude.toFixed(5),
  };
}
