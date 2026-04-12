import { ClimbingRoute } from '../types';

type PublishStateRoute = Pick<
  ClimbingRoute,
  | 'published_to_catalog'
  | 'published_at'
  | 'updated_at'
  | 'catalog_route_id'
  | 'catalog_route_updated_at'
  | 'publish_submission_status'
  | 'publish_submission_updated_at'
>;

export function isRoutePublished(route: PublishStateRoute): boolean {
  return Boolean(route.published_to_catalog || route.catalog_route_id);
}

export function hasPendingPublishSubmission(route: PublishStateRoute): boolean {
  return route.publish_submission_status === 'pending';
}

export function hasRejectedPublishSubmission(route: PublishStateRoute): boolean {
  return route.publish_submission_status === 'rejected';
}

export function hasChangesRequestedPublishSubmission(route: PublishStateRoute): boolean {
  return route.publish_submission_status === 'changes_requested';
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

export function routeNeedsSubmissionRefresh(route: PublishStateRoute): boolean {
  if (!route.publish_submission_status || !route.publish_submission_updated_at) {
    return false;
  }

  const submittedAt = Date.parse(route.publish_submission_updated_at);
  const updatedAt = Date.parse(route.updated_at);
  if (Number.isNaN(submittedAt) || Number.isNaN(updatedAt)) {
    return false;
  }

  return updatedAt > submittedAt;
}

export function getRoutePublishStatusLabel(route: PublishStateRoute): string {
  if (hasPendingPublishSubmission(route)) {
    return isRoutePublished(route)
      ? 'Zveřejněno, čeká schválení aktualizace'
      : 'Čeká na schválení';
  }

  if (hasRejectedPublishSubmission(route)) {
    return isRoutePublished(route)
      ? 'Zveřejněno, poslední aktualizace byla zamítnutá'
      : 'Zamítnuto';
  }

  if (hasChangesRequestedPublishSubmission(route)) {
    return isRoutePublished(route)
      ? 'Zveřejněno, nová úprava čeká na doplnění'
      : 'Potřebuje úpravu před schválením';
  }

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
