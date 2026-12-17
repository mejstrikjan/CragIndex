const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URL } = require('node:url');
const { DEFAULT_HOST, DEFAULT_PORT, DEFAULT_USER_ID, ENTITY_NAMES } = require('./contracts');
const { ensureDatabaseReady } = require('./db');
const {
  createAdminUser,
  deleteAdminUser,
  getAdminSession,
  listAdminUsers,
  grantAdminRoleToEmail,
  loginAdmin,
  loginAdminWithGoogle,
  logoutAdmin,
  updateAdminUser,
  AdminAuthError,
} = require('./auth');
const {
  adminResetUserPassword,
  changeUserPassword,
  UserAuthError,
  getUserSession,
  loginUser,
  getAppUserById,
  loginWithGoogle,
  logoutUser,
  registerUser,
  setUserVerificationStatus,
  changeUsername,
} = require('./user-auth');
const { isGoogleAuthConfigured } = require('./google-auth');
const {
  deleteCatalogRoute,
  countPublicRouteCatalog,
  getCatalogRoute,
  getCatalogRouteHistory,
  getPublicRouteCatalog,
  listCatalogRoutes,
  publishCatalogRoute,
  rateCatalogRoute,
  submitCatalogRouteValidationVote,
  upsertCatalogRoute,
  withdrawCatalogRouteValidationVote,
} = require('./catalog');
const {
  getCatalogRouteValidationSummary,
  listCatalogRouteValidationNotes,
} = require('./catalog-validations');
const {
  createCatalogRouteComment,
  listCatalogRouteComments,
} = require('./catalog-comments');
const {
  createAreaIcon,
  createCatalogPhoto,
  deleteCatalogPhoto,
  getCatalogAreaPhotoManifest,
  getCatalogPhotoFile,
  getCatalogPhotoStorageStats,
  listCatalogPhotos,
} = require('./catalog-photos');
const {
  MIN_APP_VERSION,
  enforceMinAppVersion,
  getAppVersionRequirement,
} = require('./app-version');
const {
  createFeedback,
  getFeedbackStats,
  listFeedback,
  updateFeedbackStatus,
} = require('./feedback');
const {
  FRIEND_QR_PREFIX,
  addFriendByCode,
  blockUser,
  getFriendsOverview,
  getLinkedSessionDetail,
  inviteFriendsToSession,
  joinLinkedSession,
  leaveLinkedSession,
  listLinkedSessions,
  regenerateFriendCode,
  removeFriend,
  reportUser,
  unblockUser,
} = require('./friends');
const {
  listCatalogAreas,
  publishCatalogArea,
  listUserWatchedAreaIds,
  watchCatalogArea,
  unwatchCatalogArea,
} = require('./catalog-watchlist');
const {
  createCatalogRouteReport,
  listCatalogRouteReportHistory,
  listCatalogRouteReports,
  updateCatalogRouteReportStatus,
} = require('./catalog-reports');
const {
  assertModeratorRole,
  getModerationSummary,
  getModeratorForAppUser,
  requireModerator,
} = require('./moderation');
const {
  approvePendingCatalogSubmission,
  bulkReviewPendingCatalogSubmissions,
  listPendingCatalogSubmissions,
  previewPendingCatalogSubmissionComparison,
  assertSubmissionBelongsToUser,
  rejectPendingCatalogSubmission,
  requestChangesForPendingCatalogSubmission,
} = require('./pending-submissions');
const {
  SyncRequestError,
  applyPushBatch,
  buildPullResponse,
  deleteAccountCascade,
  getAccount,
  listAccounts,
  readStoreSnapshot,
  upsertAccount,
} = require('./store');
const {
  broadcastNotification,
  listNotificationBroadcasts,
  NotificationError,
  deleteAllNotifications,
  deleteNotification,
  getNotificationPreferences,
  getUnreadCount,
  listNotificationHistory,
  listNotifications,
  markAllAsRead,
  markAsClicked,
  markAsRead,
  setNotificationArchived,
  updateNotificationPreferences,
} = require('./notifications');
const {
  registerNotificationDevice,
  unregisterNotificationDevice,
} = require('./push-devices');
const {
  runModeratorDigestSweep,
  startModeratorDigestScheduler,
} = require('./moderator-digest');
const {
  runNotificationRetentionSweep,
  startNotificationRetentionScheduler,
} = require('./notification-retention');
const {
  getEmailConfig,
  getEmailQueueStats,
  runEmailQueueSweep,
  runWeeklyEmailDigestSweep,
  startEmailScheduler,
  unsubscribeByToken,
} = require('./email-dispatch');
const { getAppUserIdByEmail } = require('./notification-events');
const {
  getPublisherReputation,
  listPublisherReputations,
} = require('./publisher-reputation');
const {
  WatchlistError,
  addToWatchlist,
  getWatchlistFeed,
  listWatchlistItems,
  listWatchlistItemsByType,
  removeFromWatchlist,
} = require('./watchlist');

const ADMIN_DIR = path.join(__dirname, 'admin');
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC_CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

/**
 * Soubor administrace podle cesty v URL.
 *
 * Dřív byl seznam napsaný ručně, takže každý nový soubor znamenal úpravu
 * serveru - a po rozdělení administrace do modulů by jich byl tucet. Tady se
 * cesta řeší proti adresáři, ale jen uvnitř něj: `..` v URL skončí mimo
 * `ADMIN_DIR` a tím pádem odmítnutím, aby nešlo číst cokoli z disku.
 */
function resolveAdminAsset(pathname) {
  const relative = pathname.replace(/^\/admin\/?/, '');
  if (!relative) {
    return { filePath: path.join(ADMIN_DIR, 'index.html'), contentType: STATIC_CONTENT_TYPES['.html'] };
  }

  const filePath = path.resolve(ADMIN_DIR, relative);
  if (filePath !== ADMIN_DIR && !filePath.startsWith(ADMIN_DIR + path.sep)) {
    return null;
  }

  const contentType = STATIC_CONTENT_TYPES[path.extname(filePath).toLowerCase()];
  return contentType ? { filePath, contentType } : null;
}

