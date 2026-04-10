import { ClimbingRoute } from '../types';

type PublishStateRoute = Pick<ClimbingRoute, 'published_to_catalog' | 'published_at' | 'updated_at'>;

export function isRoutePublished(route: PublishStateRoute): boolean {
  return Boolean(route.published_to_catalog);
}

export function routeNeedsPublishRefresh(route: PublishStateRoute): boolean {
  if (!isRoutePublished(route) || !route.published_at) {
    return false;
  }

  const publishedAt = Date.parse(route.published_at);
  const updatedAt = Date.parse(route.updated_at);
  if (Number.isNaN(publishedAt) || Number.isNaN(updatedAt)) {
    return false;
  }

  return updatedAt > publishedAt;
}

export function getRoutePublishStatusLabel(route: PublishStateRoute): string {
  if (!isRoutePublished(route)) {
    return 'Nezveřejněno';
  }

  return routeNeedsPublishRefresh(route) ? 'Zveřejněno, čeká aktualizace' : 'Zveřejněno';
}
