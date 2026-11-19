const { OAuth2Client } = require('google-auth-library');

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

let cachedClient = null;

class GoogleAuthError extends Error {
  constructor(message, statusCode = 401) {
    super(message);
    this.name = 'GoogleAuthError';
    this.statusCode = statusCode;
  }
}

/**
 * Povolené audience ID tokenu. Android i iOS klient posílá token vystavený na
 * *web* client ID (to je ten, co se v appce předává jako `webClientId`), ale
 * necháváme projít i nativní client IDs, aby to nepadalo při změně konfigurace.
 */
function getAllowedAudiences() {
  const raw = [
    process.env.GOOGLE_WEB_CLIENT_ID,
    process.env.GOOGLE_ANDROID_CLIENT_ID,
    process.env.GOOGLE_IOS_CLIENT_ID,
  ]
    .concat(String(process.env.GOOGLE_EXTRA_CLIENT_IDS || '').split(','))
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean);

  return Array.from(new Set(raw));
}

function isGoogleAuthConfigured() {
  return getAllowedAudiences().length > 0;
}

function getClient() {
  if (!cachedClient) {
    cachedClient = new OAuth2Client();
  }
  return cachedClient;
}

/**
 * Ověří Google ID token a vrátí normalizovaný profil.
 * Podpis ověřuje google-auth-library proti Google JWKS (včetně cache),
 * my navíc kontrolujeme issuer, audience a ověřenost e-mailu.
 */
async function verifyGoogleIdToken(idToken) {
  const normalizedToken = typeof idToken === 'string' ? idToken.trim() : '';
  if (!normalizedToken) {
    throw new GoogleAuthError('Chybí Google ID token.', 400);
  }

  const audience = getAllowedAudiences();
  if (audience.length === 0) {
    throw new GoogleAuthError(
      'Přihlášení přes Google není na serveru nastavené (chybí GOOGLE_WEB_CLIENT_ID).',
      503
    );
  }

  let ticket;
  try {
    ticket = await getClient().verifyIdToken({
      idToken: normalizedToken,
      audience,
    });
  } catch (error) {
    throw new GoogleAuthError(`Google ID token je neplatný: ${error.message}`, 401);
  }

  const payload = ticket.getPayload();
  if (!payload) {
    throw new GoogleAuthError('Google ID token neobsahuje payload.', 401);
  }

  if (!GOOGLE_ISSUERS.includes(payload.iss)) {
    throw new GoogleAuthError('Google ID token má neočekávaného vystavitele.', 401);
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email) {
    throw new GoogleAuthError('Google účet neposkytl e-mailovou adresu.', 400);
  }

  // Bez ověřeného e-mailu by se dal cizí účet přebrat přes shodu e-mailu.
  if (payload.email_verified !== true) {
    throw new GoogleAuthError('Google účet nemá ověřený e-mail.', 403);
  }

  const googleSub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!googleSub) {
    throw new GoogleAuthError('Google ID token neobsahuje identifikátor účtu.', 401);
  }

  return {
    googleSub,
    email,
    displayName: pickDisplayName(payload, email),
    avatarUrl: typeof payload.picture === 'string' && payload.picture.trim() ? payload.picture.trim() : null,
  };
}

function pickDisplayName(payload, email) {
  const candidates = [payload.name, payload.given_name, email.split('@')[0]];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return email;
}

module.exports = {
  GoogleAuthError,
  isGoogleAuthConfigured,
  verifyGoogleIdToken,
};
