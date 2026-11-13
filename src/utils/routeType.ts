import { ROUTE_TYPE_OPTIONS, type RouteType } from '../types';

/**
 * Lidský popisek typu cesty.
 *
 * Do UI se dřív na pár místech tiskla rovnou hodnota z databáze
 * („sport“, „boulder“), přitom labely jsou v `ROUTE_TYPE_OPTIONS`.
 */
export function describeRouteType(type: RouteType | string | null | undefined): string {
  if (!type) {
    return '';
  }

  return ROUTE_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? String(type);
}
