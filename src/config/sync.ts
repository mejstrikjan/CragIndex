export const DEFAULT_SYNC_SERVER_URL = process.env.EXPO_PUBLIC_SYNC_SERVER_URL?.trim() || 'http://127.0.0.1:4000';

export function normalizeServerUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}
