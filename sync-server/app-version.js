/**
 * Nejnižší povolená verze aplikace.
 *
 * Aplikace posílá svoji verzi v hlavičce `X-App-Version` a server starší
 * klienty na app endpointy nepustí — odpoví 426 Upgrade Required. Je to
 * potřeba proto, že klient a server si drží společný kontrakt (sync, katalog,
 * fotky) a stará aplikace by na nové odpovědi reagovala rozbitě, nebo by
 * posílala data, která už server neumí uložit.
 *
 * Limit se nastavuje přes `SYNC_MIN_APP_VERSION`. Hodnota `0.0.0` kontrolu
 * vypne, takže se dá nasadit server i bez vynucování.
 */

const DEFAULT_MIN_APP_VERSION = '2.11.0';

const MIN_APP_VERSION = normalizeVersionString(
  process.env.SYNC_MIN_APP_VERSION || DEFAULT_MIN_APP_VERSION
);

/**
 * Nejnovější vydaná verze aplikace.
 *
 * Je to něco jiného než minimální podporovaná verze. Minimální verze říká
 * „níž už tě server nepustí", nejnovější říká „tohle je venku". Díky tomu jde
 * ohlásit novou verzi i tehdy, když se aktualizace vynucovat nemá - uživatel
 * uvidí ve schránce, že něco vyšlo, a stáhne si to, až bude chtít.
 *
 * Bez nastavení se rovná minimální verzi, takže se nic neohlásí navíc.
 */
const DEFAULT_LATEST_APP_VERSION = '2.6.0';

const LATEST_APP_VERSION = normalizeVersionString(
  process.env.SYNC_LATEST_APP_VERSION || DEFAULT_LATEST_APP_VERSION || MIN_APP_VERSION
);

/**
 * Kam poslat uživatele pro aktualizaci.
 *
 * Default je Play, ať to funguje i na Railway, kde se proměnné nastavují
 * v dashboardu a snadno se na ně zapomene. Přes `SYNC_APP_UPDATE_URL` se dá
 * přesměrovat jinam (jiný store, vlastní APK) bez vydání nové aplikace.
 */
const DEFAULT_APP_UPDATE_URL = 'https://play.google.com/store/apps/details?id=app.cragindex.mobile';

const APP_UPDATE_URL = (process.env.SYNC_APP_UPDATE_URL || DEFAULT_APP_UPDATE_URL).trim();

const APP_VERSION_HEADER = 'x-app-version';

/**
 * Cesty bez kontroly verze, každá z jiného důvodu:
 *
 *  - `/health`, `/app-version` — klient se musí umět zeptat, i když je starý.
 *  - `/admin…` — admin web běží v prohlížeči, hlavičku neposílá.
 *  - `/auth/login`, `DELETE /auth/account` — tohle volá i veřejná stránka
 *    pro smazání účtu. Zrušení účtu musí jít i ze staré aplikace.
 *  - `GET /catalog/photos/:id/file` — bajty fotek tahá `<Image>`, kterému se
 *    vlastní hlavičky přidávají těžko a zabily by cachování.
 *  - `POST /feedback` — hlášení chyby musí projít právě i ze staré verze.
 *    Typicky je ta stará verze důvod, proč uživatel píše.
 */
function isVersionCheckExempt(method, pathname) {
  if (method === 'OPTIONS') {
    return true;
  }
  if (pathname === '/health' || pathname === '/app-version') {
    return true;
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return true;
  }
  // Veřejné stránky otevírá prohlížeč, ne aplikace, takže hlavičku s verzí
  // neposílá. Bez výjimky by úvodní stránka i dokumenty vracely 426.
  if (pathname === '/' || pathname === '/styles.css') {
    return true;
  }
  if (pathname === '/terms' || pathname.startsWith('/terms/')) {
    return true;
  }
  if (pathname === '/katalog' || pathname.startsWith('/katalog/')) {
    return true;
  }
  // Čtení katalogu z prohlížeče.
  //
  // Veřejný web běží bez aplikace, takže hlavičku s verzí nemá odkud vzít -
  // a kvůli CORS by ji ani nemohl poslat, `Access-Control-Allow-Headers` ji
  // nepovoluje. Vyjmuté je jen GET: zápisy (hodnocení, komentáře, fotky,
  // hlášení) kontrakt dál hlídají, protože je posílá aplikace.
  if (method === 'GET' && pathname.startsWith('/catalog/')) {
    return true;
  }
  // Googlebot si pro ověření domény sahá pro soubor bez hlavičky s verzí.
  if (pathname.startsWith('/google') && pathname.endsWith('.html')) {
    return true;
  }
  if (pathname === '/privacy' || pathname.startsWith('/privacy/')) {
    return true;
  }
  if (pathname === '/delete-account' || pathname.startsWith('/delete-account/')) {
    return true;
  }
  // Odkaz na odhlášení z e-mailů otevírá prohlížeč, ne aplikace, takže
  // hlavičku s verzí neposílá.
  if (pathname === '/unsubscribe') {
    return true;
  }
  if (pathname === '/auth/login') {
    return true;
  }
  // Přihlášení Googlem z prohlížeče. Hlavičku s verzí nemá odkud vzít a CORS
  // by ji stejně nepustil, stejně jako u přihlášení heslem výš.
  if (pathname === '/auth/google' || pathname === '/auth/providers') {
    return true;
  }
  if (method === 'DELETE' && pathname === '/auth/account') {
    return true;
  }
  // Veřejná stránka /account: přihlášení v prohlížeči a změna jména.
  if (pathname === '/account' || pathname.startsWith('/account/')) {
    return true;
  }
  if (method === 'POST' && (pathname === '/auth/change-username' || pathname === '/auth/logout')) {
    return true;
  }
  if (method === 'POST' && pathname === '/feedback') {
    return true;
  }
  if (
    method === 'GET' &&
    pathname.startsWith('/catalog/photos/') &&
    pathname.endsWith('/file')
  ) {
    return true;
  }

  return false;
}

