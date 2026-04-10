import { ClimbingRoute } from '../types';

type PublishStateRoute = Pick<
  ClimbingRoute,
  'published_to_catalog' | 'published_at' | 'updated_at' | 'catalog_route_id' | 'catalog_route_updated_at'
>;

export function isRoutePublished(route: PublishStateRoute): boolean {
  return Boolean(route.published_to_catalog || route.catalog_route_id);
}

export function routeNeedsPublishRefresh(route: PublishStateRoute): boolean {
  const baselineTimestamp = route.catalog_route_updated_at || route.published_at || null;
  if (!isRoutePublished(route) || !baselineTimestamp) {
    return false;
  }

  const publishedAt = Date.parse(baselineTimestamp);
  const updatedAt = Date.parse(route.updated_at);
  if (Number.isNaN(publishedAt) || Number.isNaN(updatedAt)) {
    return false;
  }

  return updatedAt > publishedAt;
}

export function getRoutePublishStatusLabel(route: PublishStateRoute): string {
  if (route.catalog_route_id && !route.published_to_catalog) {
    return routeNeedsPublishRefresh(route)
      ? 'Navázáno na otevřenou databázi, čeká aktualizace'
      : 'Navázáno na otevřenou databázi';
  }

  if (!isRoutePublished(route)) {
    return 'Nezveřejněno';
  }

  return routeNeedsPublishRefresh(route) ? 'Zveřejněno, čeká aktualizace' : 'Zveřejněno';
}
