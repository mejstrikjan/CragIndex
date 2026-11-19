/**
 * Přihlášení přes Google je zatím vypnuté.
 *
 * Zapne se až po nastavení OAuth clientů v Google Cloud konzoli a po doplnění
 * obou proměnných do `.env` / `eas.json`:
 *
 *   EXPO_PUBLIC_GOOGLE_SIGN_IN_ENABLED=true
 *   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...apps.googleusercontent.com
 *
 * Dokud je vypnuté, appka se nativního modulu vůbec nedotkne (import v
 * `services/googleAuth.ts` je líný), takže build nepotřebuje nic navíc.
 */
const GOOGLE_SIGN_IN_ENABLED = process.env.EXPO_PUBLIC_GOOGLE_SIGN_IN_ENABLED?.trim() === 'true';

/**
 * Client IDs z Google Cloud konzole.
 *
 * `webClientId` je povinný i na Androidu - Google na něj vystaví ID token
 * (audience), který pak ověřuje náš sync server. Android client ID se do appky
 * nezadává, Google si ho dohledá podle package name a SHA-1 podpisu.
 */
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || '';

export const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || '';

/**
 * Jediná podmínka, podle které se tlačítko "Pokračovat s Googlem" zobrazuje.
 * Musí platit obojí: vypínač je zapnutý a známe web client ID.
 */
export const IS_GOOGLE_SIGN_IN_CONFIGURED = GOOGLE_SIGN_IN_ENABLED && Boolean(GOOGLE_WEB_CLIENT_ID);