const ADMIN_FILES = {
  '/': { filePath: path.join(PUBLIC_DIR, 'index.html'), contentType: 'text/html; charset=utf-8' },
  '/styles.css': { filePath: path.join(PUBLIC_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
  '/katalog': { filePath: path.join(PUBLIC_DIR, 'katalog.html'), contentType: 'text/html; charset=utf-8' },
  '/katalog/': { filePath: path.join(PUBLIC_DIR, 'katalog.html'), contentType: 'text/html; charset=utf-8' },
  '/katalog/katalog.js': { filePath: path.join(PUBLIC_DIR, 'katalog.js'), contentType: 'text/javascript; charset=utf-8' },
  '/katalog/katalog.css': { filePath: path.join(PUBLIC_DIR, 'katalog.css'), contentType: 'text/css; charset=utf-8' },
  '/katalog/styles.css': { filePath: path.join(PUBLIC_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
  '/terms': { filePath: path.join(PUBLIC_DIR, 'terms.html'), contentType: 'text/html; charset=utf-8' },
  '/terms/': { filePath: path.join(PUBLIC_DIR, 'terms.html'), contentType: 'text/html; charset=utf-8' },
  '/terms/styles.css': { filePath: path.join(PUBLIC_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
  // Ověření vlastnictví domény pro Google Search Console. Soubor musí být
  // na přesně téhle cestě a vracet se jako text/html, jinak ověření selže.
  '/google2086d9dba3ecc08c.html': {
    filePath: path.join(PUBLIC_DIR, 'google2086d9dba3ecc08c.html'),
    contentType: 'text/html; charset=utf-8',
  },
  '/privacy': { filePath: path.join(PUBLIC_DIR, 'privacy.html'), contentType: 'text/html; charset=utf-8' },
  '/privacy/': { filePath: path.join(PUBLIC_DIR, 'privacy.html'), contentType: 'text/html; charset=utf-8' },
  '/privacy/styles.css': { filePath: path.join(PUBLIC_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
  '/account': { filePath: path.join(PUBLIC_DIR, 'account.html'), contentType: 'text/html; charset=utf-8' },
  '/account/': { filePath: path.join(PUBLIC_DIR, 'account.html'), contentType: 'text/html; charset=utf-8' },
  '/account/styles.css': { filePath: path.join(PUBLIC_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
  '/delete-account': { filePath: path.join(PUBLIC_DIR, 'delete-account.html'), contentType: 'text/html; charset=utf-8' },
  '/delete-account/': { filePath: path.join(PUBLIC_DIR, 'delete-account.html'), contentType: 'text/html; charset=utf-8' },
  '/delete-account/styles.css': { filePath: path.join(PUBLIC_DIR, 'styles.css'), contentType: 'text/css; charset=utf-8' },
};
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_BUCKETS = {
  'POST:/auth/register': { limit: 8, windowMs: RATE_LIMIT_WINDOW_MS },
  'POST:/auth/login': { limit: 15, windowMs: RATE_LIMIT_WINDOW_MS },
  'POST:/auth/google': { limit: 15, windowMs: RATE_LIMIT_WINDOW_MS },
  'POST:/admin/api/auth/login': { limit: 20, windowMs: RATE_LIMIT_WINDOW_MS },
  'POST:/admin/api/auth/google': { limit: 20, windowMs: RATE_LIMIT_WINDOW_MS },
  // Kód přítele má 31^8 kombinací; limit je tu proto, aby se nedal zkoušet hrubou silou.
  'POST:/friends': { limit: 20, windowMs: RATE_LIMIT_WINDOW_MS },
};
const rateLimitState = new Map();

const server = http.createServer(async (request, response) => {
  try {
    applyCorsHeaders(response);

    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    enforceRateLimit(request, requestUrl);
    // Starý klient se zastaví tady, ještě než se řeší session nebo databáze.
    enforceMinAppVersion(request, requestUrl);

    if (request.method === 'GET' && ADMIN_FILES[requestUrl.pathname]) {
      await sendStaticFile(response, ADMIN_FILES[requestUrl.pathname]);
      return;
    }

    if (
      request.method === 'GET'
      && requestUrl.pathname.startsWith('/admin')
      && !requestUrl.pathname.startsWith('/admin/api/')
    ) {
      const asset = resolveAdminAsset(requestUrl.pathname);
      if (asset) {
        await sendStaticFile(response, asset);
        return;
      }
    }

    const adminSession = requestUrl.pathname.startsWith('/admin/api/')
      ? await resolveAdminSession(request)
      : null;
    const userSession = shouldResolveUserSession(request, request.method, requestUrl.pathname)
      ? await resolveUserSession(request)
      : null;

    if (request.method === 'POST' && requestUrl.pathname === '/auth/register') {
      const body = await readJsonBody(request);
      const session = await registerUser({
        email: body.email,
        username: body.username,
        password: body.password,
      });
      sendJson(response, 201, {
        session,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/auth/login') {
      const body = await readJsonBody(request);
      const session = await loginUser({
        email: body.email,
        password: body.password,
      });
      sendJson(response, 200, {
        session,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/auth/google') {
      const body = await readJsonBody(request);
      const session = await loginWithGoogle({
        idToken: body.idToken,
      });
      sendJson(response, 200, {
        session,
      });
      return;
    }

    // Klient se ptá před zobrazením tlačítka, aby nenabízel login, který server neumí.
    if (request.method === 'GET' && requestUrl.pathname === '/auth/providers') {
      sendJson(response, 200, {
        providers: {
          password: true,
          google: isGoogleAuthConfigured(),
        },
        // Client ID potřebuje i prohlížeč, aby mohl vykreslit Google tlačítko.
        // Není to tajemství - je vidět v každém requestu, který appka pošle.
        googleClientId: String(process.env.GOOGLE_WEB_CLIENT_ID || '').trim(),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/auth/me') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, {
        session: auth,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/auth/logout') {
      requireUserAuth(userSession);
      const token = extractBearerToken(request);
      await logoutUser(token);
      sendJson(response, 200, {
        loggedOut: true,
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname === '/auth/account') {
      const auth = requireUserAuth(userSession);
      const result = await deleteAccountCascade(auth.user.userId);
      sendJson(response, 200, {
        deleted: true,
        result,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/auth/change-password') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      await changeUserPassword({
        userId: auth.user.userId,
        currentPassword: body.currentPassword,
        nextPassword: body.nextPassword,
      });
      sendJson(response, 200, {
        changed: true,
      });
      return;
    }

    // Změna uživatelského jména. Volá ji aplikace i veřejná stránka /account.
    if (request.method === 'POST' && requestUrl.pathname === '/auth/change-username') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      const user = await changeUsername({
        userId: auth.user.userId,
        username: body.username,
      });
      if (!user) {
        throw new UserAuthError('Účet nebyl nalezen.', 404);
      }
      // Stejný tvar jako /auth/me, aby si klient uložil profil stejnou cestou.
      sendJson(response, 200, {
        session: { ...auth, user },
      });
      return;
    }

    // Přihlášení do adminu Google účtem.
    //
    // Nezakládá účty: Google jen prokáže vlastnictví e-mailu, o právech
    // rozhoduje dál `admin_users`. Viz `loginAdminWithGoogle`.
    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/auth/google') {
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        session: await loginAdminWithGoogle({ idToken: body.idToken }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/auth/login') {
      const body = await readJsonBody(request);
      const session = await loginAdmin({
        email: body.email,
        password: body.password,
      });
      sendJson(response, 200, {
        session,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/auth/me') {
      const auth = requireAdminAuth(adminSession);
      sendJson(response, 200, {
        session: auth,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/auth/logout') {
      requireAdminAuth(adminSession);
      const token = extractBearerToken(request);
      await logoutAdmin(token);
      sendJson(response, 200, {
        loggedOut: true,
      });
      return;
    }

    // Zpětná vazba jde i bez přihlášení. Kdo narazí na chybu, nemá kvůli
    // jejímu nahlášení nejdřív zakládat účet.
    if (request.method === 'POST' && requestUrl.pathname === '/feedback') {
      const body = await readJsonBody(request, { maxBytes: FEEDBACK_MAX_BODY_BYTES });
      sendJson(response, 201, {
        item: await createFeedback({
          kind: body.kind,
          message: body.message,
          contactEmail: body.contactEmail,
          userId: userSession?.user?.userId || null,
          username: userSession?.user?.username || '',
          appVersion: body.appVersion,
          platform: body.platform,
          osVersion: body.osVersion,
          deviceModel: body.deviceModel,
          appScreen: body.appScreen,
          requestIp: getRequestIp(request),
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/app-version') {
      sendJson(response, 200, getAppVersionRequirement());
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/health') {
      const store = await readStoreSnapshot();
      const accounts = await listAccounts();
      const catalogItems = await listCatalogRoutes();
      sendJson(response, 200, {
        status: 'ok',
        service: 'climb-local-sync-server',
        storage: 'postgres',
        minAppVersion: MIN_APP_VERSION,
        schemaVersion: store.schemaVersion,
        lastMutationId: store.lastMutationId,
        totals: buildEntityTotals(store),
        accountCount: accounts.length,
        publicCatalogCount: catalogItems.length,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/sync/pull') {
      const auth = requireUserAuth(userSession);
      const requestedUserId = requestUrl.searchParams.get('userId');
      if (requestedUserId && requestedUserId.trim() && requestedUserId.trim().toLowerCase() !== auth.user.userId) {
        throw new UserAuthError('Synchronizace je povolená jen pro přihlášený účet.', 403);
      }
      const cursor = parseCursor(requestUrl.searchParams.get('cursor') || requestUrl.searchParams.get('since'));
      const since = cursor === null ? parseSince(requestUrl.searchParams.get('since')) : null;
      const payload = await buildPullResponse({
        userId: auth.user.userId,
        cursor,
        since,
      });
      sendJson(response, 200, payload);
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/sync/push') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      const requestedUserId =
        typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim().toLowerCase() : null;
      if (requestedUserId && requestedUserId !== auth.user.userId) {
        throw new UserAuthError('Synchronizace je povolená jen pro přihlášený účet.', 403);
      }
      const result = await applyPushBatch({
        userId: auth.user.userId,
        mutations: body.mutations,
      });
      sendJson(response, 200, result);
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/catalog/routes') {
      const catalogFilters = {
        queryText: requestUrl.searchParams.get('q') || '',
        type: requestUrl.searchParams.get('type') || '',
        gradeSystem: requestUrl.searchParams.get('grade_system') || '',
        scope: requestUrl.searchParams.get('scope') || '',
        areaIds: requestUrl.searchParams.get('area_ids') || '',
        hasDescription: requestUrl.searchParams.get('has_description') || '',
        minGradeIndex: requestUrl.searchParams.get('min_grade_index') || '',
        maxGradeIndex: requestUrl.searchParams.get('max_grade_index') || '',
        limit: requestUrl.searchParams.get('limit') || '',
        offset: requestUrl.searchParams.get('offset') || '',
      };
      const catalogOptions = { userId: userSession?.user?.userId || null };
      const items = await getPublicRouteCatalog(catalogFilters, catalogOptions);

      // `total` se počítá jen při stránkování. Mobil si říká o celý katalog
      // a druhý dotaz navíc by byl zbytečný - délka pole mu stačí.
      const payload = { items };
      if (catalogFilters.limit) {
        payload.total = await countPublicRouteCatalog(catalogFilters, catalogOptions);
      }
      sendJson(response, 200, payload);
      return;
    }

    // Detail jedné veřejné cesty.
    //
    // Doteď chyběl: mobil si detail bere z celého seznamu, ale web potřebuje
    // odkazovatelnou adresu na konkrétní cestu. Musí stát až za větvemi pro
    // `/photos`, `/comments` a spol., aby jim nepřebral cestu.
    if (
      request.method === 'GET' &&
      requestUrl.pathname.startsWith('/catalog/routes/') &&
      !requestUrl.pathname.slice('/catalog/routes/'.length).includes('/')
    ) {
      const routeId = decodeURIComponent(requestUrl.pathname.slice('/catalog/routes/'.length));
      const item = await getCatalogRoute(routeId, {
        userId: userSession?.user?.userId || null,
      });
      if (!item) {
        throw new SyncRequestError(`Cesta "${routeId}" nebyla nalezena.`, 404);
      }
      sendJson(response, 200, { item });
      return;
    }

    // Konfigurace veřejného webu.
    //
    // Klíč k mapovým podkladům nemůže být v souboru, který se servíruje všem
    // stejně - mobil má svůj vlastní a webový je potřeba umět vyměnit bez
    // nového nasazení. Bez klíče web mapu nenabídne a zbytek funguje dál.
    if (request.method === 'GET' && requestUrl.pathname === '/katalog/config') {
      sendJson(response, 200, {
        mapyApiKey: String(process.env.MAPY_WEB_API_KEY || '').trim(),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/catalog/areas') {
      sendJson(response, 200, {
        items: await listCatalogAreas(),
      });
      return;
    }

    // Zveřejnění oblasti samotné, hned po založení v aplikaci.
    if (request.method === 'POST' && requestUrl.pathname === '/catalog/areas') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        publication: await publishCatalogArea({
          userId: auth.user.userId,
          area: body.area,
        }),
      });
      return;
    }

    // ---- Přátelé a propojené session (viz friends.js) ----

    if (request.method === 'GET' && requestUrl.pathname === '/friends') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, await getFriendsOverview(auth.user.userId));
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/friends') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request, { maxBytes: FRIENDS_MAX_BODY_BYTES });
      const result = await addFriendByCode({ userId: auth.user.userId, code: body.code });
      sendJson(response, result.created ? 201 : 200, result);
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/friends/code') {
      const auth = requireUserAuth(userSession);
      const code = await regenerateFriendCode(auth.user.userId);
      sendJson(response, 200, { code, qrPayload: `${FRIEND_QR_PREFIX}${code}` });
      return;
    }

    if (requestUrl.pathname.startsWith('/friends/')) {
      const auth = requireUserAuth(userSession);
      const segments = requestUrl.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const friendUserId = segments[1];
      const action = segments[2] || '';

      if (segments.length === 2 && request.method === 'DELETE') {
        sendJson(response, 200, await removeFriend({ userId: auth.user.userId, friendUserId }));
        return;
      }

      if (segments.length === 3 && action === 'block' && request.method === 'POST') {
        sendJson(response, 200, await blockUser({ userId: auth.user.userId, blockedUserId: friendUserId }));
        return;
      }

      if (segments.length === 3 && action === 'block' && request.method === 'DELETE') {
        sendJson(response, 200, await unblockUser({ userId: auth.user.userId, blockedUserId: friendUserId }));
        return;
      }

      if (segments.length === 3 && action === 'report' && request.method === 'POST') {
        const body = await readJsonBody(request, { maxBytes: FRIENDS_MAX_BODY_BYTES });
        sendJson(
          response,
          201,
          await reportUser({
            userId: auth.user.userId,
            reportedUserId: friendUserId,
            reason: body.reason,
            appVersion: String(request.headers['x-app-version'] || ''),
          })
        );
        return;
      }
    }

    if (request.method === 'GET' && requestUrl.pathname === '/linked-sessions') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, { items: await listLinkedSessions(auth.user.userId) });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/linked-sessions') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request, { maxBytes: FRIENDS_MAX_BODY_BYTES });
      sendJson(
        response,
        201,
        await inviteFriendsToSession({
          userId: auth.user.userId,
          sessionId: body.sessionId,
          friendUserIds: body.friendUserIds,
        })
      );
      return;
    }

    if (requestUrl.pathname.startsWith('/linked-sessions/')) {
      const auth = requireUserAuth(userSession);
      const segments = requestUrl.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const groupId = segments[1];

      if (segments.length === 2 && request.method === 'GET') {
        sendJson(response, 200, await getLinkedSessionDetail({ userId: auth.user.userId, groupId }));
        return;
      }

      if (segments.length === 2 && request.method === 'DELETE') {
        sendJson(response, 200, await leaveLinkedSession({ userId: auth.user.userId, groupId }));
        return;
      }

      if (segments.length === 3 && segments[2] === 'join' && request.method === 'POST') {
        const body = await readJsonBody(request, { maxBytes: FRIENDS_MAX_BODY_BYTES });
        sendJson(
          response,
          200,
          await joinLinkedSession({ userId: auth.user.userId, groupId, sessionId: body.sessionId })
        );
        return;
      }
    }

    if (request.method === 'GET' && requestUrl.pathname === '/catalog/watch-areas') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, {
        areaIds: await listUserWatchedAreaIds(auth.user.userId),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/catalog/watch-areas') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      sendJson(response, 201, {
        item: await watchCatalogArea({
          userId: auth.user.userId,
          areaId: body.areaId,
        }),
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/catalog/watch-areas/')) {
      const auth = requireUserAuth(userSession);
      const areaId = decodeURIComponent(requestUrl.pathname.replace('/catalog/watch-areas/', ''));
      sendJson(response, 200, {
        item: await unwatchCatalogArea({
          userId: auth.user.userId,
          areaId,
        }),
      });
      return;
    }

    if (
      request.method === 'POST' &&
      requestUrl.pathname.endsWith('/rating') &&
      requestUrl.pathname.startsWith('/catalog/routes/')
    ) {
      const auth = requireUserAuth(userSession);
      const routeId = decodeURIComponent(
        requestUrl.pathname
          .replace('/catalog/routes/', '')
          .replace('/rating', '')
      );
      const body = await readJsonBody(request);
      const item = await rateCatalogRoute({
        catalogRouteId: routeId,
        userId: auth.user.userId,
        rating: body.rating,
      });
      sendJson(response, 200, {
        item,
      });
      return;
    }

    // O6: lehká komunitní validace veřejné cesty.
    if (
      requestUrl.pathname.startsWith('/catalog/routes/') &&
      /\/validations(\/[^/]+)?$/.test(requestUrl.pathname) &&
      (request.method === 'GET' || request.method === 'POST' || request.method === 'DELETE')
    ) {
      const rest = requestUrl.pathname.replace('/catalog/routes/', '');
      const match = rest.match(/^(.*)\/validations(?:\/([^/]+))?$/);
      const routeId = decodeURIComponent(match ? match[1] : '');
      const pathSignal = match && match[2] ? decodeURIComponent(match[2]) : null;

      if (request.method === 'GET') {
        const viewerUserId = userSession?.user?.userId || null;
        sendJson(response, 200, {
          summary: await getCatalogRouteValidationSummary(routeId, { userId: viewerUserId }),
        });
        return;
      }

      const auth = requireUserAuth(userSession);

      if (request.method === 'DELETE') {
        sendJson(response, 200, {
          item: await withdrawCatalogRouteValidationVote({
            catalogRouteId: routeId,
            userId: auth.user.userId,
            signal: pathSignal,
          }),
        });
        return;
      }

      const body = await readJsonBody(request);
      sendJson(response, 200, {
        item: await submitCatalogRouteValidationVote({
          catalogRouteId: routeId,
          userId: auth.user.userId,
          signal: pathSignal || body.signal,
          verdict: body.verdict,
          note: body.note ?? null,
        }),
      });
      return;
    }

    if (
      request.method === 'GET' &&
      requestUrl.pathname.endsWith('/comments') &&
      requestUrl.pathname.startsWith('/catalog/routes/')
    ) {
      const routeId = decodeURIComponent(
        requestUrl.pathname
          .replace('/catalog/routes/', '')
          .replace('/comments', '')
      );
      sendJson(response, 200, {
        items: await listCatalogRouteComments(routeId),
      });
      return;
    }

    if (
      request.method === 'POST' &&
      requestUrl.pathname.endsWith('/comments') &&
      requestUrl.pathname.startsWith('/catalog/routes/')
    ) {
      const auth = requireUserAuth(userSession);
      const routeId = decodeURIComponent(
        requestUrl.pathname
          .replace('/catalog/routes/', '')
          .replace('/comments', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 201, {
        item: await createCatalogRouteComment({
          catalogRouteId: routeId,
          userId: auth.user.userId,
          comment: body.comment,
        }),
      });
      return;
    }

    // Manifest fotek oblasti pro offline balíček. Veřejné jako zbytek katalogu.
    if (
      request.method === 'GET' &&
      requestUrl.pathname.endsWith('/offline-manifest') &&
      requestUrl.pathname.startsWith('/catalog/areas/')
    ) {
      const areaId = decodeURIComponent(
        requestUrl.pathname.replace('/catalog/areas/', '').replace('/offline-manifest', '')
      );
      sendJson(response, 200, await getCatalogAreaPhotoManifest(areaId));
      return;
    }

    // Bajty fotky. Veřejné a bez autorizace, aby se <Image> obešel bez hlaviček;
    // obsah je immutable, takže se dá cacheovat nadlouho.
    if (
      request.method === 'GET' &&
      requestUrl.pathname.endsWith('/file') &&
      requestUrl.pathname.startsWith('/catalog/photos/')
    ) {
      const photoId = decodeURIComponent(
        requestUrl.pathname.replace('/catalog/photos/', '').replace('/file', '')
      );
      const variant = requestUrl.searchParams.get('variant') === 'thumb' ? 'thumb' : 'full';
      const file = await getCatalogPhotoFile(photoId, variant);
      sendBinary(request, response, file);
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/catalog/photos/')) {
      const photoId = decodeURIComponent(requestUrl.pathname.replace('/catalog/photos/', ''));
      sendJson(response, 200, {
        result: await deleteCatalogPhoto({
          photoId,
          userId: requireUserAuth(userSession).user.userId,
        }),
      });
      return;
    }

    // Fotka k návrhu čekajícímu na schválení.
    //
    // Vlastní endpoint, a ne další větev u oblastí a cest, protože tady je
    // navíc kontrola vlastnictví: k cizímu návrhu nemá co nahrávat nikdo.
    // Veřejné čtení tu taky není - návrh ve frontě není veřejný obsah.
    if (
      request.method === 'POST' &&
      requestUrl.pathname.startsWith('/catalog/submissions/') &&
      requestUrl.pathname.endsWith('/photos')
    ) {
      const auth = requireUserAuth(userSession);
      const submissionId = decodeURIComponent(
        requestUrl.pathname.replace('/catalog/submissions/', '').replace('/photos', '')
      );
      await assertSubmissionBelongsToUser(submissionId, auth.user.userId);
      const body = await readJsonBody(request, { maxBytes: PHOTO_UPLOAD_MAX_BODY_BYTES });
      sendJson(response, 201, {
        item: await createCatalogPhoto({
          targetKind: 'submission',
          targetId: submissionId,
          userId: auth.user.userId,
          imageBase64: body.imageBase64,
          thumbBase64: body.thumbBase64,
          width: body.width,
          height: body.height,
          caption: body.caption,
        }),
      });
      return;
    }

    // Ikona oblasti. Veřejná od nahrání; stahuje se stejnou adresou jako
    // ostatní fotky (/catalog/photos/<id>/file).
    if (request.method === 'POST' && requestUrl.pathname.startsWith('/catalog/area-icons/')) {
      const auth = requireUserAuth(userSession);
      const areaId = decodeURIComponent(requestUrl.pathname.replace('/catalog/area-icons/', ''));
      const body = await readJsonBody(request, { maxBytes: PHOTO_UPLOAD_MAX_BODY_BYTES });
      sendJson(response, 201, {
        item: await createAreaIcon({
          areaId,
          userId: auth.user.userId,
          imageBase64: body.imageBase64,
          thumbBase64: body.thumbBase64,
          width: body.width,
          height: body.height,
          baseUrl: resolvePublicBaseUrl(request),
        }),
      });
      return;
    }

    if (
      (request.method === 'GET' || request.method === 'POST') &&
      requestUrl.pathname.endsWith('/photos') &&
      (requestUrl.pathname.startsWith('/catalog/areas/') ||
        requestUrl.pathname.startsWith('/catalog/routes/'))
    ) {
      const isArea = requestUrl.pathname.startsWith('/catalog/areas/');
      const targetKind = isArea ? 'area' : 'route';
      const targetId = decodeURIComponent(
        requestUrl.pathname
          .replace(isArea ? '/catalog/areas/' : '/catalog/routes/', '')
          .replace('/photos', '')
      );

      if (request.method === 'GET') {
        sendJson(response, 200, {
          items: await listCatalogPhotos({ targetKind, targetId }),
        });
        return;
      }

      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request, { maxBytes: PHOTO_UPLOAD_MAX_BODY_BYTES });
      sendJson(response, 201, {
        item: await createCatalogPhoto({
          targetKind,
          targetId,
          userId: auth.user.userId,
          imageBase64: body.imageBase64,
          thumbBase64: body.thumbBase64,
          width: body.width,
          height: body.height,
          caption: body.caption,
        }),
      });
      return;
    }

    if (
      request.method === 'POST' &&
      requestUrl.pathname.endsWith('/report') &&
      requestUrl.pathname.startsWith('/catalog/routes/')
    ) {
      const auth = requireUserAuth(userSession);
      const routeId = decodeURIComponent(
        requestUrl.pathname
          .replace('/catalog/routes/', '')
          .replace('/report', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 201, {
        item: await createCatalogRouteReport({
          catalogRouteId: routeId,
          reporterUserId: auth.user.userId,
          reasonCode: body.reasonCode,
          comment: body.comment ?? null,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.endsWith('/history') && requestUrl.pathname.startsWith('/catalog/routes/')) {
      const routeId = decodeURIComponent(
        requestUrl.pathname
          .replace('/catalog/routes/', '')
          .replace('/history', '')
      );
      sendJson(response, 200, {
        items: await getCatalogRouteHistory(routeId, {
          limit: requestUrl.searchParams.get('limit') || 20,
        }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/catalog/publish') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      const publication = await publishCatalogRoute({
        ...body,
        userId: auth.user.userId,
        username: auth.user.username,
        email: auth.user.email,
      });
      sendJson(response, publication.mode === 'pending_review' ? 202 : 201, {
        publication,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/accounts/upsert') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      const account = await upsertAccount({
        userId: auth.user.userId,
        username: typeof body.username === 'string' && body.username.trim() ? body.username : auth.user.username,
        email: typeof body.email === 'string' && body.email.trim() ? body.email : auth.user.email,
      });
      sendJson(response, 200, {
        account,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.startsWith('/accounts/')) {
      const auth = requireUserAuth(userSession);
      const requestedAccountId = decodeURIComponent(requestUrl.pathname.replace('/accounts/', ''));
      const userId = requestedAccountId === 'me' ? auth.user.userId : requestedAccountId;
      if (userId.trim().toLowerCase() !== auth.user.userId) {
        throw new UserAuthError('Účet lze načíst jen pro přihlášeného uživatele.', 403);
      }
      const account = await getAccount(userId);
      if (!account) {
        sendJson(response, 404, {
          error: 'Not Found',
          message: `Account "${userId}" was not found.`,
        });
        return;
      }
      sendJson(response, 200, {
        account,
      });
      return;
    }

    // Notifications API
    // O13: odhlášení z e-mailů jedním klikem z odkazu v e-mailu. Bez
    // přihlášení, proto jen token, a odpovídá se HTML, ne JSON.
    if (request.method === 'GET' && requestUrl.pathname === '/unsubscribe') {
      const token = requestUrl.searchParams.get('token') || '';
      try {
        await unsubscribeByToken(token);
        sendHtml(
          response,
          200,
          'Odhlášeno',
          'E-mailové notifikace jsme vypnuli. Zapnout je můžete zpátky v aplikaci v nastavení notifikací.'
        );
      } catch (error) {
        sendHtml(
          response,
          error?.statusCode === 404 ? 404 : 400,
          'Odhlášení se nepovedlo',
          error instanceof Error ? error.message : 'Neznámá chyba.'
        );
      }
      return;
    }

    // Co server umí doručit. Mobil podle toho nenabízí kanál, který by tiše
    // nefungoval.
    if (request.method === 'GET' && requestUrl.pathname === '/notification-channels') {
      const emailConfig = getEmailConfig();
      sendJson(response, 200, {
        push: { configured: true },
        email: {
          configured: emailConfig.configured,
          provider: emailConfig.provider,
          reason: emailConfig.reason,
        },
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/notifications') {
      const auth = requireUserAuth(userSession);
      const unreadOnly = requestUrl.searchParams.get('unread_only') === '1';
      const limit = parseInt(requestUrl.searchParams.get('limit') || '50', 10);
      const offset = parseInt(requestUrl.searchParams.get('offset') || '0', 10);
      const audience = normalizeNotificationAudience(requestUrl.searchParams.get('audience'));
      sendJson(response, 200, {
        items: await listNotifications(auth.user.userId, { limit, offset, unreadOnly, audience }),
      });
      return;
    }

    // O14: notification center - historie včetně přečtených a archivovaných.
    // O8: reputace publishera. Pocita se z fronty navrhu a z komunitnich
    // signalu, nikam se neuklada.
    if (request.method === 'GET' && requestUrl.pathname === '/reputation/me') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, {
        reputation: await getPublisherReputation(auth.user.userId),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/notifications/history') {
      const auth = requireUserAuth(userSession);
      const history = await listNotificationHistory(auth.user.userId, {
        limit: requestUrl.searchParams.get('limit') || 50,
        offset: requestUrl.searchParams.get('offset') || 0,
        status: requestUrl.searchParams.get('status') || 'all',
        type: requestUrl.searchParams.get('type') || null,
        from: requestUrl.searchParams.get('from') || null,
        to: requestUrl.searchParams.get('to') || null,
        queryText: requestUrl.searchParams.get('q') || '',
        audience: normalizeNotificationAudience(requestUrl.searchParams.get('audience')),
      });
      sendJson(response, 200, history);
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/notifications/unread-count') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, {
        count: await getUnreadCount(auth.user.userId, {
          audience: normalizeNotificationAudience(requestUrl.searchParams.get('audience')),
        }),
      });
      return;
    }

    if (request.method === 'PATCH' && requestUrl.pathname === '/notifications/read-all') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, await markAllAsRead(auth.user.userId));
      return;
    }

    if (request.method === 'PATCH' && requestUrl.pathname.startsWith('/notifications/') && requestUrl.pathname.endsWith('/read')) {
      const auth = requireUserAuth(userSession);
      const notificationId = decodeURIComponent(
        requestUrl.pathname.replace('/notifications/', '').replace('/read', '')
      );
      sendJson(response, 200, {
        item: await markAsRead(auth.user.userId, notificationId),
      });
      return;
    }

    if (
      request.method === 'PATCH' &&
      requestUrl.pathname.startsWith('/notifications/') &&
      requestUrl.pathname.endsWith('/clicked')
    ) {
      const auth = requireUserAuth(userSession);
      const notificationId = decodeURIComponent(
        requestUrl.pathname.replace('/notifications/', '').replace('/clicked', '')
      );
      sendJson(response, 200, {
        item: await markAsClicked(auth.user.userId, notificationId),
      });
      return;
    }

    if (
      request.method === 'PATCH' &&
      requestUrl.pathname.startsWith('/notifications/') &&
      (requestUrl.pathname.endsWith('/archive') || requestUrl.pathname.endsWith('/unarchive'))
    ) {
      const auth = requireUserAuth(userSession);
      const archiving = requestUrl.pathname.endsWith('/archive');
      const notificationId = decodeURIComponent(
        requestUrl.pathname
          .replace('/notifications/', '')
          .replace(archiving ? '/archive' : '/unarchive', '')
      );
      sendJson(response, 200, {
        item: await setNotificationArchived(auth.user.userId, notificationId, archiving),
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname === '/notifications') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, await deleteAllNotifications(auth.user.userId));
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/notifications/')) {
      const auth = requireUserAuth(userSession);
      const notificationId = decodeURIComponent(requestUrl.pathname.replace('/notifications/', ''));
      sendJson(response, 200, await deleteNotification(auth.user.userId, notificationId));
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/notification-preferences') {
      const auth = requireUserAuth(userSession);
      sendJson(response, 200, {
        preferences: await getNotificationPreferences(auth.user.userId),
      });
      return;
    }

    if (request.method === 'PATCH' && requestUrl.pathname === '/notification-preferences') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        preferences: await updateNotificationPreferences(auth.user.userId, body),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/notification-devices') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      sendJson(response, 201, {
        item: await registerNotificationDevice({
          userId: auth.user.userId,
          expoPushToken: body.expoPushToken,
          platform: body.platform,
          deviceName: body.deviceName,
          appVersion: body.appVersion,
        }),
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname === '/notification-devices') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      sendJson(response, 200, await unregisterNotificationDevice({
        userId: auth.user.userId,
        expoPushToken: body.expoPushToken,
      }));
      return;
    }

    // Extended Watchlist API
    if (request.method === 'GET' && requestUrl.pathname === '/watchlist') {
      const auth = requireUserAuth(userSession);
      const entityType = requestUrl.searchParams.get('type');
      const items = entityType
        ? await listWatchlistItemsByType(auth.user.userId, entityType)
        : await listWatchlistItems(auth.user.userId);
      sendJson(response, 200, { items });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/watchlist/feed') {
      const auth = requireUserAuth(userSession);
      const limit = parseInt(requestUrl.searchParams.get('limit') || '50', 10);
      const since = requestUrl.searchParams.get('since') || null;
      sendJson(response, 200, {
        items: await getWatchlistFeed(auth.user.userId, { limit, since }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/watchlist') {
      const auth = requireUserAuth(userSession);
      const body = await readJsonBody(request);
      sendJson(response, 201, {
        item: await addToWatchlist({
          userId: auth.user.userId,
          entityType: body.entityType,
          entityId: body.entityId,
        }),
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/watchlist/')) {
      const auth = requireUserAuth(userSession);
      const parts = requestUrl.pathname.replace('/watchlist/', '').split('/');
      if (parts.length !== 2) {
        throw new WatchlistError('Neplatná cesta. Použijte /watchlist/:type/:id');
      }
      const [entityType, entityId] = parts.map(decodeURIComponent);
      sendJson(response, 200, await removeFromWatchlist({
        userId: auth.user.userId,
        entityType,
        entityId,
      }));
      return;
    }

    // O12: moderátorský inbox v adminu. Notifikace jsou vedené na aplikačním
    // účtu se stejným e-mailem jako admin účet - bez něj inbox zůstane prázdný.
    if (requestUrl.pathname.startsWith('/admin/api/notifications')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const moderatorUserId = await resolveModeratorAppUserId(auth);

      if (request.method === 'GET' && requestUrl.pathname === '/admin/api/notifications') {
        if (!moderatorUserId) {
          sendJson(response, 200, { items: [], linkedAppUser: false });
          return;
        }
        sendJson(response, 200, {
          linkedAppUser: true,
          items: await listNotifications(moderatorUserId, {
            limit: parseInt(requestUrl.searchParams.get('limit') || '50', 10),
            offset: parseInt(requestUrl.searchParams.get('offset') || '0', 10),
            unreadOnly: requestUrl.searchParams.get('unread_only') === '1',
            audience: normalizeNotificationAudience(
              requestUrl.searchParams.get('audience') || 'moderator'
            ),
          }),
        });
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/admin/api/notifications/unread-count') {
        sendJson(response, 200, {
          linkedAppUser: Boolean(moderatorUserId),
          count: moderatorUserId
            ? await getUnreadCount(moderatorUserId, {
                audience: normalizeNotificationAudience(
                  requestUrl.searchParams.get('audience') || 'moderator'
                ),
              })
            : 0,
        });
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/admin/api/notifications/preferences') {
        if (!moderatorUserId) {
          sendJson(response, 200, { linkedAppUser: false, preferences: null });
          return;
        }
        sendJson(response, 200, {
          linkedAppUser: true,
          preferences: await getNotificationPreferences(moderatorUserId),
        });
        return;
      }

      if (request.method === 'PATCH' && requestUrl.pathname === '/admin/api/notifications/preferences') {
        const moderatorId = requireModeratorAppUserId(moderatorUserId);
        const body = await readJsonBody(request);
        sendJson(response, 200, {
          linkedAppUser: true,
          preferences: await updateNotificationPreferences(moderatorId, body),
        });
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/admin/api/notifications/audit') {
        if (!moderatorUserId) {
          sendJson(response, 200, { linkedAppUser: false, items: [], total: 0 });
          return;
        }
        const history = await listNotificationHistory(moderatorUserId, {
          limit: requestUrl.searchParams.get('limit') || 50,
          offset: requestUrl.searchParams.get('offset') || 0,
          status: requestUrl.searchParams.get('status') || 'all',
          type: requestUrl.searchParams.get('type') || null,
          from: requestUrl.searchParams.get('from') || null,
          to: requestUrl.searchParams.get('to') || null,
          queryText: requestUrl.searchParams.get('q') || '',
          audience: normalizeNotificationAudience(
            requestUrl.searchParams.get('audience') || 'moderator'
          ),
        });
        sendJson(response, 200, { linkedAppUser: true, ...history });
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/admin/api/notifications/email-queue') {
        sendJson(response, 200, {
          stats: await getEmailQueueStats(),
        });
        return;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/admin/api/notifications/email-run') {
        assertAdminRole(auth, ['admin']);
        const [queue, digest] = [await runEmailQueueSweep(), await runWeeklyEmailDigestSweep()];
        sendJson(response, 200, { result: { queue, digest } });
        return;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/admin/api/notifications/retention-run') {
        assertAdminRole(auth, ['admin']);
        sendJson(response, 200, {
          result: await runNotificationRetentionSweep(),
        });
        return;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/admin/api/notifications/digest-run') {
        assertAdminRole(auth, ['admin']);
        sendJson(response, 200, {
          result: await runModeratorDigestSweep(),
        });
        return;
      }

      if (request.method === 'PATCH' && requestUrl.pathname === '/admin/api/notifications/read-all') {
        const moderatorId = requireModeratorAppUserId(moderatorUserId);
        sendJson(response, 200, await markAllAsRead(moderatorId));
        return;
      }

      if (
        request.method === 'PATCH' &&
        requestUrl.pathname.startsWith('/admin/api/notifications/') &&
        requestUrl.pathname.endsWith('/read')
      ) {
        const moderatorId = requireModeratorAppUserId(moderatorUserId);
        const notificationId = decodeURIComponent(
          requestUrl.pathname.replace('/admin/api/notifications/', '').replace('/read', '')
        );
        sendJson(response, 200, {
          item: await markAsRead(moderatorId, notificationId),
        });
        return;
      }
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/publisher-reputation') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      sendJson(response, 200, {
        items: await listPublisherReputations({
          recommendedOnly: requestUrl.searchParams.get('recommended') === '1',
          limit: requestUrl.searchParams.get('limit') || 50,
        }),
      });
      return;
    }

    // ----------------------------------------------------------------
    // Moderace z mobilu. Úzký výřez admin agend nad aplikačním tokenem;
    // správa účtů, hesel a provozní sweepy sem schválně nepatří.
    // ----------------------------------------------------------------

    if (request.method === 'GET' && requestUrl.pathname === '/moderation/me') {
      const auth = requireUserAuth(userSession);
      const moderator = await getModeratorForAppUser(auth.user.userId);
      // Není to chyba, když uživatel moderátor není - aplikace se ptá při
      // každém přihlášení, aby věděla, jestli má sekci vůbec nabídnout.
      sendJson(response, 200, {
        moderator: moderator ? { role: moderator.role, name: moderator.name } : null,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/moderation/summary') {
      const auth = requireUserAuth(userSession);
      await requireModerator(auth.user.userId);
      sendJson(response, 200, {
        summary: await getModerationSummary(),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/moderation/submissions') {
      const auth = requireUserAuth(userSession);
      await requireModerator(auth.user.userId);
      sendJson(response, 200, {
        items: await listPendingCatalogSubmissions({
          status: requestUrl.searchParams.get('status') || 'pending',
        }),
      });
      return;
    }

    if (
      request.method === 'GET'
      && requestUrl.pathname.startsWith('/moderation/submissions/')
      && requestUrl.pathname.endsWith('/preview-diff')
    ) {
      const auth = requireUserAuth(userSession);
      await requireModerator(auth.user.userId);
      const submissionId = decodeURIComponent(
        requestUrl.pathname.replace('/moderation/submissions/', '').replace('/preview-diff', '')
      );
      sendJson(response, 200, {
        preview: await previewPendingCatalogSubmissionComparison(submissionId, {
          targetCatalogId: requestUrl.searchParams.get('targetCatalogId') || null,
          fieldCodes: (requestUrl.searchParams.get('fieldCodes') || '')
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
        }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname.startsWith('/moderation/submissions/')) {
      const auth = requireUserAuth(userSession);
      const moderator = await requireModerator(auth.user.userId);
      const rest = requestUrl.pathname.replace('/moderation/submissions/', '');
      const separatorIndex = rest.lastIndexOf('/');
      const submissionId = decodeURIComponent(rest.slice(0, separatorIndex));
      const action = rest.slice(separatorIndex + 1);
      const body = await readJsonBody(request);
      // Rozhodnutí se zapisuje pod admin ID, ne pod ID aplikačního účtu -
      // review historie se vede na `admin_users` a musí sedět s webem.
      const options = {
        reviewerId: moderator.adminId,
        targetCatalogId: body.targetCatalogId,
        comment: body.comment,
        fieldCodes: body.fieldCodes,
        outcome: body.outcome,
      };

      if (action === 'approve') {
        sendJson(response, 200, {
          submission: await approvePendingCatalogSubmission(submissionId, options),
        });
        return;
      }
      if (action === 'changes-requested') {
        sendJson(response, 200, {
          submission: await requestChangesForPendingCatalogSubmission(submissionId, options),
        });
        return;
      }
      if (action === 'reject') {
        sendJson(response, 200, {
          submission: await rejectPendingCatalogSubmission(submissionId, {
            ...options,
            reason: body.reason,
          }),
        });
        return;
      }
    }

    if (request.method === 'GET' && requestUrl.pathname === '/moderation/reports') {
      const auth = requireUserAuth(userSession);
      await requireModerator(auth.user.userId);
      sendJson(response, 200, {
        items: await listCatalogRouteReports({
          status: requestUrl.searchParams.get('status') || 'open',
          queryText: requestUrl.searchParams.get('q') || '',
        }),
      });
      return;
    }

    if (
      request.method === 'POST'
      && requestUrl.pathname.startsWith('/moderation/reports/')
      && requestUrl.pathname.endsWith('/status')
    ) {
      const auth = requireUserAuth(userSession);
      const moderator = await requireModerator(auth.user.userId);
      const reportId = decodeURIComponent(
        requestUrl.pathname.replace('/moderation/reports/', '').replace('/status', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        item: await updateCatalogRouteReportStatus({
          reportId,
          status: body.status,
          resolutionNote: body.resolutionNote,
          actorAdminId: moderator.adminId,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/moderation/feedback') {
      const auth = requireUserAuth(userSession);
      await requireModerator(auth.user.userId);
      sendJson(response, 200, {
        items: await listFeedback({
          status: requestUrl.searchParams.get('status') || 'new',
          queryText: requestUrl.searchParams.get('q') || '',
        }),
      });
      return;
    }

    if (
      request.method === 'POST'
      && requestUrl.pathname.startsWith('/moderation/feedback/')
      && requestUrl.pathname.endsWith('/status')
    ) {
      const auth = requireUserAuth(userSession);
      const moderator = await requireModerator(auth.user.userId);
      const feedbackId = decodeURIComponent(
        requestUrl.pathname.replace('/moderation/feedback/', '').replace('/status', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        item: await updateFeedbackStatus({
          feedbackId,
          status: body.status,
          adminNote: body.adminNote,
          actorAdminId: moderator.adminId,
        }),
      });
      return;
    }

    // Schránka: zprávy od správce. Rozesílat smí jen role admin - zpráva
    // všem uživatelům je něco jiného než rozhodnutí ve frontě.
    if (request.method === 'GET' && requestUrl.pathname === '/moderation/broadcasts') {
      const auth = requireUserAuth(userSession);
      const moderator = await requireModerator(auth.user.userId);
      assertModeratorRole(moderator, ['admin']);
      sendJson(response, 200, {
        items: await listNotificationBroadcasts({
          limit: Number(requestUrl.searchParams.get('limit')) || 30,
        }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/moderation/broadcasts') {
      const auth = requireUserAuth(userSession);
      const moderator = await requireModerator(auth.user.userId);
      assertModeratorRole(moderator, ['admin']);
      const body = await readJsonBody(request);
      sendJson(response, 201, {
        broadcast: await broadcastNotification({
          type: body.type,
          title: body.title,
          body: body.body,
          userIds: Array.isArray(body.userIds) ? body.userIds : null,
          actorAdminId: moderator.adminId,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/moderation/publishers') {
      const auth = requireUserAuth(userSession);
      await requireModerator(auth.user.userId);
      sendJson(response, 200, {
        items: await listPublisherReputations({
          recommendedOnly: requestUrl.searchParams.get('recommended') === '1',
          limit: Number(requestUrl.searchParams.get('limit')) || undefined,
        }),
      });
      return;
    }

    if (
      request.method === 'POST'
      && requestUrl.pathname.startsWith('/moderation/publishers/')
      && requestUrl.pathname.endsWith('/verify')
    ) {
      const auth = requireUserAuth(userSession);
      const moderator = await requireModerator(auth.user.userId);
      // Ověřování publishera bylo dřív jen pro roli admin, takže moderátor
      // viděl doporučení, ale nemohl ho provést. Tady to smí i moderátor -
      // je to rozhodnutí o kvalitě příspěvků, tedy přesně jeho agenda.
      assertModeratorRole(moderator, ['admin', 'moderator']);
      const targetUserId = decodeURIComponent(
        requestUrl.pathname.replace('/moderation/publishers/', '').replace('/verify', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        account: await setUserVerificationStatus({
          userId: targetUserId,
          verificationStatus: body.verificationStatus === 'unverified' ? 'unverified' : 'verified',
          actorAdminId: moderator.adminId,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/summary') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const store = await readStoreSnapshot();
      const accounts = auth.user.role === 'admin' ? await listAccounts() : [];
      const catalogItems = await listCatalogRoutes();
      const adminUsers = auth.user.role === 'admin' ? await listAdminUsers() : [];
      const pendingSubmissions = await listPendingCatalogSubmissions({ status: 'pending' });
      const openCatalogRouteReports = await listCatalogRouteReports({ status: 'open' });
      sendJson(response, 200, {
        accountCount: accounts.length,
        adminUserCount: adminUsers.length,
        activeRouteCount: catalogItems.length,
        pendingSubmissionCount: pendingSubmissions.length,
        openCatalogRouteReportCount: openCatalogRouteReports.length,
        lastMutationId: store.lastMutationId,
        schemaVersion: store.schemaVersion,
        totals: buildEntityTotals(store),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/accounts') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      sendJson(response, 200, {
        items: await listAccounts(),
      });
      return;
    }

    if (request.method === 'PUT' && requestUrl.pathname.startsWith('/admin/api/accounts/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const userId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/accounts/', ''));
      const body = await readJsonBody(request);
      await upsertAccount({
        userId,
        username: body.username,
        email: body.email,
      });
      // `upsertAccount` píše jen synchronizovaný profil. Jméno, které vidí
      // ostatní (komentáře, katalog) a které dostává aplikace při přihlášení,
      // je v `app_users`, takže se bez tohohle úprava v adminu neprojevila.
      if (typeof body.username === 'string' && body.username.trim()) {
        const currentUser = await getAppUserById(userId);
        if (currentUser && currentUser.username !== body.username.trim()) {
          await changeUsername({ userId: currentUser.userId, username: body.username });
        }
      }
      if (typeof body.verificationStatus === 'string' && body.verificationStatus.trim()) {
        await setUserVerificationStatus({
          userId,
          verificationStatus: body.verificationStatus.trim(),
          actorAdminId: auth.user.id,
        });
      }
      const account = await getAccount(userId);
      sendJson(response, 200, {
        account,
      });
      return;
    }

    // Povýšení uživatele aplikace na admina nebo moderátora.
    //
    // Sedí u účtů, ne u admin uživatelů, protože se vychází z člověka, který
    // už aplikaci používá - admin ho najde v seznamu a povýší, místo aby
    // přepisoval e-mail do druhého formuláře a riskoval překlep. Překlep by
    // tu byl drahý: role se páruje shodou e-mailu, takže by vznikl admin
    // účet, ke kterému se nikdo nepřihlásí.
    if (request.method === 'POST' && requestUrl.pathname.endsWith('/grant-admin') && requestUrl.pathname.startsWith('/admin/api/accounts/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const userId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/accounts/', '')
          .replace('/grant-admin', '')
      );
      const appUser = await getAppUserById(userId);
      if (!appUser) {
        throw new SyncRequestError(`Účet "${userId}" nebyl nalezen.`, 404);
      }
      const body = await readJsonBody(request);
      sendJson(response, 200, await grantAdminRoleToEmail({
        email: appUser.email,
        name: appUser.username,
        role: body.role,
      }));
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname.endsWith('/reset-password') && requestUrl.pathname.startsWith('/admin/api/accounts/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const userId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/accounts/', '')
          .replace('/reset-password', '')
      );
      const body = await readJsonBody(request);
      const result = await adminResetUserPassword({
        userId,
        nextPassword: body.nextPassword,
      });
      sendJson(response, 200, result);
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/admin/api/accounts/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const userId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/accounts/', ''));
      const result = await deleteAccountCascade(userId);
      sendJson(response, 200, result);
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/catalog/routes') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      sendJson(response, 200, {
        items: await listCatalogRoutes(),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/feedback') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      sendJson(response, 200, {
        items: await listFeedback({
          status: requestUrl.searchParams.get('status') || 'new',
          queryText: requestUrl.searchParams.get('q') || '',
        }),
        stats: await getFeedbackStats(),
      });
      return;
    }

    if (
      request.method === 'POST' &&
      requestUrl.pathname.endsWith('/status') &&
      requestUrl.pathname.startsWith('/admin/api/feedback/')
    ) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const feedbackId = decodeURIComponent(
        requestUrl.pathname.replace('/admin/api/feedback/', '').replace('/status', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        item: await updateFeedbackStatus({
          feedbackId,
          status: body.status,
          adminNote: body.adminNote,
          actorAdminId: auth.user.id,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/catalog-photos/storage') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      sendJson(response, 200, await getCatalogPhotoStorageStats());
      return;
    }

    // Moderátor fotku skryje, nemaže ji — stejná logika jako u nahlášených cest.
    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/admin/api/catalog-photos/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const photoId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog-photos/', ''));
      sendJson(response, 200, {
        result: await deleteCatalogPhoto({
          photoId,
          admin: auth.user,
          reason: requestUrl.searchParams.get('reason') || '',
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/catalog-route-reports') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      sendJson(response, 200, {
        items: await listCatalogRouteReports({
          status: requestUrl.searchParams.get('status') || 'open',
          queryText: requestUrl.searchParams.get('q') || '',
        }),
      });
      return;
    }

    if (
      request.method === 'GET' &&
      requestUrl.pathname.endsWith('/history') &&
      requestUrl.pathname.startsWith('/admin/api/catalog-route-reports/')
    ) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const reportId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/catalog-route-reports/', '')
          .replace('/history', '')
      );
      sendJson(response, 200, {
        items: await listCatalogRouteReportHistory(reportId),
      });
      return;
    }

    if (
      request.method === 'POST' &&
      requestUrl.pathname.endsWith('/status') &&
      requestUrl.pathname.startsWith('/admin/api/catalog-route-reports/')
    ) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const reportId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/catalog-route-reports/', '')
          .replace('/status', '')
      );
      const body = await readJsonBody(request);
      sendJson(response, 200, {
        item: await updateCatalogRouteReportStatus({
          reportId,
          status: body.status,
          resolutionNote: body.resolutionNote ?? null,
          actorAdminId: auth.user.id,
        }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/catalog/routes') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const body = await readJsonBody(request);
      const item = await upsertCatalogRoute({
        ...body,
        version_actor_admin_id: auth.user.id,
        version_source_kind: 'admin_edit',
      });
      sendJson(response, 201, {
        item,
      });
      return;
    }

    if (
      request.method === 'GET' &&
      requestUrl.pathname.endsWith('/validations') &&
      requestUrl.pathname.startsWith('/admin/api/catalog/routes/')
    ) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const itemId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/catalog/routes/', '')
          .replace('/validations', '')
      );
      sendJson(response, 200, {
        summary: await getCatalogRouteValidationSummary(itemId),
        notes: await listCatalogRouteValidationNotes(itemId, {
          limit: requestUrl.searchParams.get('limit') || 20,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.endsWith('/history') && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const itemId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/catalog/routes/', '')
          .replace('/history', '')
      );
      sendJson(response, 200, {
        items: await getCatalogRouteHistory(itemId, {
          limit: requestUrl.searchParams.get('limit') || 50,
        }),
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const itemId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog/routes/', ''));
      const item = await getCatalogRoute(itemId);
      if (!item) {
        sendJson(response, 404, {
          error: 'Not Found',
          message: `Catalog route "${itemId}" was not found.`,
        });
        return;
      }
      sendJson(response, 200, {
        item,
      });
      return;
    }

    if (request.method === 'PUT' && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const itemId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog/routes/', ''));
      const body = await readJsonBody(request);
      const item = await upsertCatalogRoute(
        {
          ...body,
          version_actor_admin_id: auth.user.id,
          version_source_kind: 'admin_edit',
        },
        itemId
      );
      sendJson(response, 200, {
        item,
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/admin/api/catalog/routes/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'editor', 'moderator']);
      const itemId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/catalog/routes/', ''));
      const item = await deleteCatalogRoute(itemId, {
        actorAdminId: auth.user.id,
        sourceKind: 'admin_delete',
      });
      sendJson(response, 200, {
        item,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/pending-submissions') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      sendJson(response, 200, {
        items: await listPendingCatalogSubmissions({
          status: requestUrl.searchParams.get('status') || 'pending',
        }),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/pending-submissions/bulk-review') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const body = await readJsonBody(request);
      const items = await bulkReviewPendingCatalogSubmissions({
        submissionIds: body.submissionIds,
        reviewerId: auth.user.id,
        action: body.action,
        targetCatalogId: body.targetCatalogId,
        comment: body.comment,
        fieldCodes: body.fieldCodes,
        outcome: body.outcome,
      });
      sendJson(response, 200, {
        items,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname.endsWith('/preview-diff') && requestUrl.pathname.startsWith('/admin/api/pending-submissions/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const submissionId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/pending-submissions/', '')
          .replace('/preview-diff', '')
      );
      const preview = await previewPendingCatalogSubmissionComparison(submissionId, {
        targetCatalogId: requestUrl.searchParams.get('targetCatalogId') || null,
        fieldCodes: (requestUrl.searchParams.get('fieldCodes') || '')
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
      });
      sendJson(response, 200, {
        preview,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname.endsWith('/approve') && requestUrl.pathname.startsWith('/admin/api/pending-submissions/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const submissionId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/pending-submissions/', '')
          .replace('/approve', '')
      );
      const body = await readJsonBody(request);
      const submission = await approvePendingCatalogSubmission(submissionId, {
        reviewerId: auth.user.id,
        targetCatalogId: body.targetCatalogId,
        comment: body.comment,
        fieldCodes: body.fieldCodes,
        outcome: body.outcome,
      });
      sendJson(response, 200, {
        submission,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname.endsWith('/changes-requested') && requestUrl.pathname.startsWith('/admin/api/pending-submissions/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const submissionId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/pending-submissions/', '')
          .replace('/changes-requested', '')
      );
      const body = await readJsonBody(request);
      const submission = await requestChangesForPendingCatalogSubmission(submissionId, {
        reviewerId: auth.user.id,
        targetCatalogId: body.targetCatalogId,
        comment: body.comment,
        fieldCodes: body.fieldCodes,
        outcome: body.outcome,
      });
      sendJson(response, 200, {
        submission,
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname.endsWith('/reject') && requestUrl.pathname.startsWith('/admin/api/pending-submissions/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin', 'moderator']);
      const submissionId = decodeURIComponent(
        requestUrl.pathname
          .replace('/admin/api/pending-submissions/', '')
          .replace('/reject', '')
      );
      const body = await readJsonBody(request);
      const submission = await rejectPendingCatalogSubmission(submissionId, {
        reviewerId: auth.user.id,
        targetCatalogId: body.targetCatalogId,
        reason: body.reason,
        comment: body.comment,
        fieldCodes: body.fieldCodes,
        outcome: body.outcome,
      });
      sendJson(response, 200, {
        submission,
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/admin/api/admin-users') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      sendJson(response, 200, {
        items: await listAdminUsers(),
      });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/admin/api/admin-users') {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const body = await readJsonBody(request);
      const user = await createAdminUser({
        email: body.email,
        name: body.name,
        role: body.role,
        password: body.password,
        active: body.active,
      });
      sendJson(response, 201, {
        user,
      });
      return;
    }

    if (request.method === 'PUT' && requestUrl.pathname.startsWith('/admin/api/admin-users/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const userId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/admin-users/', ''));
      const body = await readJsonBody(request);
      const user = await updateAdminUser(
        userId,
        {
          email: body.email,
          name: body.name,
          role: body.role,
          password: body.password,
          active: body.active,
        },
        auth.user.id
      );
      sendJson(response, 200, {
        user,
      });
      return;
    }

    if (request.method === 'DELETE' && requestUrl.pathname.startsWith('/admin/api/admin-users/')) {
      const auth = requireAdminAuth(adminSession);
      assertAdminRole(auth, ['admin']);
      const userId = decodeURIComponent(requestUrl.pathname.replace('/admin/api/admin-users/', ''));
      const result = await deleteAdminUser(userId, auth.user.id);
      sendJson(response, 200, result);
      return;
    }

    sendJson(response, 404, {
      error: 'Not Found',
      message:
        'Use GET /admin, GET /health, POST /auth/register, POST /auth/login, POST /auth/google, GET /auth/providers, GET /auth/me, POST /auth/change-password, GET /sync/pull, POST /sync/push, GET /catalog/routes or POST /catalog/publish.',
    });
  } catch (error) {
    const statusCode = typeof error?.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode === 401) {
      response.setHeader('WWW-Authenticate', 'Bearer');
    }
    const payload = {
      error:
        statusCode >= 500
          ? 'Internal Server Error'
          : statusCode === 426
            ? 'Upgrade Required'
            : 'Bad Request',
      message: error instanceof Error ? error.message : 'Unknown error',
    };
    if (typeof error?.code === 'string') {
      payload.code = error.code;
    }
    if (typeof error?.minVersion === 'string') {
      payload.minVersion = error.minVersion;
    }
    if (typeof error?.updateUrl === 'string') {
      payload.updateUrl = error.updateUrl;
    }
    if (error?.existingItem) {
      payload.existingItem = error.existingItem;
    }
    if (error?.duplicateMatch) {
      payload.duplicateMatch = error.duplicateMatch;
    }
    sendJson(response, statusCode, payload);
  }
});

ensureDatabaseReady()
  .then(() => {
    server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
      console.log(
        `[sync-server] listening on http://${DEFAULT_HOST}:${DEFAULT_PORT} using postgres for entities: ${ENTITY_NAMES.join(', ')}`
      );
    });
    startModeratorDigestScheduler();
    startNotificationRetentionScheduler();
    startEmailScheduler();
  })
  .catch((error) => {
    console.error('[sync-server] failed to initialize postgres');
    console.error(error);
    process.exitCode = 1;
  });

function applyCorsHeaders(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function sendStaticFile(response, asset) {
  try {
    const contents = await fs.readFile(asset.filePath);
    response.writeHead(200, {
      'Content-Type': asset.contentType,
      'Cache-Control': 'no-cache',
    });
    response.end(contents);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      sendJson(response, 404, {
        error: 'Not Found',
        message: 'Admin asset was not found.',
      });
      return;
    }
    throw error;
  }
}

/**
 * Base64 je ~4/3 bajtů, plus popisek a JSON obálka. Limity na jednotlivé
 * varianty hlídá catalog-photos.js, tohle je jen strop na celé tělo.
 */
const PHOTO_UPLOAD_MAX_BODY_BYTES = 1024 * 1024;

/** Kód, pár ID nebo krátký důvod nahlášení. Nic většího sem nepatří. */
const FRIENDS_MAX_BODY_BYTES = 16 * 1024;

/** Text zpětné vazby je omezený na 4000 znaků, tohle je strop na celé tělo. */
const FEEDBACK_MAX_BODY_BYTES = 32 * 1024;

/**
 * Veřejná adresa serveru pro odkazy, které se ukládají do dat (ikony oblastí).
 * Přednost má SYNC_PUBLIC_URL; jinak se vezme adresa, na kterou klient volal.
 */
function resolvePublicBaseUrl(request) {
  const configured = String(process.env.SYNC_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }
  const forwardedProto = String(request.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = String(request.headers['x-forwarded-host'] || request.headers.host || '').split(',')[0].trim();
  const isLocal = /^(localhost|127\.|10\.|192\.168\.)/.test(host);
  return `${forwardedProto || (isLocal ? 'http' : 'https')}://${host}`;
}

/** Odpověď s binárním obsahem, včetně ETag / 304. */
function sendBinary(request, response, file) {
  const ifNoneMatch = request.headers['if-none-match'];
  if (typeof ifNoneMatch === 'string' && ifNoneMatch.split(',').some((tag) => tag.trim() === file.etag)) {
    response.writeHead(304, {
      ETag: file.etag,
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    response.end();
    return;
  }

  response.writeHead(200, {
    'Content-Type': file.contentType,
    'Content-Length': file.data.byteLength,
    ETag: file.etag,
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  response.end(file.data);
}

/** Minimální HTML odpověď pro stránky mimo API (odhlášení z e-mailů). */
function sendHtml(response, statusCode, title, message) {
  const body = `<!doctype html>
<html lang="cs">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtmlText(title)}</title>
  </head>
  <body style="font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 16px">
    <h1>${escapeHtmlText(title)}</h1>
    <p>${escapeHtmlText(message)}</p>
  </body>
</html>`;

  response.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

function escapeHtmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(payload, null, 2));
}

function parseCursor(value) {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }
  return Number(value);
}

function parseSince(value) {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new SyncRequestError('Query parameter "since" must be either a numeric cursor or an ISO date string.');
  }

  return parsed.toISOString();
}

async function readJsonBody(request, { maxBytes = null } = {}) {
  const chunks = [];
  let receivedBytes = 0;

  for await (const chunk of request) {
    receivedBytes += chunk.length;
    if (maxBytes !== null && receivedBytes > maxBytes) {
      // Dřív, než se celé tělo naparsuje do paměti.
      throw new SyncRequestError(
        `Tělo požadavku je větší než limit ${Math.round(maxBytes / 1024)} kB.`,
        413
      );
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    throw new SyncRequestError('Request body must be valid JSON.');
  }
}

async function resolveAdminSession(request) {
  const token = extractBearerToken(request);
  if (!token) {
    return null;
  }

  return getAdminSession(token);
}

async function resolveUserSession(request) {
  const token = extractBearerToken(request);
  if (!token) {
    return null;
  }

  return getUserSession(token);
}

function extractBearerToken(request) {
  const header = request.headers.authorization;
  if (typeof header !== 'string') {
    return null;
  }

  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function requireAdminAuth(adminSession) {
  if (!adminSession) {
    throw new AdminAuthError('Admin přihlášení je povinné.', 401);
  }
  return adminSession;
}

function requireUserAuth(userSession) {
  if (!userSession) {
    throw new UserAuthError('Přihlášení je povinné.', 401);
  }
  return userSession;
}

function assertAdminRole(adminSession, allowedRoles) {
  if (!allowedRoles.includes(adminSession.user.role)) {
    throw new AdminAuthError('Pro tuto akci chybí oprávnění.', 403);
  }
}

function buildEntityTotals(store) {
  return Object.fromEntries(
    ENTITY_NAMES.map((entityName) => [entityName, Object.keys(store.entities[entityName] || {}).length])
  );
}

/** Omezení inboxu na moderátorské nebo uživatelské typy notifikací (O12). */
function normalizeNotificationAudience(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return normalized === 'moderator' || normalized === 'user' ? normalized : 'all';
}

/**
 * Aplikační účet moderátora podle e-mailu admin účtu. Notifikace se vedou na
 * `app_users.user_id`, takže admin bez aplikačního účtu žádné nemá.
 */
async function resolveModeratorAppUserId(adminAuth) {
  const email = typeof adminAuth?.user?.email === 'string' ? adminAuth.user.email.trim() : '';
  if (!email) {
    return null;
  }

  return getAppUserIdByEmail(email);
}

function requireModeratorAppUserId(moderatorUserId) {
  if (!moderatorUserId) {
    throw new AdminAuthError(
      'K tomuto admin účtu neexistuje aplikační účet se stejným e-mailem, takže nemá inbox notifikací.',
      409
    );
  }
  return moderatorUserId;
}

function requiresUserAuth(method, pathname) {
  if (pathname === '/auth/me' || pathname === '/auth/logout' || pathname === '/auth/change-password' || pathname === '/auth/change-username' || pathname === '/auth/account') {
    return true;
  }

  if (pathname === '/sync/pull' || pathname === '/sync/push' || pathname === '/catalog/publish') {
    return true;
  }

  if (pathname === '/accounts/upsert') {
    return true;
  }

  // Moderace běží nad aplikačním tokenem, ne nad admin session.
  if (pathname.startsWith('/moderation/')) {
    return true;
  }

  if (method === 'GET' && pathname.startsWith('/accounts/')) {
    return true;
  }

  return false;
}

function shouldResolveUserSession(request, method, pathname) {
  if (requiresUserAuth(method, pathname)) {
    return true;
  }
  return Boolean(extractBearerToken(request));
}

function enforceRateLimit(request, requestUrl) {
  const bucket = RATE_LIMIT_BUCKETS[`${request.method}:${requestUrl.pathname}`];
  if (!bucket) {
    return;
  }

  const key = `${request.method}:${requestUrl.pathname}:${getRequestIp(request)}`;
  const now = Date.now();
  const current = rateLimitState.get(key);

  if (!current || now >= current.resetAt) {
    rateLimitState.set(key, {
      count: 1,
      resetAt: now + bucket.windowMs,
    });
    return;
  }

  if (current.count >= bucket.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    throw new SyncRequestError(
      `Příliš mnoho pokusů. Zkuste to prosím znovu za ${retryAfterSeconds} s.`,
      429
    );
  }

  current.count += 1;
}

function getRequestIp(request) {
  const forwardedFor = request.headers['x-forwarded-for'];
  if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
    return forwardedFor.split(',')[0].trim();
  }

  return request.socket?.remoteAddress || 'unknown';
}