/**
 * Hodí `AppVersionError`, pokud požadavek přišel ze starší aplikace.
 *
 * Chybějící hlavička se bere jako "příliš stará" — verze před zavedením téhle
 * kontroly ji neposílají a právě ty je potřeba zastavit. Jiný než app klient
 * (curl, admin web) si cesty bere z výjimek výš.
 */
function enforceMinAppVersion(request, requestUrl) {
  if (isVersionCheckEnabled() === false) {
    return;
  }
  if (isVersionCheckExempt(request.method, requestUrl.pathname)) {
    return;
  }

  const rawVersion = request.headers[APP_VERSION_HEADER];
  const clientVersion = normalizeVersionString(
    Array.isArray(rawVersion) ? rawVersion[0] : rawVersion
  );

  if (!clientVersion) {
    throw new AppVersionError(
      `Tahle verze aplikace už není podporovaná. Aktualizujte na ${MIN_APP_VERSION} nebo novější.`
    );
  }

  if (compareVersions(clientVersion, MIN_APP_VERSION) < 0) {
    throw new AppVersionError(
      `Aplikace ve verzi ${clientVersion} už není podporovaná. Aktualizujte na ${MIN_APP_VERSION} nebo novější.`
    );
  }
}

function isVersionCheckEnabled() {
  return Boolean(MIN_APP_VERSION) && compareVersions(MIN_APP_VERSION, '0.0.0') > 0;
}

/** Odpověď pro `GET /app-version`. Klient si podle ní řekne uživateli sám. */
function getAppVersionRequirement() {
  return {
    minVersion: MIN_APP_VERSION,
    // Nikdy ne nižší než minimální - jinak by klient dostal protimluv.
    latestVersion:
      compareVersions(LATEST_APP_VERSION, MIN_APP_VERSION) < 0 ? MIN_APP_VERSION : LATEST_APP_VERSION,
    enforced: isVersionCheckEnabled(),
    updateUrl: APP_UPDATE_URL || null,
    versionHeader: 'X-App-Version',
  };
}

/**
 * Porovná dvě verze `x.y.z`. Vrací <0, 0, >0 jako každý comparator.
 *
 * Předvolba (`2.2.0-beta.1`) se zahazuje — pro tuhle kontrolu je `2.2.0-beta`
 * stejně dobrá jako `2.2.0`, jinak by tester s předvolbou dostal zeď.
 * Chybějící části jsou nuly, takže `2.2` == `2.2.0`.
 */
function compareVersions(left, right) {
  const leftParts = parseVersion(left);
  const rightParts = parseVersion(right);

  for (let index = 0; index < 3; index += 1) {
    const difference = leftParts[index] - rightParts[index];
    if (difference !== 0) {
      return difference < 0 ? -1 : 1;
    }
  }

  return 0;
}

function parseVersion(value) {
  const normalized = normalizeVersionString(value);
  const core = normalized.split('-')[0];
  const parts = core.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });

  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function normalizeVersionString(value) {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  // Zahodí `v` prefix a cokoli, co nevypadá jako verze.
  const match = /^v?(\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?)$/.exec(trimmed);
  return match ? match[1] : '';
}

class AppVersionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AppVersionError';
    this.statusCode = 426;
    this.code = 'app_version_unsupported';
    this.minVersion = MIN_APP_VERSION;
    // Ať se klient nemusí doptávat na /app-version, když ho zastavíme
    // uprostřed práce — v odpovědi má všechno, co potřebuje na obrazovku.
    this.updateUrl = APP_UPDATE_URL || null;
  }
}

module.exports = {
  APP_UPDATE_URL,
  DEFAULT_APP_UPDATE_URL,
  APP_VERSION_HEADER,
  AppVersionError,
  DEFAULT_MIN_APP_VERSION,
  MIN_APP_VERSION,
  compareVersions,
  enforceMinAppVersion,
  getAppVersionRequirement,
  isVersionCheckEnabled,
  isVersionCheckExempt,
  normalizeVersionString,
  parseVersion,
};
