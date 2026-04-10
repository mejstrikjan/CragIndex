export const DEFAULT_SYNC_SERVER_URL =
  process.env.EXPO_PUBLIC_SYNC_SERVER_URL?.trim() || 'https://openclimb-production.up.railway.app';

export function normalizeServerUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}
