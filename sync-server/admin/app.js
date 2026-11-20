const TOKEN_STORAGE_KEY = 'climbapp-sync-admin-token';
const REVIEW_FIELD_LABELS = {
  route_name: 'Název cesty',
  route_grade: 'Obtížnost',
  route_type: 'Typ cesty',
  route_status: 'Stav cesty',
  location: 'Lokace',
  description: 'Popis',
  author_name: 'Autor cesty',
  uploaded_by: 'Nahrál do aplikace',
  coordinates: 'GPS souřadnice',
};
const REVIEW_FIELD_CODE_SET = new Set(Object.keys(REVIEW_FIELD_LABELS));

const state = {
  token: window.localStorage.getItem(TOKEN_STORAGE_KEY) || '',
  session: null,
  activeTab: 'catalog',
  summary: null,
  accounts: [],
  catalogItems: [],
  catalogHistoryItems: [],
  catalogValidationSummary: null,
  catalogValidationNotes: [],
  catalogRouteReports: [],
  moderatorNotifications: [],
  moderatorNotificationUnreadCount: 0,
  moderatorNotificationsLinked: true,
  moderatorNotificationAudience: 'moderator',
  moderatorNotificationUnreadOnly: false,
  moderatorNotificationPreferences: null,
  emailQueueStats: null,
  publisherReputations: [],
  reputationFilter: 'recommended',
  catalogRouteReportHistoryItems: [],
  adminUsers: [],
  pendingSubmissions: [],
  accountQuery: '',
  catalogQuery: '',
  catalogQualityFilter: 'all',
  catalogRouteReportQuery: '',
  catalogRouteReportStatusFilter: 'open',
  feedbackItems: [],
  feedbackStats: null,
  feedbackQuery: '',
  feedbackStatusFilter: 'new',
  selectedFeedbackId: null,
  adminUserQuery: '',
  pendingSubmissionQuery: '',
  pendingSubmissionStatusFilter: 'pending',
  selectedAccountId: null,
  selectedCatalogId: null,
  selectedCatalogHistoryVersionId: null,
  selectedCatalogHistoryBaseId: null,
  selectedCatalogRouteReportId: null,
  selectedCatalogRouteReport: null,
  catalogRouteReportHistoryRequestId: 0,
  selectedAdminUserId: null,
  selectedPendingSubmissionId: null,
  selectedPendingSubmission: null,
  selectedPendingRevisionId: null,
  selectedPendingRevisionBaseId: 'catalog',
  selectedPendingSubmissionIds: new Set(),
  pendingSubmissionPreviewTimer: null,
  pendingSubmissionPreviewRequestId: 0,
  pendingSubmissionReviewFieldsDirty: false,
};

const elements = {};

document.addEventListener('DOMContentLoaded', () => {
  cacheElements();
  bindEvents();
  createNewCatalogEntry();
  createNewAccount();
  createNewAdminUser();
  clearCatalogRouteReportSelection();
  clearFeedbackSelection();
  clearPendingSubmissionSelection();
  hydrateSession();
});

function cacheElements() {
  elements.authShell = document.getElementById('auth-shell');
  elements.appShell = document.getElementById('app-shell');
  elements.authFlashMessage = document.getElementById('auth-flash-message');
  elements.flashMessage = document.getElementById('flash-message');
  elements.loginForm = document.getElementById('login-form');
  elements.loginButton = document.getElementById('login-button');
  elements.loginEmail = document.getElementById('login-email');
  elements.loginPassword = document.getElementById('login-password');
  elements.connectionBadge = document.getElementById('connection-badge');
  elements.authUserBadge = document.getElementById('auth-user-badge');
  elements.refreshAllButton = document.getElementById('refresh-all-button');
  elements.logoutButton = document.getElementById('logout-button');
  elements.tabButtons = Array.from(document.querySelectorAll('.tab-button'));
  elements.tabPanels = {
    catalog: document.getElementById('catalog-panel'),
    'catalog-route-reports': document.getElementById('catalog-route-reports-panel'),
    notifications: document.getElementById('notifications-panel'),
    feedback: document.getElementById('feedback-panel'),
    'pending-submissions': document.getElementById('pending-submissions-panel'),
    accounts: document.getElementById('accounts-panel'),
    'admin-users': document.getElementById('admin-users-panel'),
  };
  elements.summaryAccounts = document.getElementById('summary-accounts');
  elements.summaryCatalog = document.getElementById('summary-catalog');
  elements.summaryMutations = document.getElementById('summary-mutations');
  elements.summaryRoutes = document.getElementById('summary-routes');
  elements.summaryPendingSubmissions = document.getElementById('summary-pending-submissions');
  elements.summaryCatalogRouteReports = document.getElementById('summary-catalog-route-reports');
  elements.summaryAdminUsers = document.getElementById('summary-admin-users');
  elements.summaryAdminUsersCard = document.getElementById('summary-admin-users-card');
  elements.catalogSearch = document.getElementById('catalog-search');
  elements.catalogQualityFilter = document.getElementById('catalog-quality-filter');
  elements.catalogTableBody = document.getElementById('catalog-table-body');
  elements.catalogNewButton = document.getElementById('catalog-new-button');
  elements.catalogEditorTitle = document.getElementById('catalog-editor-title');
  elements.catalogForm = document.getElementById('catalog-form');
  elements.catalogSaveButton = document.getElementById('catalog-save-button');
  elements.catalogDeleteButton = document.getElementById('catalog-delete-button');
  elements.reputationFilter = document.getElementById('reputation-filter');
  elements.reputationMeta = document.getElementById('reputation-meta');
  elements.reputationList = document.getElementById('reputation-list');
  elements.notificationsTabBadge = document.getElementById('notifications-tab-badge');
  elements.notificationsList = document.getElementById('notifications-list');
  elements.notificationsMeta = document.getElementById('notifications-meta');
  elements.notificationsAudienceFilter = document.getElementById('notifications-audience-filter');
  elements.notificationsUnreadFilter = document.getElementById('notifications-unread-filter');
  elements.notificationsReadAllButton = document.getElementById('notifications-read-all-button');
  elements.notificationsFrequency = document.getElementById('notifications-frequency');
  elements.notificationsDigestRunButton = document.getElementById('notifications-digest-run-button');
  elements.notificationsRetentionRunButton = document.getElementById('notifications-retention-run-button');
  elements.notificationsEmailRunButton = document.getElementById('notifications-email-run-button');
  elements.notificationsEmailMeta = document.getElementById('notifications-email-meta');
  elements.catalogValidationsMeta = document.getElementById('catalog-validations-meta');
  elements.catalogValidationsSummary = document.getElementById('catalog-validations-summary');
  elements.catalogValidationsNotes = document.getElementById('catalog-validations-notes');
  elements.catalogHistoryMeta = document.getElementById('catalog-history-meta');
  elements.catalogHistoryVersionId = document.getElementById('catalog-history-version-id');
  elements.catalogHistoryBaseId = document.getElementById('catalog-history-base-id');
  elements.catalogHistoryDiffList = document.getElementById('catalog-history-diff-list');
  elements.catalogRouteReportSearch = document.getElementById('catalog-route-report-search');
  elements.catalogRouteReportStatusFilter = document.getElementById('catalog-route-report-status-filter');
  elements.catalogRouteReportTableBody = document.getElementById('catalog-route-report-table-body');
  elements.catalogRouteReportEditorTitle = document.getElementById('catalog-route-report-editor-title');
  elements.catalogRouteReportForm = document.getElementById('catalog-route-report-form');
  elements.catalogRouteReportReviewingButton = document.getElementById('catalog-route-report-reviewing-button');
  elements.catalogRouteReportResolveButton = document.getElementById('catalog-route-report-resolve-button');
  elements.catalogRouteReportRejectButton = document.getElementById('catalog-route-report-reject-button');
  elements.catalogRouteReportHistory = document.getElementById('catalog-route-report-history');
  elements.feedbackSearch = document.getElementById('feedback-search');
  elements.feedbackStatusFilter = document.getElementById('feedback-status-filter');
  elements.feedbackTableBody = document.getElementById('feedback-table-body');
  elements.feedbackEditorTitle = document.getElementById('feedback-editor-title');
  elements.feedbackTriageButton = document.getElementById('feedback-triage-button');
  elements.feedbackResolveButton = document.getElementById('feedback-resolve-button');
  elements.feedbackRejectButton = document.getElementById('feedback-reject-button');
  elements.feedbackFields = {
    message: document.getElementById('feedback-message'),
    kind: document.getElementById('feedback-kind'),
    status: document.getElementById('feedback-status'),
    user: document.getElementById('feedback-user'),
    contact: document.getElementById('feedback-contact'),
    appVersion: document.getElementById('feedback-app-version'),
    platform: document.getElementById('feedback-platform'),
    osVersion: document.getElementById('feedback-os-version'),
    device: document.getElementById('feedback-device'),
    createdAt: document.getElementById('feedback-created-at'),
    resolvedAt: document.getElementById('feedback-resolved-at'),
    adminNote: document.getElementById('feedback-admin-note'),
  };
  elements.pendingSubmissionSearch = document.getElementById('pending-submission-search');
  elements.pendingSubmissionStatusFilter = document.getElementById('pending-submission-status-filter');
  elements.pendingSubmissionTableBody = document.getElementById('pending-submission-table-body');
  elements.pendingSubmissionEditorTitle = document.getElementById('pending-submission-editor-title');
  elements.pendingSubmissionApproveButton = document.getElementById('pending-submission-approve-button');
  elements.pendingSubmissionChangesRequestedButton = document.getElementById('pending-submission-changes-requested-button');
  elements.pendingSubmissionRejectButton = document.getElementById('pending-submission-reject-button');
  elements.pendingRevisionApplyFieldsButton = document.getElementById('pending-revision-apply-fields-button');
  elements.pendingSubmissionBulkAction = document.getElementById('pending-submission-bulk-action');
  elements.pendingSubmissionBulkApplyButton = document.getElementById('pending-submission-bulk-apply-button');
  elements.pendingSubmissionStatGrid = document.getElementById('pending-submission-stat-grid');
  elements.accountSearch = document.getElementById('account-search');
  elements.accountTableBody = document.getElementById('account-table-body');
  elements.accountNewButton = document.getElementById('account-new-button');
  elements.accountEditorTitle = document.getElementById('account-editor-title');
  elements.accountForm = document.getElementById('account-form');
  elements.accountSaveButton = document.getElementById('account-save-button');
  elements.accountResetPasswordButton = document.getElementById('account-reset-password-button');
  elements.accountDeleteButton = document.getElementById('account-delete-button');
  elements.accountReadonlyHint = document.getElementById('account-readonly-hint');
  elements.accountPasswordHint = document.getElementById('account-password-hint');
  elements.accountStatGrid = document.getElementById('account-stat-grid');
  elements.adminUserSearch = document.getElementById('admin-user-search');
  elements.adminUserTableBody = document.getElementById('admin-user-table-body');
  elements.adminUserNewButton = document.getElementById('admin-user-new-button');
  elements.adminUserEditorTitle = document.getElementById('admin-user-editor-title');
  elements.adminUserForm = document.getElementById('admin-user-form');
  elements.adminUserSaveButton = document.getElementById('admin-user-save-button');
  elements.adminUserDeleteButton = document.getElementById('admin-user-delete-button');
  elements.adminUserStatGrid = document.getElementById('admin-user-stat-grid');
  elements.catalogFields = {
    id: document.getElementById('catalog-id'),
    source: document.getElementById('catalog-source'),
    sourceUrl: document.getElementById('catalog-source-url'),
    areaId: document.getElementById('area-id'),
    areaName: document.getElementById('area-name'),
    areaType: document.getElementById('area-type'),
    areaLatitude: document.getElementById('area-latitude'),
    areaLongitude: document.getElementById('area-longitude'),
    cragId: document.getElementById('crag-id'),
    cragName: document.getElementById('crag-name'),
    cragLatitude: document.getElementById('crag-latitude'),
    cragLongitude: document.getElementById('crag-longitude'),
    sectorId: document.getElementById('sector-id'),
    sectorName: document.getElementById('sector-name'),
    sectorLatitude: document.getElementById('sector-latitude'),
    sectorLongitude: document.getElementById('sector-longitude'),
    routeId: document.getElementById('route-id'),
    routeName: document.getElementById('route-name'),
    routeGrade: document.getElementById('route-grade'),
    routeGradeSystem: document.getElementById('route-grade-system'),
    routeGradeIndex: document.getElementById('route-grade-index'),
    routeType: document.getElementById('route-type'),
    routeRating: document.getElementById('route-rating'),
    routeDescription: document.getElementById('route-description'),
    routeRockType: document.getElementById('route-rock-type'),
    routeIndoorColor: document.getElementById('route-indoor-color'),
    routeAuthorName: document.getElementById('route-author-name'),
    routeUploadedByName: document.getElementById('route-uploaded-by-name'),
    routeDate: document.getElementById('route-date'),
    routeStatus: document.getElementById('route-status'),
    routeLatitude: document.getElementById('route-latitude'),
    routeLongitude: document.getElementById('route-longitude'),
    routeAscentCount: document.getElementById('route-ascent-count'),
  };
  elements.catalogRouteReportFields = {
    id: document.getElementById('catalog-route-report-id'),
    status: document.getElementById('catalog-route-report-status'),
    reporter: document.getElementById('catalog-route-report-reporter'),
    reason: document.getElementById('catalog-route-report-reason'),
    createdAt: document.getElementById('catalog-route-report-created-at'),
    updatedAt: document.getElementById('catalog-route-report-updated-at'),
    routeName: document.getElementById('catalog-route-report-route-name'),
    routeGrade: document.getElementById('catalog-route-report-route-grade'),
    location: document.getElementById('catalog-route-report-location'),
    comment: document.getElementById('catalog-route-report-comment'),
    resolutionNote: document.getElementById('catalog-route-report-resolution-note'),
  };
  elements.pendingSubmissionFields = {
    id: document.getElementById('pending-submission-id'),
    status: document.getElementById('pending-submission-status'),
    user: document.getElementById('pending-submission-user'),
    verificationStatus: document.getElementById('pending-submission-verification-status'),
    createdAt: document.getElementById('pending-submission-created-at'),
    updatedAt: document.getElementById('pending-submission-updated-at'),
    revisionNumber: document.getElementById('pending-submission-revision-number'),
    reviewOutcome: document.getElementById('pending-submission-review-outcome'),
    routeName: document.getElementById('pending-submission-route-name'),
    routeGrade: document.getElementById('pending-submission-route-grade'),
    location: document.getElementById('pending-submission-location'),
    routeDescription: document.getElementById('pending-submission-route-description'),
    targetCatalogId: document.getElementById('pending-submission-target-catalog-id'),
    targetPreviewHint: document.getElementById('pending-submission-target-preview-hint'),
    reviewOutcomeInput: document.getElementById('pending-submission-review-outcome-input'),
    reviewComment: document.getElementById('pending-submission-review-comment'),
    reviewFieldOptions: document.getElementById('pending-submission-review-field-options'),
    diffList: document.getElementById('pending-submission-diff-list'),
    mergePreviewHint: document.getElementById('pending-submission-merge-preview-hint'),
    mergePreviewDiffList: document.getElementById('pending-submission-merge-preview-diff-list'),
    reviewHistory: document.getElementById('pending-submission-review-history'),
    revisionHistory: document.getElementById('pending-submission-revision-history'),
    revisionPreviewRevisionNumber: document.getElementById('pending-revision-preview-revision-number'),
    revisionPreviewBaseId: document.getElementById('pending-revision-preview-base-id'),
    revisionPreviewRouteName: document.getElementById('pending-revision-preview-route-name'),
    revisionPreviewRouteGrade: document.getElementById('pending-revision-preview-route-grade'),
    revisionPreviewLocation: document.getElementById('pending-revision-preview-location'),
    revisionPreviewRouteDescription: document.getElementById('pending-revision-preview-route-description'),
    revisionPreviewMeta: document.getElementById('pending-revision-preview-meta'),
    revisionPreviewDiffList: document.getElementById('pending-revision-preview-diff-list'),
  };
  elements.accountFields = {
    userId: document.getElementById('account-user-id'),
    username: document.getElementById('account-username'),
    email: document.getElementById('account-email'),
    verificationStatus: document.getElementById('account-verification-status'),
    pendingSubmissions: document.getElementById('account-pending-submissions'),
    password: document.getElementById('account-password'),
  };
  elements.adminUserFields = {
    id: document.getElementById('admin-user-id'),
    name: document.getElementById('admin-user-name'),
    email: document.getElementById('admin-user-email'),
    role: document.getElementById('admin-user-role'),
    active: document.getElementById('admin-user-active'),
    password: document.getElementById('admin-user-password'),
  };
}

function bindEvents() {
  elements.loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleLogin();
  });
  elements.refreshAllButton.addEventListener('click', () => refreshAll());
  elements.logoutButton.addEventListener('click', () => handleLogout());
  elements.catalogNewButton.addEventListener('click', () => createNewCatalogEntry());
  elements.accountNewButton.addEventListener('click', () => createNewAccount());
  elements.adminUserNewButton.addEventListener('click', () => createNewAdminUser());
  elements.catalogDeleteButton.addEventListener('click', () => handleCatalogDelete());
  elements.accountDeleteButton.addEventListener('click', () => handleAccountDelete());
  elements.accountResetPasswordButton.addEventListener('click', () => handleAccountPasswordReset());
  elements.adminUserDeleteButton.addEventListener('click', () => handleAdminUserDelete());
  elements.pendingSubmissionApproveButton.addEventListener('click', () => handlePendingSubmissionApprove());
  elements.pendingSubmissionChangesRequestedButton.addEventListener('click', () => handlePendingSubmissionChangesRequested());
  elements.pendingSubmissionRejectButton.addEventListener('click', () => handlePendingSubmissionReject());
  elements.pendingRevisionApplyFieldsButton.addEventListener('click', () => applySelectedRevisionDiffToReview());
  elements.pendingSubmissionBulkApplyButton.addEventListener('click', () => handlePendingSubmissionBulkApply());
  elements.pendingSubmissionFields.targetCatalogId.addEventListener('input', () => schedulePendingSubmissionPreviewRefresh());
  elements.pendingSubmissionFields.targetCatalogId.addEventListener('blur', () => refreshPendingSubmissionPreview({ immediate: true }));
  elements.pendingSubmissionFields.reviewFieldOptions.addEventListener('change', () => {
    state.pendingSubmissionReviewFieldsDirty = true;
    schedulePendingSubmissionPreviewRefresh();
  });
  elements.pendingSubmissionFields.revisionHistory.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pending-revision-id]');
    if (!button) {
      return;
    }
    selectPendingSubmissionRevision(button.dataset.pendingRevisionId);
  });
  elements.pendingSubmissionFields.revisionPreviewBaseId.addEventListener('change', (event) => {
    state.selectedPendingRevisionBaseId = event.target.value || 'catalog';
    const revision = state.selectedPendingSubmission?.revisions?.find((item) => item.id === state.selectedPendingRevisionId) || null;
    renderPendingSubmissionRevisionPreview(revision);
  });
  elements.reputationFilter.addEventListener('change', async () => {
    state.reputationFilter = elements.reputationFilter.value || 'recommended';
    await loadPublisherReputations();
  });
  elements.reputationList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-verify-user-id]');
    if (button) {
      void verifyPublisher(button.dataset.verifyUserId);
    }
  });
  elements.notificationsAudienceFilter.addEventListener('change', () => {
    state.moderatorNotificationAudience = elements.notificationsAudienceFilter.value || 'moderator';
    void loadModeratorNotifications();
  });
  elements.notificationsUnreadFilter.addEventListener('change', () => {
    state.moderatorNotificationUnreadOnly = elements.notificationsUnreadFilter.value === 'unread';
    void loadModeratorNotifications();
  });
  elements.notificationsReadAllButton.addEventListener('click', () => void markAllModeratorNotificationsRead());
  elements.notificationsFrequency.addEventListener('change', () => void saveModeratorNotificationFrequency());
  elements.notificationsDigestRunButton.addEventListener('click', () => void runModeratorDigestNow());
  elements.notificationsRetentionRunButton.addEventListener('click', () => void runNotificationRetentionNow());
  elements.notificationsEmailRunButton.addEventListener('click', () => void runEmailQueueNow());
  elements.notificationsList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-notification-id]');
    if (button) {
      void markModeratorNotificationRead(button.dataset.notificationId);
    }
  });
  elements.catalogHistoryVersionId.addEventListener('change', () => handleCatalogHistoryVersionChange());
  elements.catalogHistoryBaseId.addEventListener('change', () => handleCatalogHistoryBaseChange());
  elements.catalogSearch.addEventListener('input', (event) => {
    state.catalogQuery = event.target.value;
    renderCatalogTable();
  });
  elements.catalogQualityFilter.addEventListener('change', (event) => {
    state.catalogQualityFilter = event.target.value || 'all';
    renderCatalogTable();
  });
  elements.catalogRouteReportSearch.addEventListener('input', (event) => {
    state.catalogRouteReportQuery = event.target.value;
    renderCatalogRouteReportTable();
  });
  elements.catalogRouteReportStatusFilter.addEventListener('change', async (event) => {
    state.catalogRouteReportStatusFilter = event.target.value || 'open';
    clearCatalogRouteReportSelection();
    await refreshAll();
  });
  elements.catalogRouteReportReviewingButton.addEventListener('click', () => handleCatalogRouteReportStatusChange('reviewing'));
  elements.catalogRouteReportResolveButton.addEventListener('click', () => handleCatalogRouteReportStatusChange('resolved'));
  elements.catalogRouteReportRejectButton.addEventListener('click', () => handleCatalogRouteReportStatusChange('rejected'));

  elements.feedbackSearch.addEventListener('input', (event) => {
    state.feedbackQuery = event.target.value;
    renderFeedbackTable();
  });
  elements.feedbackStatusFilter.addEventListener('change', async (event) => {
    state.feedbackStatusFilter = event.target.value || 'new';
    await refreshAll();
  });
  elements.feedbackTriageButton.addEventListener('click', () => handleFeedbackStatusChange('triaged'));
  elements.feedbackResolveButton.addEventListener('click', () => handleFeedbackStatusChange('resolved'));
  elements.feedbackRejectButton.addEventListener('click', () => handleFeedbackStatusChange('rejected'));
  elements.feedbackTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-feedback-id]');
    if (!button) {
      return;
    }
    const item = state.feedbackItems.find((entry) => entry.id === button.dataset.feedbackId);
    if (item) {
      loadFeedback(item);
    }
  });
  elements.accountSearch.addEventListener('input', (event) => {
    state.accountQuery = event.target.value;
    renderAccountTable();
  });
  elements.adminUserSearch.addEventListener('input', (event) => {
    state.adminUserQuery = event.target.value;
    renderAdminUserTable();
  });
  elements.pendingSubmissionSearch.addEventListener('input', (event) => {
    state.pendingSubmissionQuery = event.target.value;
    renderPendingSubmissionTable();
  });
  elements.pendingSubmissionStatusFilter.addEventListener('change', async (event) => {
    state.pendingSubmissionStatusFilter = event.target.value || 'pending';
    clearPendingSubmissionSelection();
    await refreshAll();
  });
  elements.catalogForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleCatalogSave();
  });
  elements.accountForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleAccountSave();
  });
  elements.adminUserForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleAdminUserSave();
  });
  elements.tabButtons.forEach((button) => {
    button.addEventListener('click', () => switchTab(button.dataset.tab));
  });
  elements.catalogTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-catalog-id]');
    if (!button) {
      return;
    }
    const item = state.catalogItems.find((entry) => entry.id === button.dataset.catalogId);
    if (item) {
      loadCatalogEntry(item);
    }
  });
  elements.catalogRouteReportTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-catalog-route-report-id]');
    if (!button) {
      return;
    }
    const item = state.catalogRouteReports.find((entry) => entry.id === button.dataset.catalogRouteReportId);
    if (item) {
      loadCatalogRouteReport(item);
    }
  });
  elements.accountTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-account-id]');
    if (!button) {
      return;
    }
    const item = state.accounts.find((entry) => entry.userId === button.dataset.accountId);
    if (item) {
      loadAccount(item);
    }
  });
  elements.adminUserTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-admin-user-id]');
    if (!button) {
      return;
    }
    const item = state.adminUsers.find((entry) => entry.id === button.dataset.adminUserId);
    if (item) {
      loadAdminUser(item);
    }
  });
  elements.pendingSubmissionTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pending-submission-id]');
    if (!button) {
      return;
    }
    const item = state.pendingSubmissions.find((entry) => entry.id === button.dataset.pendingSubmissionId);
    if (item) {
      loadPendingSubmission(item);
    }
  });
  elements.pendingSubmissionTableBody.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-pending-submission-select]');
    if (!checkbox) {
      return;
    }
    togglePendingSubmissionSelection(checkbox.dataset.pendingSubmissionSelect, checkbox.checked);
  });
}

async function hydrateSession() {
  if (!state.token) {
    showLoggedOutState();
    return;
  }

  setConnectionStatus('loading', 'Ověřuju session…');

  try {
    const response = await fetchJson('/admin/api/auth/me');
    state.session = response.session;
    showLoggedInState();
    await refreshAll();
  } catch (error) {
    clearAuth();
    showLoggedOutState();
    showFlash('error', 'Přihlášení vypršelo. Přihlas se znovu.', 'auth');
  }
}

async function handleLogin() {
  setButtonBusy(elements.loginButton, true, 'Přihlašuji…');
  hideFlash('auth');

  try {
    const response = await fetchJson(
      '/admin/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: requiredText(elements.loginEmail, 'E-mail'),
          password: requiredText(elements.loginPassword, 'Heslo'),
        }),
      },
      { skipAuth: true }
    );

    state.token = response.session?.token || '';
    state.session = response.session || null;
    window.localStorage.setItem(TOKEN_STORAGE_KEY, state.token);
    elements.loginPassword.value = '';
    showLoggedInState();
    await refreshAll();
    showFlash('success', 'Přihlášení proběhlo.', 'app');
  } catch (error) {
    showFlash('error', String(error), 'auth');
  } finally {
    setButtonBusy(elements.loginButton, false, 'Přihlásit se');
  }
}

async function handleLogout() {
  try {
    if (state.token) {
      await fetchJson('/admin/api/auth/logout', { method: 'POST' });
    }
  } catch (error) {
    console.warn(error);
  } finally {
    clearAuth();
    showLoggedOutState();
    showFlash('success', 'Byl jsi odhlášen.', 'auth');
  }
}

async function refreshAll() {
  setConnectionStatus('loading', 'Načítám data…');
  hideFlash('app');

  try {
    const role = state.session?.user?.role || '';
    const isAdmin = role === 'admin';
    const canReviewSubmissions = role === 'admin' || role === 'moderator';
    const canReviewReports = role === 'admin' || role === 'moderator';
    const requestMap = {
      summary: fetchJson('/admin/api/summary'),
      catalog: fetchJson('/admin/api/catalog/routes'),
    };

    if (canReviewSubmissions) {
      requestMap.pendingSubmissions = fetchJson(
        `/admin/api/pending-submissions?status=${encodeURIComponent(state.pendingSubmissionStatusFilter)}`
      );
    }
    if (canReviewReports) {
      requestMap.feedback = fetchJson(
        `/admin/api/feedback?${new URLSearchParams({
          status: state.feedbackStatusFilter,
          q: state.feedbackQuery || '',
        })}`
      );
      requestMap.moderatorNotifications = fetchJson(
        `/admin/api/notifications?${new URLSearchParams({
          audience: state.moderatorNotificationAudience,
          unread_only: state.moderatorNotificationUnreadOnly ? '1' : '0',
          limit: '50',
        })}`
      );
      requestMap.moderatorNotificationPreferences = fetchJson('/admin/api/notifications/preferences');
      requestMap.emailQueue = fetchJson('/admin/api/notifications/email-queue');
      requestMap.publisherReputations = fetchJson(
        `/admin/api/publisher-reputation?${new URLSearchParams({
          recommended: state.reputationFilter === 'recommended' ? '1' : '0',
          limit: '50',
        })}`
      );
      requestMap.catalogRouteReports = fetchJson(
        `/admin/api/catalog-route-reports?${new URLSearchParams({
          status: state.catalogRouteReportStatusFilter,
          q: state.catalogRouteReportQuery || '',
        })}`
      );
    }
    if (isAdmin) {
      requestMap.accounts = fetchJson('/admin/api/accounts');
      requestMap.adminUsers = fetchJson('/admin/api/admin-users');
    }

    const responses = await resolveRequestMap(requestMap);
    state.summary = responses.summary || null;
    state.catalogItems = Array.isArray(responses.catalog?.items) ? responses.catalog.items : [];
    state.catalogRouteReports =
      canReviewReports && Array.isArray(responses.catalogRouteReports?.items) ? responses.catalogRouteReports.items : [];
    state.moderatorNotifications =
      canReviewReports && Array.isArray(responses.moderatorNotifications?.items)
        ? responses.moderatorNotifications.items
        : [];
    state.moderatorNotificationsLinked = canReviewReports
      ? responses.moderatorNotifications?.linkedAppUser !== false
      : true;
    state.moderatorNotificationPreferences = canReviewReports
      ? responses.moderatorNotificationPreferences?.preferences || null
      : null;
    state.emailQueueStats = canReviewReports ? responses.emailQueue?.stats || null : null;
    state.publisherReputations =
      canReviewSubmissions && Array.isArray(responses.publisherReputations?.items)
        ? responses.publisherReputations.items
        : [];
    state.feedbackItems =
      canReviewReports && Array.isArray(responses.feedback?.items) ? responses.feedback.items : [];
    state.feedbackStats = canReviewReports ? responses.feedback?.stats || null : null;
    state.pendingSubmissions =
      canReviewSubmissions && Array.isArray(responses.pendingSubmissions?.items) ? responses.pendingSubmissions.items : [];
    state.accounts = isAdmin && Array.isArray(responses.accounts?.items) ? responses.accounts.items : [];
    state.adminUsers = isAdmin && Array.isArray(responses.adminUsers?.items) ? responses.adminUsers.items : [];
    state.selectedPendingSubmissionIds = new Set(
      Array.from(state.selectedPendingSubmissionIds).filter((id) =>
        state.pendingSubmissions.some((item) => item.id === id)
      )
    );

    renderSummary();
    applyRoleVisibility();
    renderCatalogTable();
    renderCatalogRouteReportTable();
    renderModeratorNotifications();
    renderPublisherReputations();
    if (canReviewReports) {
      startModeratorNotificationPolling();
    } else {
      stopModeratorNotificationPolling();
    }
    renderFeedbackTable();
    renderPendingSubmissionTable();
    renderAccountTable();
    renderAdminUserTable();
    restoreSelectionAfterRefresh();
    setConnectionStatus('success', 'Server dostupný');
  } catch (error) {
    setConnectionStatus('error', 'Server nedostupný');
    showFlash('error', String(error), 'app');
  }
}

/** O8: seznam publisherů s doporučením k ověření. */
async function loadPublisherReputations() {
  if (!canCurrentUserReviewSubmissions()) {
    return;
  }

  try {
    const payload = await fetchJson(
      `/admin/api/publisher-reputation?${new URLSearchParams({
        recommended: state.reputationFilter === 'recommended' ? '1' : '0',
        limit: '50',
      })}`
    );
    state.publisherReputations = Array.isArray(payload?.items) ? payload.items : [];
    renderPublisherReputations();
  } catch (error) {
    showFlash('error', `Reputaci publisherů se nepodařilo načíst. ${error.message}`);
  }
}

function renderPublisherReputations() {
  if (!elements.reputationList) {
    return;
  }

  const items = state.publisherReputations || [];
  elements.reputationFilter.value = state.reputationFilter;
  elements.reputationMeta.textContent =
    state.reputationFilter === 'recommended'
      ? `Doporučených k ověření: ${items.length}`
      : `Publisherů v seznamu: ${items.length}`;

  elements.reputationList.innerHTML =
    items.length === 0
      ? '<div class="empty-state">Nikdo zatím nesplňuje podmínky pro doporučení.</div>'
      : items
          .map((item) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <div>
          <strong>${escapeHtml(item.username || item.userId || '')}</strong>
          <p class="stack-line">${escapeHtml(item.level?.label || '')} · ${escapeHtml(item.email || '')}</p>
        </div>
        ${
          item.verificationStatus === 'verified'
            ? '<span class="row-subtitle">Ověřený</span>'
            : `<button class="button button-ghost" type="button" data-verify-user-id="${escapeHtml(item.userId || '')}">Ověřit publishera</button>`
        }
      </div>
      <p class="stack-line"><span>Návrhy:</span> ${escapeHtml(buildReputationStatsLabel(item))}</p>
      <p class="stack-line"><span>Komunita:</span> ${escapeHtml(buildReputationCommunityLabel(item))}</p>
      <p class="stack-line"><span>Doporučení:</span> ${escapeHtml(
        (item.recommendation?.reasons || []).join(' ') || '—'
      )}</p>
    </article>
  `)
          .join('');
}

function buildReputationStatsLabel(item) {
  const stats = item.stats || {};
  const parts = [
    `${Number(stats.approvedCount || 0)} schválených`,
    `${Number(stats.changesRequestedCount || 0)} k úpravě`,
    `${Number(stats.rejectedCount || 0)} zamítnutých`,
    `${Number(stats.pendingCount || 0)} ve frontě`,
  ];
  if (stats.approvalRate !== null && stats.approvalRate !== undefined) {
    parts.push(`úspěšnost ${Math.round(Number(stats.approvalRate) * 100)} %`);
  }
  return parts.join(' · ');
}

function buildReputationCommunityLabel(item) {
  const stats = item.stats || {};
  return [
    `${Number(stats.communityConfirmCount || 0)}× potvrzeno`,
    `${Number(stats.communityDisputeCount || 0)}× rozpor`,
    `${Number(stats.openReportCount || 0)} otevřených nahlášení`,
    `${Number(stats.describedRouteCount || 0)}/${Number(stats.ownedRouteCount || 0)} cest s popisem`,
  ].join(' · ');
}

/**
 * Ověření jde přes existující account endpoint (vyžaduje roli admin),
 * reputace je jen podklad pro rozhodnutí.
 */
async function verifyPublisher(userId) {
  if (!userId) {
    return;
  }

  const item = (state.publisherReputations || []).find((entry) => entry.userId === userId);
  if (!item) {
    return;
  }
  if (state.session?.user?.role !== 'admin') {
    showFlash('error', 'Ověřit publishera může jen admin. Moderátor vidí jen doporučení.');
    return;
  }

  try {
    await fetchJson(`/admin/api/accounts/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: item.username || userId,
        email: item.email || userId,
        verificationStatus: 'verified',
      }),
    });
    showFlash('success', `Publisher ${item.username || userId} je ověřený.`);
    await loadPublisherReputations();
  } catch (error) {
    showFlash('error', `Ověření se nepodařilo. ${error.message}`);
  }
}

const MODERATOR_NOTIFICATION_TYPE_LABELS = {
  new_submission_pending: 'Nový návrh ve frontě',
  submission_flagged: 'Podezřelý návrh',
  new_report: 'Nové nahlášení',
  high_priority_report: 'Report s vysokou prioritou',
  moderator_digest: 'Souhrn fronty',
  submission_approved: 'Návrh schválen',
  submission_rejected: 'Návrh zamítnut',
  submission_changes_requested: 'Vyžádané změny',
  new_route_in_watched_area: 'Nová cesta ve sledované oblasti',
  route_updated: 'Sledovaná cesta upravena',
  report_resolved: 'Nahlášení vyřešeno',
  mention: 'Zmínka v komentáři',
};

/** O12: inbox moderátora. Volá se při refreshi i při polling tiku. */
async function loadModeratorNotifications() {
  if (!canCurrentUserReviewSubmissions()) {
    return;
  }

  try {
    const payload = await fetchJson(
      `/admin/api/notifications?${new URLSearchParams({
        audience: state.moderatorNotificationAudience,
        unread_only: state.moderatorNotificationUnreadOnly ? '1' : '0',
        limit: '50',
      })}`
    );
    state.moderatorNotifications = Array.isArray(payload?.items) ? payload.items : [];
    state.moderatorNotificationsLinked = payload?.linkedAppUser !== false;
    renderModeratorNotifications();
  } catch (error) {
    showFlash('error', `Notifikace se nepodařilo načíst. ${error.message}`);
  }
}

function renderModeratorNotifications() {
  if (!elements.notificationsList) {
    return;
  }

  const items = state.moderatorNotifications || [];
  const unreadCount = items.filter((item) => !item.read).length;
  state.moderatorNotificationUnreadCount = unreadCount;

  if (elements.notificationsTabBadge) {
    elements.notificationsTabBadge.hidden = unreadCount === 0;
    elements.notificationsTabBadge.textContent = String(unreadCount);
  }

  if (elements.notificationsFrequency) {
    const frequency = state.moderatorNotificationPreferences?.moderatorFrequency || 'immediate';
    elements.notificationsFrequency.value = frequency;
    elements.notificationsFrequency.disabled = !state.moderatorNotificationsLinked;
  }
  const isAdminRole = state.session?.user?.role === 'admin';
  if (elements.notificationsDigestRunButton) {
    elements.notificationsDigestRunButton.hidden = !isAdminRole;
  }
  if (elements.notificationsRetentionRunButton) {
    elements.notificationsRetentionRunButton.hidden = !isAdminRole;
  }
  if (elements.notificationsEmailRunButton) {
    elements.notificationsEmailRunButton.hidden = !isAdminRole || !state.emailQueueStats?.configured;
  }
  if (elements.notificationsEmailMeta) {
    elements.notificationsEmailMeta.textContent = buildEmailQueueLabel(state.emailQueueStats);
    elements.notificationsEmailMeta.className =
      state.emailQueueStats && !state.emailQueueStats.configured ? 'hint hint-warning' : 'hint';
  }
  if (elements.notificationsReadAllButton) {
    elements.notificationsReadAllButton.disabled = unreadCount === 0;
  }

  if (!state.moderatorNotificationsLinked) {
    elements.notificationsMeta.textContent =
      'K tomuto admin účtu neexistuje aplikační účet se stejným e-mailem, takže nemá inbox notifikací.';
    elements.notificationsMeta.className = 'hint hint-warning';
    elements.notificationsList.innerHTML = '<div class="empty-state">Žádné notifikace.</div>';
    return;
  }

  elements.notificationsMeta.textContent = `Celkem ${items.length} · nepřečtených ${unreadCount}`;
  elements.notificationsMeta.className = unreadCount > 0 ? 'hint hint-warning' : 'hint';

  elements.notificationsList.innerHTML =
    items.length === 0
      ? '<div class="empty-state">Žádné notifikace neodpovídají filtru.</div>'
      : items
          .map((item) => `
    <article class="stack-card ${item.read ? '' : 'is-unread'}">
      <div class="stack-card-header">
        <div>
          <strong>${escapeHtml(item.title || MODERATOR_NOTIFICATION_TYPE_LABELS[item.type] || item.type || '')}</strong>
          <p class="stack-line">${escapeHtml(MODERATOR_NOTIFICATION_TYPE_LABELS[item.type] || item.type || '')}</p>
        </div>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(item.createdAt || ''))}</span>
      </div>
      <p class="stack-line">${escapeHtml(item.body || '')}</p>
      <p class="stack-line"><span>Audit:</span> ${escapeHtml(buildNotificationAuditLabel(item))}</p>
      <div class="row-actions">
        ${
          item.read
            ? '<span class="row-subtitle">Přečteno</span>'
            : `<button class="button button-ghost" type="button" data-notification-id="${escapeHtml(item.id || '')}">Označit jako přečtené</button>`
        }
        ${buildModeratorNotificationLink(item)}
      </div>
    </article>
  `)
          .join('');
}

/**
 * O14: audit doručení jedné notifikace - kdy vznikla, kdy se přečetla a kdy
 * na ni uživatel klikl.
 */
function buildNotificationAuditLabel(item) {
  const parts = [`odeslána ${formatTimestamp(item.createdAt || '')}`];
  if (item.readAt) {
    parts.push(`přečtena ${formatTimestamp(item.readAt)}`);
  } else {
    parts.push('nepřečtena');
  }
  if (item.clickedAt) {
    parts.push(`otevřena ${formatTimestamp(item.clickedAt)}`);
  }
  if (item.archivedAt) {
    parts.push(`archivována ${formatTimestamp(item.archivedAt)}`);
  }
  return parts.join(' · ');
}

/** O13: jednoradkovy stav e-mailove fronty pro adminovi. */
function buildEmailQueueLabel(stats) {
  if (!stats) {
    return 'E-mailová fronta: stav není k dispozici.';
  }
  if (!stats.configured) {
    return `E-mailová fronta: provider není nastavený (${stats.reason || 'chybí konfigurace'}). Zprávy čekají ve frontě.`;
  }
  return `E-mailová fronta (${stats.provider}): ve frontě ${Number(stats.pending || 0)}, odesláno ${Number(
    stats.sent || 0
  )}, selhalo ${Number(stats.failed || 0)}.`;
}

async function runEmailQueueNow() {
  try {
    const payload = await fetchJson('/admin/api/notifications/email-run', { method: 'POST' });
    const queue = payload?.result?.queue || {};
    const digest = payload?.result?.digest || {};
    showFlash(
      'success',
      `E-mailová fronta hotová. Odesláno ${Number(queue.sentCount || 0)}, selhalo ${Number(
        queue.failedCount || 0
      )}, souhrnů zařazeno ${Number(digest.queuedCount || 0)}.`
    );
    const stats = await fetchJson('/admin/api/notifications/email-queue');
    state.emailQueueStats = stats?.stats || null;
    renderModeratorNotifications();
  } catch (error) {
    showFlash('error', `E-mailovou frontu se nepodařilo odeslat. ${error.message}`);
  }
}

async function runNotificationRetentionNow() {
  try {
    const payload = await fetchJson('/admin/api/notifications/retention-run', { method: 'POST' });
    const archived = Number(payload?.result?.archivedCount || 0);
    const deleted = Number(payload?.result?.deletedCount || 0);
    showFlash('success', `Retence hotová. Archivováno ${archived}, smazáno ${deleted}.`);
    await loadModeratorNotifications();
  } catch (error) {
    showFlash('error', `Retenci se nepodařilo spustit. ${error.message}`);
  }
}

/** Odkaz na frontu, které se notifikace týká. */
function buildModeratorNotificationLink(item) {
  const payload = item.payload || {};
  if (payload.submissionId) {
    return '<span class="row-subtitle">Záložka Review fronta</span>';
  }
  if (payload.reportId) {
    return '<span class="row-subtitle">Záložka Reporty</span>';
  }
  return '';
}

async function markModeratorNotificationRead(notificationId) {
  if (!notificationId) {
    return;
  }

  try {
    await fetchJson(`/admin/api/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
    await loadModeratorNotifications();
  } catch (error) {
    showFlash('error', `Notifikaci se nepodařilo označit. ${error.message}`);
  }
}

async function markAllModeratorNotificationsRead() {
  try {
    await fetchJson('/admin/api/notifications/read-all', { method: 'PATCH' });
    await loadModeratorNotifications();
    showFlash('success', 'Všechny notifikace jsou označené jako přečtené.');
  } catch (error) {
    showFlash('error', `Označení se nepodařilo. ${error.message}`);
  }
}

async function saveModeratorNotificationFrequency() {
  const frequency = elements.notificationsFrequency.value || 'immediate';
  try {
    const payload = await fetchJson('/admin/api/notifications/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moderator_frequency: frequency }),
    });
    state.moderatorNotificationPreferences = payload?.preferences || null;
    renderModeratorNotifications();
    showFlash('success', 'Frekvence notifikací je uložená.');
  } catch (error) {
    showFlash('error', `Frekvenci se nepodařilo uložit. ${error.message}`);
  }
}

async function runModeratorDigestNow() {
  try {
    const payload = await fetchJson('/admin/api/notifications/digest-run', { method: 'POST' });
    const sent = Number(payload?.result?.sentCount || 0);
    showFlash(
      'success',
      sent > 0 ? `Souhrn odeslán ${sent} moderátorům.` : 'Není co poslat - fronta je od posledního souhrnu prázdná.'
    );
    await loadModeratorNotifications();
  } catch (error) {
    showFlash('error', `Souhrn se nepodařilo poslat. ${error.message}`);
  }
}

/**
 * Polling inboxu. Websocket by tu byl navíc - stav se mění v řádu minut
 * a poll běží jen když je admin přihlášený a okno aktivní.
 */
const MODERATOR_NOTIFICATION_POLL_MS = 45000;
let moderatorNotificationPollTimer = null;

function startModeratorNotificationPolling() {
  if (moderatorNotificationPollTimer) {
    return;
  }

  moderatorNotificationPollTimer = window.setInterval(() => {
    if (!state.token || document.hidden || !canCurrentUserReviewSubmissions()) {
      return;
    }
    void loadModeratorNotifications();
  }, MODERATOR_NOTIFICATION_POLL_MS);
}

function stopModeratorNotificationPolling() {
  if (moderatorNotificationPollTimer) {
    window.clearInterval(moderatorNotificationPollTimer);
    moderatorNotificationPollTimer = null;
  }
}

function restoreSelectionAfterRefresh() {
  if (state.selectedCatalogId) {
    const item = state.catalogItems.find((entry) => entry.id === state.selectedCatalogId);
    if (item) {
      loadCatalogEntry(item, { silent: true });
    } else {
      createNewCatalogEntry();
    }
  }

  if (state.selectedFeedbackId) {
    const item = state.feedbackItems.find((entry) => entry.id === state.selectedFeedbackId);
    if (item) {
      loadFeedback(item, { silent: true });
    } else {
      clearFeedbackSelection();
    }
  }

  if (state.selectedCatalogRouteReportId) {
    const item = state.catalogRouteReports.find((entry) => entry.id === state.selectedCatalogRouteReportId);
    if (item) {
      loadCatalogRouteReport(item, { silent: true });
    } else {
      clearCatalogRouteReportSelection();
    }
  }

  if (state.selectedPendingSubmissionId) {
    const item = state.pendingSubmissions.find((entry) => entry.id === state.selectedPendingSubmissionId);
    if (item) {
      loadPendingSubmission(item, { silent: true });
    } else {
      clearPendingSubmissionSelection();
    }
  }

  if (state.selectedAccountId) {
    const item = state.accounts.find((entry) => entry.userId === state.selectedAccountId);
    if (item) {
      loadAccount(item, { silent: true });
    } else if (state.session?.user?.role === 'admin') {
      createNewAccount();
    }
  }

  if (state.selectedAdminUserId) {
    const item = state.adminUsers.find((entry) => entry.id === state.selectedAdminUserId);
    if (item) {
      loadAdminUser(item, { silent: true });
    } else if (state.session?.user?.role === 'admin') {
      createNewAdminUser();
    }
  }
}

function applyRoleVisibility() {
  const role = state.session?.user?.role || '';
  const isAdmin = role === 'admin';
  const canReviewSubmissions = role === 'admin' || role === 'moderator';
  elements.tabButtons.forEach((button) => {
    const allowedRoles = parseRoleList(button.dataset.roles);
    button.hidden = !isRoleAllowed(role, allowedRoles);
  });
  elements.summaryAdminUsersCard.hidden = !isAdmin;

  const visibleTabs = getVisibleTabNames();
  if (!visibleTabs.includes(state.activeTab)) {
    state.activeTab = canReviewSubmissions ? 'pending-submissions' : 'catalog';
  }

  switchTab(state.activeTab);
}

function renderSummary() {
  const summary = state.summary || {};
  elements.summaryAccounts.textContent = String(summary.accountCount || 0);
  elements.summaryCatalog.textContent = String(summary.activeRouteCount || 0);
  elements.summaryMutations.textContent = String(summary.lastMutationId || 0);
  elements.summaryRoutes.textContent = String(summary.totals?.routes || 0);
  elements.summaryPendingSubmissions.textContent = String(summary.pendingSubmissionCount || 0);
  elements.summaryCatalogRouteReports.textContent = String(summary.openCatalogRouteReportCount || 0);
  elements.summaryAdminUsers.textContent = String(summary.adminUserCount || 0);
}

function renderCatalogTable() {
  const items = state.catalogItems.filter(
    (item) => matchesCatalogQuery(item, state.catalogQuery) && matchesCatalogQualityFilter(item, state.catalogQualityFilter)
  );
  if (items.length === 0) {
    elements.catalogTableBody.innerHTML = emptyStateRow(6, 'Žádná katalogová položka neodpovídá filtru.');
    return;
  }

  const groups = groupCatalogItemsByArea(items);
  elements.catalogTableBody.innerHTML = groups.map((group) => `
    <tr class="catalog-group-row">
      <td colspan="6">
        <div class="catalog-group-card">
          <span class="row-title">${escapeHtml(group.label)}</span>
          <span class="row-subtitle">${escapeHtml(String(group.items.length))} cest v oblasti</span>
        </div>
      </td>
    </tr>
    ${group.items.map((item) => renderCatalogRow(item)).join('')}
  `).join('');
}

function renderCatalogRouteReportTable() {
  if (!canCurrentUserReviewCatalogRouteReports()) {
    elements.catalogRouteReportTableBody.innerHTML = emptyStateRow(6, 'Pro reporty je potřeba role admin nebo moderator.');
    return;
  }

  const items = state.catalogRouteReports.filter((item) =>
    matchesCatalogRouteReportQuery(item, state.catalogRouteReportQuery)
  );
  if (items.length === 0) {
    elements.catalogRouteReportTableBody.innerHTML = emptyStateRow(6, 'Žádný report neodpovídá filtru.');
    return;
  }

  elements.catalogRouteReportTableBody.innerHTML = items.map((item) => `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(item.routeName || item.catalogRouteId)}</span>
        <span class="row-subtitle">${escapeHtml(item.locationLabel || 'Bez bližší lokace')}</span>
      </td>
      <td>
        <span class="row-title">${escapeHtml(item.reporterUsername || item.reporterUserId)}</span>
        <span class="row-subtitle">${escapeHtml(item.reporterEmail || item.reporterUserId)}</span>
      </td>
      <td>
        <span class="row-title">${escapeHtml(formatCatalogRouteReportReason(item.reasonCode))}</span>
        <span class="row-subtitle">${escapeHtml(item.comment || 'Bez detailu')}</span>
      </td>
      <td>${escapeHtml(formatCatalogRouteReportStatus(item.status))}</td>
      <td>${escapeHtml(formatTimestamp(item.updatedAt || item.createdAt || ''))}</td>
      <td>
        <div class="row-actions">
          <button class="button button-ghost" type="button" data-catalog-route-report-id="${escapeHtml(item.id)}">Detail</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderPendingSubmissionTable() {
  if (!canCurrentUserReviewSubmissions()) {
    elements.pendingSubmissionTableBody.innerHTML = emptyStateRow(6, 'Pro review frontu je potřeba role admin nebo moderator.');
    return;
  }

  const items = state.pendingSubmissions.filter((item) => matchesPendingSubmissionQuery(item, state.pendingSubmissionQuery));
  if (items.length === 0) {
    elements.pendingSubmissionTableBody.innerHTML = emptyStateRow(6, 'Žádný submission neodpovídá filtru.');
    return;
  }

  elements.pendingSubmissionTableBody.innerHTML = items.map((item) => `
    <tr>
      <td>
        <input
          type="checkbox"
          data-pending-submission-select="${escapeHtml(item.id)}"
          ${state.selectedPendingSubmissionIds.has(item.id) ? 'checked' : ''}
        />
      </td>
      <td>
        <span class="row-title">${escapeHtml(item.routeName || item.routeLocalId || item.id)}</span>
        <span class="row-subtitle">${escapeHtml(item.locationLabel || 'Bez bližší lokace')}</span>
      </td>
      <td>
        <span class="row-title">${escapeHtml(item.username || item.userId)}</span>
        <span class="row-subtitle">${escapeHtml(item.email || item.userId)}</span>
      </td>
      <td>
        <span class="row-title">${escapeHtml(formatSubmissionStatus(item.submissionStatus))}</span>
        <span class="row-subtitle">${escapeHtml(formatSubmissionOutcome(item.reviewOutcome) || formatVerificationStatus(item.verificationStatus))}</span>
      </td>
      <td>${escapeHtml(formatTimestamp(item.updatedAt || item.createdAt || ''))}</td>
      <td>
        <div class="row-actions">
          <button class="button button-ghost" type="button" data-pending-submission-id="${escapeHtml(item.id)}">Detail</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderAccountTable() {
  if (state.session?.user?.role !== 'admin') {
    elements.accountTableBody.innerHTML = emptyStateRow(5, 'Pro správu sync účtů je potřeba role admin.');
    return;
  }

  const items = state.accounts.filter((item) => matchesAccountQuery(item, state.accountQuery));
  if (items.length === 0) {
    elements.accountTableBody.innerHTML = emptyStateRow(5, 'Žádný účet neodpovídá filtru.');
    return;
  }

  elements.accountTableBody.innerHTML = items.map((item) => `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(item.username || '(bez profilu)')}</span>
        <span class="row-subtitle">${escapeHtml(item.userId)}</span>
      </td>
      <td>${escapeHtml(item.email || '—')}</td>
      <td>
        <span class="row-title">${escapeHtml(`${item.routes || 0} cest · ${item.ascents || 0} výstupů`)}</span>
        <span class="row-subtitle">${escapeHtml(buildAccountSubmissionSummary(item))}</span>
      </td>
      <td>${escapeHtml(formatTimestamp(item.latestActivityAt || ''))}</td>
      <td>
        <div class="row-actions">
          <button class="button button-ghost" type="button" data-account-id="${escapeHtml(item.userId)}">Upravit</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderAdminUserTable() {
  if (state.session?.user?.role !== 'admin') {
    elements.adminUserTableBody.innerHTML = emptyStateRow(5, 'Pro správu admin uživatelů je potřeba role admin.');
    return;
  }

  const items = state.adminUsers.filter((item) => matchesAdminUserQuery(item, state.adminUserQuery));
  if (items.length === 0) {
    elements.adminUserTableBody.innerHTML = emptyStateRow(5, 'Žádný admin uživatel neodpovídá filtru.');
    return;
  }

  elements.adminUserTableBody.innerHTML = items.map((item) => `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(item.name)}</span>
        <span class="row-subtitle">${escapeHtml(item.email)}</span>
      </td>
      <td>${escapeHtml(item.role)}</td>
      <td>
        <span class="row-title">${item.active ? 'Aktivní' : 'Neaktivní'}</span>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(item.lastSeenAt || ''))}</span>
      </td>
      <td>${escapeHtml(String(item.activeSessionCount || 0))}</td>
      <td>
        <div class="row-actions">
          <button class="button button-ghost" type="button" data-admin-user-id="${escapeHtml(item.id)}">Upravit</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function switchTab(tabName) {
  const visibleTabs = getVisibleTabNames();
  const nextTab = visibleTabs.includes(tabName) ? tabName : visibleTabs[0] || 'catalog';
  state.activeTab = nextTab;
  elements.tabButtons.forEach((button) => {
    if (button.hidden) {
      button.classList.remove('is-active');
      return;
    }
    button.classList.toggle('is-active', button.dataset.tab === nextTab);
  });
  Object.entries(elements.tabPanels).forEach(([key, panel]) => {
    panel.classList.toggle('is-active', key === nextTab);
  });
}

function createNewCatalogEntry() {
  state.selectedCatalogId = null;
  state.catalogHistoryItems = [];
  state.selectedCatalogHistoryVersionId = null;
  state.selectedCatalogHistoryBaseId = null;
  elements.catalogEditorTitle.textContent = 'Nová katalogová položka';
  elements.catalogForm.reset();
  elements.catalogDeleteButton.disabled = true;
  elements.catalogFields.source.value = 'Open Climb DB';
  elements.catalogFields.areaType.value = 'sport';
  elements.catalogFields.routeType.value = 'sport';
  elements.catalogFields.routeDate.value = new Date().toISOString().slice(0, 10);
  elements.catalogFields.routeAscentCount.value = '0';
  state.catalogValidationSummary = null;
  state.catalogValidationNotes = [];
  renderCatalogValidations();
  renderCatalogHistory();
}

function loadCatalogEntry(item, options = {}) {
  state.selectedCatalogId = item.id;
  elements.catalogEditorTitle.textContent = `Úprava: ${item.route?.name || item.id}`;
  elements.catalogDeleteButton.disabled = false;
  elements.catalogFields.id.value = item.id || '';
  elements.catalogFields.source.value = item.source || 'Open Climb DB';
  elements.catalogFields.sourceUrl.value = item.source_url || '';
  elements.catalogFields.areaId.value = item.area?.id || '';
  elements.catalogFields.areaName.value = item.area?.name || '';
  elements.catalogFields.areaType.value = item.area?.type || 'sport';
  elements.catalogFields.areaLatitude.value = toInputNumber(item.area?.latitude);
  elements.catalogFields.areaLongitude.value = toInputNumber(item.area?.longitude);
  elements.catalogFields.cragId.value = item.crag?.id || '';
  elements.catalogFields.cragName.value = item.crag?.name || '';
  elements.catalogFields.cragLatitude.value = toInputNumber(item.crag?.latitude);
  elements.catalogFields.cragLongitude.value = toInputNumber(item.crag?.longitude);
  elements.catalogFields.sectorId.value = item.sector?.id || '';
  elements.catalogFields.sectorName.value = item.sector?.name || '';
  elements.catalogFields.sectorLatitude.value = toInputNumber(item.sector?.latitude);
  elements.catalogFields.sectorLongitude.value = toInputNumber(item.sector?.longitude);
  elements.catalogFields.routeId.value = item.route?.id || '';
  elements.catalogFields.routeName.value = item.route?.name || '';
  elements.catalogFields.routeGrade.value = item.route?.grade || '';
  elements.catalogFields.routeGradeSystem.value = item.route?.grade_system || '';
  elements.catalogFields.routeGradeIndex.value = toInputNumber(item.route?.grade_index);
  elements.catalogFields.routeType.value = item.route?.type || 'sport';
  elements.catalogFields.routeRating.value = toInputNumber(item.route?.rating);
  elements.catalogFields.routeDescription.value = item.route?.description || '';
  elements.catalogFields.routeRockType.value = item.route?.rock_type || '';
  elements.catalogFields.routeIndoorColor.value = item.route?.indoor_color || '';
  elements.catalogFields.routeAuthorName.value = item.route?.author_name || '';
  elements.catalogFields.routeUploadedByName.value = item.route?.uploaded_by_name || '';
  elements.catalogFields.routeDate.value = toInputDate(item.route?.route_date);
  elements.catalogFields.routeStatus.value = item.route?.route_status || '';
  elements.catalogFields.routeLatitude.value = toInputNumber(item.route?.latitude);
  elements.catalogFields.routeLongitude.value = toInputNumber(item.route?.longitude);
  elements.catalogFields.routeAscentCount.value = toInputNumber(item.route?.ascent_count ?? 0);
  if (!options.silent) {
    switchTab('catalog');
  }
  loadCatalogHistory(item.id);
  loadCatalogValidations(item.id);
}

/** O6: souhrn komunitních signálů a poznámky k rozporům pro moderátora. */
async function loadCatalogValidations(catalogId) {
  if (!catalogId) {
    state.catalogValidationSummary = null;
    state.catalogValidationNotes = [];
    renderCatalogValidations();
    return;
  }

  try {
    const payload = await fetchJson(
      `/admin/api/catalog/routes/${encodeURIComponent(catalogId)}/validations?${new URLSearchParams({ limit: '20' })}`
    );
    state.catalogValidationSummary = payload?.summary || null;
    state.catalogValidationNotes = Array.isArray(payload?.notes) ? payload.notes : [];
  } catch (error) {
    state.catalogValidationSummary = null;
    state.catalogValidationNotes = [];
    showFlash('error', `Komunitní signály se nepodařilo načíst. ${error.message}`);
  }
  renderCatalogValidations();
}

const CATALOG_VALIDATION_SIGNAL_LABELS = {
  existence: 'Existence cesty',
  grade: 'Obtížnost',
  location: 'Lokace',
};

function renderCatalogValidations() {
  if (!elements.catalogValidationsSummary) {
    return;
  }

  if (!state.selectedCatalogId) {
    elements.catalogValidationsMeta.textContent = 'Vyber položku z tabulky vlevo.';
    elements.catalogValidationsSummary.innerHTML = '';
    elements.catalogValidationsNotes.innerHTML = '';
    return;
  }

  const summary = state.catalogValidationSummary;
  const signals = summary?.signals || {};
  const confirmTotal = Number(summary?.confirm_total || 0);
  const disputeTotal = Number(summary?.dispute_total || 0);

  elements.catalogValidationsMeta.textContent =
    confirmTotal === 0 && disputeTotal === 0
      ? 'Od komunity zatím nepřišel žádný signál.'
      : `Potvrzení: ${confirmTotal} · rozpory: ${disputeTotal}${summary?.disputed ? ' · stojí za kontrolu' : ''}`;
  elements.catalogValidationsMeta.className = summary?.disputed ? 'hint hint-warning' : 'hint';

  elements.catalogValidationsSummary.innerHTML = Object.keys(CATALOG_VALIDATION_SIGNAL_LABELS)
    .map((signal) => {
      const item = signals[signal] || { confirm_count: 0, dispute_count: 0 };
      return `
    <article class="stack-card">
      <div class="stack-card-header">
        <strong>${escapeHtml(CATALOG_VALIDATION_SIGNAL_LABELS[signal])}</strong>
        <span class="row-subtitle">${escapeHtml(`${Number(item.confirm_count || 0)}× potvrzeno · ${Number(item.dispute_count || 0)}× rozpor`)}</span>
      </div>
    </article>
  `;
    })
    .join('');

  elements.catalogValidationsNotes.innerHTML =
    state.catalogValidationNotes.length === 0
      ? '<div class="empty-state">Žádné poznámky od komunity.</div>'
      : state.catalogValidationNotes
          .map((note) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <strong>${escapeHtml(CATALOG_VALIDATION_SIGNAL_LABELS[note.signal] || note.signal || '')}</strong>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(note.updatedAt || ''))}</span>
      </div>
      <p class="stack-line"><span>Hlas:</span> ${escapeHtml(note.verdict === 'confirm' ? 'potvrzuje' : 'rozporuje')}</p>
      <p class="stack-line"><span>Uživatel:</span> ${escapeHtml(note.username || note.userId || '—')}</p>
      <p class="stack-line"><span>Poznámka:</span> ${escapeHtml(note.note || '—')}</p>
    </article>
  `)
          .join('');
}

async function loadCatalogHistory(catalogId) {
  if (!catalogId) {
    state.catalogHistoryItems = [];
    state.selectedCatalogHistoryVersionId = null;
    state.selectedCatalogHistoryBaseId = null;
    renderCatalogHistory();
    return;
  }

  try {
    const payload = await fetchJson(
      `/admin/api/catalog/routes/${encodeURIComponent(catalogId)}/history?${new URLSearchParams({ limit: '50' })}`
    );
    state.catalogHistoryItems = Array.isArray(payload?.items) ? payload.items : [];
    const preferredSelected = state.catalogHistoryItems[0]?.id || null;
    state.selectedCatalogHistoryVersionId =
      state.selectedCatalogHistoryVersionId &&
      state.catalogHistoryItems.some((item) => item.id === state.selectedCatalogHistoryVersionId)
        ? state.selectedCatalogHistoryVersionId
        : preferredSelected;
    state.selectedCatalogHistoryBaseId = deriveDefaultCatalogHistoryBaseId(
      state.catalogHistoryItems,
      state.selectedCatalogHistoryVersionId
    );
    renderCatalogHistory();
  } catch (error) {
    state.catalogHistoryItems = [];
    state.selectedCatalogHistoryVersionId = null;
    state.selectedCatalogHistoryBaseId = null;
    renderCatalogHistory();
    showFlash('error', `Historii verzí se nepodařilo načíst. ${error.message}`);
  }
}

function deriveDefaultCatalogHistoryBaseId(items, selectedId) {
  if (!Array.isArray(items) || items.length === 0 || !selectedId) {
    return null;
  }
  const selectedIndex = items.findIndex((item) => item.id === selectedId);
  const fallback = items[selectedIndex + 1]?.id || null;
  return state.selectedCatalogHistoryBaseId && items.some((item) => item.id === state.selectedCatalogHistoryBaseId)
    ? state.selectedCatalogHistoryBaseId
    : fallback;
}

function handleCatalogHistoryVersionChange() {
  state.selectedCatalogHistoryVersionId = elements.catalogHistoryVersionId.value || null;
  state.selectedCatalogHistoryBaseId = deriveDefaultCatalogHistoryBaseId(
    state.catalogHistoryItems,
    state.selectedCatalogHistoryVersionId
  );
  renderCatalogHistory();
}

function handleCatalogHistoryBaseChange() {
  state.selectedCatalogHistoryBaseId = elements.catalogHistoryBaseId.value || null;
  renderCatalogHistory();
}

function renderCatalogHistory() {
  const isEditing = Boolean(state.selectedCatalogId);
  const items = state.catalogHistoryItems || [];
  const selectedVersion = items.find((item) => item.id === state.selectedCatalogHistoryVersionId) || null;
  const baseVersion = items.find((item) => item.id === state.selectedCatalogHistoryBaseId) || null;

  elements.catalogHistoryVersionId.disabled = !isEditing || items.length === 0;
  elements.catalogHistoryBaseId.disabled = !isEditing || items.length < 2;

  if (!isEditing) {
    elements.catalogHistoryMeta.textContent = 'Vyber položku z tabulky vlevo.';
    elements.catalogHistoryMeta.className = 'hint';
    elements.catalogHistoryVersionId.innerHTML = '';
    elements.catalogHistoryBaseId.innerHTML = '';
    renderDiffList(elements.catalogHistoryDiffList, [], {
      emptyMessage: 'Historie se zobrazí po výběru katalogové položky.',
      currentLabel: 'V porovnávané verzi',
      proposedLabel: 'Ve vybrané verzi',
    });
    return;
  }

  if (items.length === 0) {
    elements.catalogHistoryMeta.textContent = 'Zatím bez historie verzí (nebo nemáš oprávnění).';
    elements.catalogHistoryMeta.className = 'hint';
    elements.catalogHistoryVersionId.innerHTML = '';
    elements.catalogHistoryBaseId.innerHTML = '';
    renderDiffList(elements.catalogHistoryDiffList, [], {
      emptyMessage: 'Pro tuto položku nejsou uložené žádné verze.',
      currentLabel: 'V porovnávané verzi',
      proposedLabel: 'Ve vybrané verzi',
    });
    return;
  }

  elements.catalogHistoryVersionId.innerHTML = items
    .map(
      (item) => `
    <option value="${escapeHtml(item.id)}" ${item.id === state.selectedCatalogHistoryVersionId ? 'selected' : ''}>
      #${escapeHtml(String(item.versionNumber || '?'))} · ${escapeHtml(item.action || 'updated')} · ${escapeHtml(formatTimestamp(item.createdAt || ''))}
    </option>
  `
    )
    .join('');

  elements.catalogHistoryBaseId.innerHTML = [
    `<option value="">(bez porovnání)</option>`,
    ...items
      .filter((item) => item.id !== state.selectedCatalogHistoryVersionId)
      .map(
        (item) => `
        <option value="${escapeHtml(item.id)}" ${item.id === state.selectedCatalogHistoryBaseId ? 'selected' : ''}>
          #${escapeHtml(String(item.versionNumber || '?'))} · ${escapeHtml(item.action || 'updated')} · ${escapeHtml(formatTimestamp(item.createdAt || ''))}
        </option>
      `
      ),
  ].join('');

  const actorLabel = selectedVersion?.actorAdminName
    ? `Admin: ${selectedVersion.actorAdminName}`
    : selectedVersion?.actorUsername
      ? `Uživatel: ${selectedVersion.actorUsername}`
      : 'Neznámý aktér';
  const sourceParts = [
    selectedVersion?.sourceKind ? `zdroj: ${selectedVersion.sourceKind}` : null,
    selectedVersion?.sourceSubmissionId ? `submission: ${selectedVersion.sourceSubmissionId}` : null,
    selectedVersion?.sourceReviewId ? `review: ${selectedVersion.sourceReviewId}` : null,
  ].filter(Boolean);
  const sourceLabel = sourceParts.length ? ` · ${sourceParts.join(' · ')}` : '';
  elements.catalogHistoryMeta.textContent = selectedVersion
    ? `Vybraná verze #${selectedVersion.versionNumber}: ${actorLabel}${sourceLabel}`
    : 'Vyber verzi.';
  elements.catalogHistoryMeta.className = 'hint';

  if (!selectedVersion) {
    renderDiffList(elements.catalogHistoryDiffList, [], {
      emptyMessage: 'Vyber verzi.',
      currentLabel: 'V porovnávané verzi',
      proposedLabel: 'Ve vybrané verzi',
    });
    return;
  }

  if (!baseVersion) {
    renderDiffList(elements.catalogHistoryDiffList, selectedVersion.diff || [], {
      emptyMessage: 'Ve vybrané verzi nejsou změny.',
      currentLabel: 'Předtím',
      proposedLabel: 'Teď',
    });
    return;
  }

  const diffItems = buildClientBundleDiff(baseVersion.snapshot || {}, selectedVersion.snapshot || {});
  renderDiffList(
    elements.catalogHistoryDiffList,
    diffItems.filter((entry) => entry.changed),
    {
      emptyMessage: 'Mezi verzemi není rozdíl.',
      currentLabel: `Ve verzi #${baseVersion.versionNumber}`,
      proposedLabel: `Ve verzi #${selectedVersion.versionNumber}`,
    }
  );
}

function clearCatalogRouteReportSelection() {
  state.selectedCatalogRouteReportId = null;
  state.selectedCatalogRouteReport = null;
  state.catalogRouteReportHistoryItems = [];
  elements.catalogRouteReportEditorTitle.textContent = 'Vyber report';
  elements.catalogRouteReportFields.id.value = '';
  elements.catalogRouteReportFields.status.value = '';
  elements.catalogRouteReportFields.reporter.value = '';
  elements.catalogRouteReportFields.reason.value = '';
  elements.catalogRouteReportFields.createdAt.value = '';
  elements.catalogRouteReportFields.updatedAt.value = '';
  elements.catalogRouteReportFields.routeName.value = '';
  elements.catalogRouteReportFields.routeGrade.value = '';
  elements.catalogRouteReportFields.location.value = '';
  elements.catalogRouteReportFields.comment.value = '';
  elements.catalogRouteReportFields.resolutionNote.value = '';
  renderCatalogRouteReportHistory([]);
  elements.catalogRouteReportReviewingButton.disabled = true;
  elements.catalogRouteReportResolveButton.disabled = true;
  elements.catalogRouteReportRejectButton.disabled = true;
}

function loadCatalogRouteReport(report, options = {}) {
  state.selectedCatalogRouteReportId = report.id;
  state.selectedCatalogRouteReport = report;
  state.catalogRouteReportHistoryItems = [];
  elements.catalogRouteReportEditorTitle.textContent = `Report: ${report.routeName || report.catalogRouteId}`;
  elements.catalogRouteReportFields.id.value = report.id || '';
  elements.catalogRouteReportFields.status.value = formatCatalogRouteReportStatus(report.status);
  elements.catalogRouteReportFields.reporter.value =
    [report.reporterUsername, report.reporterEmail ? `<${report.reporterEmail}>` : ''].filter(Boolean).join(' ') ||
    report.reporterUserId ||
    '—';
  elements.catalogRouteReportFields.reason.value = formatCatalogRouteReportReason(report.reasonCode);
  elements.catalogRouteReportFields.createdAt.value = formatTimestamp(report.createdAt || '');
  elements.catalogRouteReportFields.updatedAt.value = formatTimestamp(report.updatedAt || '');
  elements.catalogRouteReportFields.routeName.value = report.routeName || '';
  elements.catalogRouteReportFields.routeGrade.value = report.routeGrade || '';
  elements.catalogRouteReportFields.location.value = report.locationLabel || 'Bez bližší lokace';
  elements.catalogRouteReportFields.comment.value = report.comment || '';
  elements.catalogRouteReportFields.resolutionNote.value = report.resolutionNote || '';
  renderCatalogRouteReportHistory([], { loading: true });

  const canReview = canCurrentUserReviewCatalogRouteReports();
  const isTerminal = report.status === 'resolved' || report.status === 'rejected';
  elements.catalogRouteReportReviewingButton.disabled = !canReview || report.status === 'reviewing';
  elements.catalogRouteReportResolveButton.disabled = !canReview || isTerminal;
  elements.catalogRouteReportRejectButton.disabled = !canReview || isTerminal;

  if (!options.silent) {
    switchTab('catalog-route-reports');
  }

  loadCatalogRouteReportHistory(report.id);
}

function clearPendingSubmissionSelection() {
  state.selectedPendingSubmissionId = null;
  state.selectedPendingSubmission = null;
  state.selectedPendingRevisionId = null;
  state.selectedPendingRevisionBaseId = 'catalog';
  state.pendingSubmissionReviewFieldsDirty = false;
  if (state.pendingSubmissionPreviewTimer) {
    window.clearTimeout(state.pendingSubmissionPreviewTimer);
    state.pendingSubmissionPreviewTimer = null;
  }
  elements.pendingSubmissionEditorTitle.textContent = 'Vyber submission';
  elements.pendingSubmissionFields.id.value = '';
  elements.pendingSubmissionFields.status.value = '';
  elements.pendingSubmissionFields.user.value = '';
  elements.pendingSubmissionFields.verificationStatus.value = '';
  elements.pendingSubmissionFields.createdAt.value = '';
  elements.pendingSubmissionFields.updatedAt.value = '';
  elements.pendingSubmissionFields.revisionNumber.value = '';
  elements.pendingSubmissionFields.reviewOutcome.value = '';
  elements.pendingSubmissionFields.routeName.value = '';
  elements.pendingSubmissionFields.routeGrade.value = '';
  elements.pendingSubmissionFields.location.value = '';
  elements.pendingSubmissionFields.routeDescription.value = '';
  elements.pendingSubmissionFields.targetCatalogId.value = '';
  elements.pendingSubmissionFields.targetPreviewHint.textContent = 'Diff se porovnává proti aktuálnímu targetu submissionu.';
  elements.pendingSubmissionFields.targetPreviewHint.className = 'hint';
  elements.pendingSubmissionFields.mergePreviewHint.textContent = 'Vyber target a pole k propsání.';
  elements.pendingSubmissionFields.mergePreviewHint.className = 'hint';
  elements.pendingSubmissionFields.reviewOutcomeInput.value = '';
  elements.pendingSubmissionFields.reviewComment.value = '';
  renderPendingSubmissionStats(null);
  renderPendingSubmissionReviewFieldOptions([]);
  renderPendingSubmissionDiff(null);
  renderPendingSubmissionMergePreview(null);
  renderPendingSubmissionReviewHistory([]);
  renderPendingSubmissionRevisionHistory([]);
  renderPendingSubmissionRevisionPreview(null);
  elements.pendingSubmissionApproveButton.disabled = true;
  elements.pendingSubmissionChangesRequestedButton.disabled = true;
  elements.pendingSubmissionRejectButton.disabled = true;
}

function loadPendingSubmission(submission, options = {}) {
  state.selectedPendingSubmissionId = submission.id;
  state.selectedPendingSubmission = submission;
  state.pendingSubmissionReviewFieldsDirty = false;
  const preferredRevisionId =
    state.selectedPendingRevisionId && submission.revisions?.some((item) => item.id === state.selectedPendingRevisionId)
      ? state.selectedPendingRevisionId
      : submission.revisions?.[0]?.id || null;
  state.selectedPendingRevisionId = preferredRevisionId;
  state.selectedPendingRevisionBaseId = deriveDefaultPendingRevisionBaseId(
    submission,
    preferredRevisionId
  );
  elements.pendingSubmissionEditorTitle.textContent = `Review: ${submission.routeName || submission.id}`;
  elements.pendingSubmissionFields.id.value = submission.id || '';
  elements.pendingSubmissionFields.status.value = formatSubmissionStatus(submission.submissionStatus);
  elements.pendingSubmissionFields.user.value = buildSubmissionUserLabel(submission);
  elements.pendingSubmissionFields.verificationStatus.value = formatVerificationStatus(submission.verificationStatus);
  elements.pendingSubmissionFields.createdAt.value = formatTimestamp(submission.createdAt || '');
  elements.pendingSubmissionFields.updatedAt.value = formatTimestamp(submission.updatedAt || '');
  elements.pendingSubmissionFields.revisionNumber.value = String(submission.revisionNumber || '');
  elements.pendingSubmissionFields.reviewOutcome.value = formatSubmissionOutcome(submission.reviewOutcome) || '—';
  elements.pendingSubmissionFields.routeName.value = submission.routeName || '';
  elements.pendingSubmissionFields.routeGrade.value = submission.routeGrade || '';
  elements.pendingSubmissionFields.location.value = submission.locationLabel || 'Bez bližší lokace';
  elements.pendingSubmissionFields.routeDescription.value = submission.payload?.route?.description || '';
  elements.pendingSubmissionFields.targetCatalogId.value =
    submission.targetCatalogId || submission.duplicateCatalogId || '';
  renderPendingSubmissionTargetPreviewHint(submission);
  elements.pendingSubmissionFields.reviewOutcomeInput.value = submission.reviewOutcome || '';
  elements.pendingSubmissionFields.reviewComment.value =
    submission.reviewComment || submission.rejectedReason || '';
  renderPendingSubmissionStats(submission);
  renderPendingSubmissionReviewFieldOptions(
    submission.reviewFieldCodes?.length ? submission.reviewFieldCodes : submission.suggestedReviewFieldCodes || [],
    submission.suggestedReviewFieldCodes || []
  );
  renderPendingSubmissionDiff(submission);
  renderPendingSubmissionMergePreview(submission);
  renderPendingSubmissionReviewHistory(submission.reviewHistory || []);
  renderPendingSubmissionRevisionHistory(submission.revisions || []);
  renderPendingSubmissionRevisionPreview(
    submission.revisions?.find((item) => item.id === state.selectedPendingRevisionId) || null
  );

  const canReview = submission.submissionStatus === 'pending' && canCurrentUserReviewSubmissions();
  elements.pendingSubmissionApproveButton.disabled = !canReview;
  elements.pendingSubmissionChangesRequestedButton.disabled = !canReview;
  elements.pendingSubmissionRejectButton.disabled = !canReview;

  if (!options.silent) {
    switchTab('pending-submissions');
  }
}

function createNewAccount() {
  state.selectedAccountId = null;
  elements.accountEditorTitle.textContent = 'Nový sync účet';
  elements.accountForm.reset();
  elements.accountDeleteButton.disabled = true;
  elements.accountReadonlyHint.hidden = true;
  elements.accountFields.userId.readOnly = false;
  elements.accountFields.verificationStatus.value = 'unverified';
  elements.accountFields.pendingSubmissions.value = '0';
  elements.accountFields.password.value = '';
  updateAccountPasswordUi(null);
  renderAccountStats(null);
}

function loadAccount(account, options = {}) {
  state.selectedAccountId = account.userId;
  elements.accountEditorTitle.textContent = `Úprava: ${account.username || account.userId}`;
  elements.accountDeleteButton.disabled = false;
  elements.accountReadonlyHint.hidden = false;
  elements.accountFields.userId.readOnly = true;
  elements.accountFields.userId.value = account.userId || '';
  elements.accountFields.username.value = account.username || '';
  elements.accountFields.email.value = account.email || '';
  elements.accountFields.verificationStatus.value = normalizeVerificationStatus(account.verificationStatus);
  elements.accountFields.pendingSubmissions.value = String(account.pendingSubmissionCount || 0);
  elements.accountFields.password.value = '';
  updateAccountPasswordUi(account);
  renderAccountStats(account);
  if (!options.silent) {
    switchTab('accounts');
  }
}

function updateAccountPasswordUi(account) {
  let buttonLabel = 'Vytvořit účet a nastavit heslo';
  let hint = 'Po vyplnění profilu můžeš rovnou vytvořit přihlášení prvním heslem.';

  if (account) {
    const hasAuthIdentity = Boolean(account.hasAuthIdentity || account.has_auth_identity);
    buttonLabel = hasAuthIdentity ? 'Resetovat heslo' : 'Nastavit první heslo';
    hint = hasAuthIdentity
      ? 'Reset hesla odhlásí uživatele ze všech aktivních session.'
      : 'Účet zatím nemá přihlašovací identitu. Nastavení hesla ji založí.';
  }

  elements.accountResetPasswordButton.textContent = buttonLabel;
  elements.accountResetPasswordButton.dataset.defaultLabel = buttonLabel;
  elements.accountPasswordHint.textContent = hint;
}

function createNewAdminUser() {
  state.selectedAdminUserId = null;
  elements.adminUserEditorTitle.textContent = 'Nový admin uživatel';
  elements.adminUserForm.reset();
  elements.adminUserDeleteButton.disabled = true;
  elements.adminUserFields.id.value = '';
  elements.adminUserFields.role.value = 'admin';
  elements.adminUserFields.active.checked = true;
  renderAdminUserStats(null);
}

function loadAdminUser(user, options = {}) {
  state.selectedAdminUserId = user.id;
  elements.adminUserEditorTitle.textContent = `Úprava: ${user.name}`;
  elements.adminUserDeleteButton.disabled = false;
  elements.adminUserFields.id.value = user.id || '';
  elements.adminUserFields.name.value = user.name || '';
  elements.adminUserFields.email.value = user.email || '';
  elements.adminUserFields.role.value = user.role || 'admin';
  elements.adminUserFields.active.checked = Boolean(user.active);
  elements.adminUserFields.password.value = '';
  renderAdminUserStats(user);
  if (!options.silent) {
    switchTab('admin-users');
  }
}

function renderPendingSubmissionStats(submission) {
  if (!submission) {
    elements.pendingSubmissionStatGrid.innerHTML = renderStatCards([
      ['Lokální route ID', '—'],
      ['Diff proti', '—'],
      ['Target katalog', '—'],
      ['Duplicate kandidát', '—'],
      ['Approved katalog', '—'],
      ['Reviewer', '—'],
      ['Reviewed', '—'],
      ['Revizí', '0'],
      ['Review záznamů', '0'],
    ]);
    return;
  }

  elements.pendingSubmissionStatGrid.innerHTML = renderStatCards([
    ['Lokální route ID', submission.routeLocalId || '—'],
    ['Diff proti', formatPendingSubmissionComparison(submission)],
    ['Target katalog', buildCatalogReferenceLabel(submission.targetItem, submission.targetCatalogId)],
    ['Duplicate kandidát', buildPendingSubmissionDuplicateLabel(submission)],
    ['Approved katalog', buildCatalogReferenceLabel(submission.approvedItem, submission.approvedCatalogId)],
    ['Reviewer', submission.reviewedByAdminName || submission.reviewedByAdminId || '—'],
    ['Reviewed', formatTimestamp(submission.reviewedAt || '')],
    ['Revizí', submission.revisionCount || submission.revisions?.length || 0],
    ['Review záznamů', submission.reviewHistory?.length || 0],
  ]);
}

function renderPendingSubmissionTargetPreviewHint(submission) {
  const hint = submission
    ? `Diff se porovnává proti: ${formatPendingSubmissionComparison(submission)}.`
    : 'Diff se porovnává proti aktuálnímu targetu submissionu.';
  elements.pendingSubmissionFields.targetPreviewHint.textContent = hint;
  elements.pendingSubmissionFields.targetPreviewHint.className = 'hint';
}

function renderPendingSubmissionReviewFieldOptions(selectedCodes, suggestedCodes = []) {
  const selected = new Set(Array.isArray(selectedCodes) ? selectedCodes : []);
  const suggested = new Set(Array.isArray(suggestedCodes) ? suggestedCodes : []);
  const options = [
    ['route_name', 'Název cesty'],
    ['route_grade', 'Obtížnost'],
    ['route_type', 'Typ cesty'],
    ['route_status', 'Stav cesty'],
    ['location', 'Lokace'],
    ['description', 'Popis'],
    ['author_name', 'Autor cesty'],
    ['uploaded_by', 'Nahrál do aplikace'],
    ['coordinates', 'GPS souřadnice'],
  ];

  elements.pendingSubmissionFields.reviewFieldOptions.innerHTML = options.map(([value, label]) => `
    <label class="checkbox-chip ${suggested.has(value) ? 'checkbox-chip-suggested' : ''}">
      <input type="checkbox" value="${escapeHtml(value)}" ${selected.has(value) ? 'checked' : ''} />
      <span>${escapeHtml(label)}${suggested.has(value) ? ' · diff' : ''}</span>
    </label>
  `).join('');
}

function renderPendingSubmissionDiff(submission) {
  renderDiffList(elements.pendingSubmissionFields.diffList, submission?.diff, {
    emptyMessage: 'Není co porovnat.',
    currentLabel: 'V katalogu',
    proposedLabel: 'Navržené',
  });
}

function renderPendingSubmissionMergePreview(submission) {
  const preview = submission?.mergePreview || null;
  if (!preview) {
    elements.pendingSubmissionFields.mergePreviewHint.textContent = 'Vyber target a pole k propsání.';
    elements.pendingSubmissionFields.mergePreviewHint.className = 'hint';
    renderDiffList(elements.pendingSubmissionFields.mergePreviewDiffList, [], {
      emptyMessage: 'Preview výsledku merge zatím není dostupný.',
      currentLabel: 'V katalogu',
      proposedLabel: 'Po merge',
    });
    return;
  }

  if (preview.mode === 'selected_fields') {
    elements.pendingSubmissionFields.mergePreviewHint.textContent = preview.appliedFieldCodes?.length
      ? `Po schválení se do katalogu propíšou jen vybraná pole: ${formatReviewFieldList(preview.appliedFieldCodes)}.`
      : 'Po schválení se do katalogu propíšou vybraná pole.';
  } else if (preview.mode === 'full_revision' && preview.hasTargetItem) {
    elements.pendingSubmissionFields.mergePreviewHint.textContent =
      'Po schválení se existující katalogový záznam přepíše celou revizí.';
  } else if (preview.mode === 'new_catalog_entry' && submission?.duplicateCatalogId) {
    elements.pendingSubmissionFields.mergePreviewHint.textContent =
      'Bez target katalogového ID schválení vytvoří nový veřejný záznam, i když existuje duplicate kandidát.';
  } else if (preview.mode === 'new_catalog_entry') {
    elements.pendingSubmissionFields.mergePreviewHint.textContent =
      'Po schválení vznikne nová veřejná trasa z celé revize.';
  } else {
    elements.pendingSubmissionFields.mergePreviewHint.textContent = 'Preview výsledku merge.';
  }
  elements.pendingSubmissionFields.mergePreviewHint.className = 'hint';

  renderDiffList(elements.pendingSubmissionFields.mergePreviewDiffList, preview.diff, {
    emptyMessage: 'Po merge se nic nezmění.',
    currentLabel: preview.hasTargetItem ? 'V katalogu' : 'Před vytvořením',
    proposedLabel: 'Po merge',
  });
}

function renderPendingSubmissionReviewHistory(items) {
  if (!Array.isArray(items) || items.length === 0) {
    elements.pendingSubmissionFields.reviewHistory.innerHTML = '<div class="empty-state">Žádná review historie.</div>';
    return;
  }

  elements.pendingSubmissionFields.reviewHistory.innerHTML = items.map((item) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <strong>${escapeHtml(formatSubmissionStatusFromAction(item.action))}</strong>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(item.createdAt || ''))}</span>
      </div>
      <p class="stack-line"><span>Outcome:</span> ${escapeHtml(formatSubmissionOutcome(item.outcome) || '—')}</p>
      <p class="stack-line"><span>Reviewer:</span> ${escapeHtml(item.reviewerName || item.reviewerId || '—')}</p>
      <p class="stack-line"><span>Pole:</span> ${escapeHtml(formatReviewFieldList(item.fieldCodes || []))}</p>
      <p class="stack-line"><span>Komentář:</span> ${escapeHtml(item.comment || '—')}</p>
    </article>
  `).join('');
}

function renderCatalogRouteReportHistory(items, options = {}) {
  if (options.loading) {
    elements.catalogRouteReportHistory.innerHTML = '<div class="empty-state">Načítám audit historii…</div>';
    return;
  }
  if (options.error) {
    elements.catalogRouteReportHistory.innerHTML = `<div class="empty-state">${escapeHtml(options.error)}</div>`;
    return;
  }
  if (!Array.isArray(items) || items.length === 0) {
    elements.catalogRouteReportHistory.innerHTML = '<div class="empty-state">Zatím bez audit historie.</div>';
    return;
  }

  elements.catalogRouteReportHistory.innerHTML = items.map((item) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <strong>${escapeHtml(formatCatalogRouteReportHistoryAction(item))}</strong>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(item.createdAt || ''))}</span>
      </div>
      <p class="stack-line"><span>Stav:</span> ${escapeHtml(formatCatalogRouteReportHistoryTransition(item))}</p>
      <p class="stack-line"><span>Actor:</span> ${escapeHtml(formatCatalogRouteReportHistoryActor(item))}</p>
      <p class="stack-line"><span>Poznámka:</span> ${escapeHtml(item.note || '—')}</p>
    </article>
  `).join('');
}

function renderPendingSubmissionRevisionHistory(items) {
  if (!Array.isArray(items) || items.length === 0) {
    elements.pendingSubmissionFields.revisionHistory.innerHTML = '<div class="empty-state">Žádná historie revizí.</div>';
    return;
  }

  elements.pendingSubmissionFields.revisionHistory.innerHTML = items.map((item) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <div>
          <strong>Revize #${escapeHtml(String(item.revisionNumber || ''))}</strong>
          <p class="stack-line">${escapeHtml(formatTimestamp(item.submittedAt || ''))}</p>
        </div>
        <button
          type="button"
          class="button button-ghost ${state.selectedPendingRevisionId === item.id ? 'is-active' : ''}"
          data-pending-revision-id="${escapeHtml(item.id || '')}"
        >
          ${state.selectedPendingRevisionId === item.id ? 'Zobrazeno' : 'Otevřít detail'}
        </button>
      </div>
      <p class="stack-line"><span>Target:</span> ${escapeHtml(buildCatalogReferenceLabel(item.targetItem, item.targetCatalogId))}</p>
      <p class="stack-line"><span>Duplicate:</span> ${escapeHtml(buildCatalogReferenceLabel(item.duplicateItem, item.duplicateCatalogId))}</p>
      <p class="stack-line"><span>Název:</span> ${escapeHtml(item.payload?.route?.name || '—')}</p>
      <p class="stack-line"><span>Obtížnost:</span> ${escapeHtml(item.payload?.route?.grade || '—')}</p>
      ${
        !item.previousRevisionNumber
          ? '<p class="stack-line"><span>Delta:</span> První uložená revize.</p>'
          : `<p class="stack-line"><span>Delta:</span> ${escapeHtml(item.changedFieldCount ? `${item.changedFieldCount} změn oproti #${item.previousRevisionNumber}` : `Beze změny oproti #${item.previousRevisionNumber}`)}</p>`
      }
      ${
        Array.isArray(item.diffFromPrevious) && item.diffFromPrevious.length > 0
          ? `
            <div class="stack-chip-row">
              ${item.diffFromPrevious.map((entry) => `
                <span class="badge badge-muted">${escapeHtml(entry.label || entry.fieldCode || 'Pole')}</span>
              `).join('')}
            </div>
            <div class="revision-diff-list">
              ${item.diffFromPrevious.map((entry) => `
                <article class="revision-diff-card">
                  <strong>${escapeHtml(entry.label || entry.fieldCode || 'Pole')}</strong>
                  <p class="stack-line"><span>Bylo:</span> ${escapeHtml(entry.currentValue || '—')}</p>
                  <p class="stack-line"><span>Nově:</span> ${escapeHtml(entry.proposedValue || '—')}</p>
                </article>
              `).join('')}
            </div>
          `
          : ''
      }
    </article>
  `).join('');
}

function renderPendingSubmissionRevisionPreview(revision) {
  const comparisonOptions = buildPendingRevisionComparisonOptions(revision);
  elements.pendingSubmissionFields.revisionPreviewBaseId.innerHTML = comparisonOptions.map((option) => `
    <option value="${escapeHtml(option.value)}" ${option.value === state.selectedPendingRevisionBaseId ? 'selected' : ''}>
      ${escapeHtml(option.label)}
    </option>
  `).join('');

  elements.pendingSubmissionFields.revisionPreviewRevisionNumber.value = revision?.revisionNumber
    ? `#${revision.revisionNumber}`
    : '';
  elements.pendingSubmissionFields.revisionPreviewRouteName.value = revision?.payload?.route?.name || '';
  elements.pendingSubmissionFields.revisionPreviewRouteGrade.value = revision?.payload?.route?.grade || '';
  elements.pendingSubmissionFields.revisionPreviewLocation.value =
    buildRevisionLocationLabel(revision) || '';
  elements.pendingSubmissionFields.revisionPreviewRouteDescription.value =
    revision?.payload?.route?.description || '';
  elements.pendingRevisionApplyFieldsButton.disabled = !revision;

  if (!revision) {
    elements.pendingSubmissionFields.revisionPreviewMeta.textContent = 'Vyber revizi z historie.';
    elements.pendingSubmissionFields.revisionPreviewMeta.className = 'hint';
    renderDiffList(elements.pendingSubmissionFields.revisionPreviewDiffList, [], {
      emptyMessage: 'Vyber revizi z historie.',
      currentLabel: 'Ve srovnání',
      proposedLabel: 'V revizi',
    });
    return;
  }

  const previewContext = buildPendingRevisionPreviewContext(revision);
  const changedCount = previewContext.diffItems.filter((entry) => entry.changed).length;
  const comparisonLabel = previewContext.comparisonLabel;

  elements.pendingSubmissionFields.revisionPreviewMeta.textContent = changedCount
    ? `${changedCount} změn oproti ${comparisonLabel}.`
    : `Beze změny oproti ${comparisonLabel}.`;
  elements.pendingSubmissionFields.revisionPreviewMeta.className = 'hint';
  renderDiffList(elements.pendingSubmissionFields.revisionPreviewDiffList, previewContext.diffItems, {
    emptyMessage: 'Pro tuto revizi není co porovnat.',
    currentLabel: previewContext.comparisonSource?.kind === 'revision' ? 'Ve starší revizi' : 'V katalogu',
    proposedLabel: 'V revizi',
  });
}

function renderDiffList(container, items, { emptyMessage, currentLabel, proposedLabel }) {
  if (!Array.isArray(items) || items.length === 0) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(emptyMessage)}</div>`;
    return;
  }

  container.innerHTML = items.map((entry) => `
    <article class="stack-card ${entry.changed ? 'stack-card-changed' : ''}">
      <div class="stack-card-header">
        <strong>${escapeHtml(entry.label || entry.fieldCode || 'Pole')}</strong>
        <span class="badge ${entry.changed ? 'badge-danger' : 'badge-muted'}">${entry.changed ? 'změna' : 'beze změny'}</span>
      </div>
      <p class="stack-line"><span>${escapeHtml(currentLabel)}:</span> ${escapeHtml(entry.currentValue || '—')}</p>
      <p class="stack-line"><span>${escapeHtml(proposedLabel)}:</span> ${escapeHtml(entry.proposedValue || '—')}</p>
    </article>
  `).join('');
}

function buildPendingRevisionComparisonOptions(revision) {
  if (!revision || !state.selectedPendingSubmission) {
    return [{ value: 'catalog', label: 'Katalog / target revize' }];
  }

  const revisionOptions = (state.selectedPendingSubmission.revisions || [])
    .filter((item) => item.id !== revision.id)
    .map((item) => ({
      value: item.id,
      label: `Revize #${item.revisionNumber}`,
    }));

  const preferredValue = revisionOptions.some((option) => option.value === state.selectedPendingRevisionBaseId)
    ? state.selectedPendingRevisionBaseId
    : deriveDefaultPendingRevisionBaseId(state.selectedPendingSubmission, revision.id);
  state.selectedPendingRevisionBaseId = preferredValue;

  return [
    { value: 'catalog', label: 'Katalog / target revize' },
    ...revisionOptions,
  ];
}

function buildPendingRevisionPreviewContext(revision) {
  const comparisonSource = resolvePendingRevisionComparisonSource(revision);
  const diffItems = comparisonSource?.kind === 'revision'
    ? buildPendingRevisionDiff(comparisonSource.revision, revision)
    : revision?.diffAgainstCatalog || [];
  return {
    comparisonSource,
    diffItems,
    comparisonLabel: comparisonSource?.label || formatPendingSubmissionComparison(revision),
    changedReviewFieldCodes: diffItems
      .filter((entry) => entry.changed && REVIEW_FIELD_CODE_SET.has(entry.fieldCode))
      .map((entry) => entry.fieldCode),
  };
}

function deriveDefaultPendingRevisionBaseId(submission, revisionId) {
  const revisions = submission?.revisions || [];
  const selectedIndex = revisions.findIndex((item) => item.id === revisionId);
  if (selectedIndex >= 0 && revisions[selectedIndex + 1]) {
    return revisions[selectedIndex + 1].id;
  }
  return 'catalog';
}

function resolvePendingRevisionComparisonSource(revision) {
  if (!revision) {
    return null;
  }

  if (state.selectedPendingRevisionBaseId && state.selectedPendingRevisionBaseId !== 'catalog') {
    const baseRevision = state.selectedPendingSubmission?.revisions?.find(
      (item) => item.id === state.selectedPendingRevisionBaseId
    );
    if (baseRevision) {
      return {
        kind: 'revision',
        revision: baseRevision,
        label: `revizi #${baseRevision.revisionNumber}`,
      };
    }
  }

  return {
    kind: 'catalog',
    label: formatPendingSubmissionComparison(revision),
  };
}

function buildPendingRevisionDiff(baseRevision, selectedRevision) {
  return [
    buildClientDiffEntry(
      'target_catalog',
      'Target katalog',
      buildCatalogReferenceLabel(baseRevision?.targetItem, baseRevision?.targetCatalogId),
      buildCatalogReferenceLabel(selectedRevision?.targetItem, selectedRevision?.targetCatalogId)
    ),
    buildClientDiffEntry(
      'duplicate_candidate',
      'Duplicate kandidát',
      buildCatalogReferenceLabel(baseRevision?.duplicateItem, baseRevision?.duplicateCatalogId),
      buildCatalogReferenceLabel(selectedRevision?.duplicateItem, selectedRevision?.duplicateCatalogId)
    ),
    ...buildClientBundleDiff(baseRevision?.payload || {}, selectedRevision?.payload || {}),
  ];
}

function buildClientBundleDiff(currentBundleLike, proposedBundleLike) {
  return [
    buildClientDiffEntry('route_name', 'Název cesty', currentBundleLike?.route?.name, proposedBundleLike?.route?.name),
    buildClientDiffEntry('route_grade', 'Obtížnost', currentBundleLike?.route?.grade, proposedBundleLike?.route?.grade),
    buildClientDiffEntry('route_type', 'Typ cesty', currentBundleLike?.route?.type, proposedBundleLike?.route?.type),
    buildClientDiffEntry(
      'route_status',
      'Stav cesty',
      currentBundleLike?.route?.route_status,
      proposedBundleLike?.route?.route_status
    ),
    buildClientDiffEntry('location', 'Lokace', buildClientLocationLabel(currentBundleLike), buildClientLocationLabel(proposedBundleLike)),
    buildClientDiffEntry('description', 'Popis', currentBundleLike?.route?.description, proposedBundleLike?.route?.description),
    buildClientDiffEntry('author_name', 'Autor cesty', currentBundleLike?.route?.author_name, proposedBundleLike?.route?.author_name),
    buildClientDiffEntry('uploaded_by', 'Nahrál do aplikace', currentBundleLike?.route?.uploaded_by_name, proposedBundleLike?.route?.uploaded_by_name),
    buildClientDiffEntry(
      'coordinates',
      'GPS souřadnice',
      buildClientCoordinateLabel(currentBundleLike?.route),
      buildClientCoordinateLabel(proposedBundleLike?.route)
    ),
  ];
}

function buildClientDiffEntry(fieldCode, label, currentValue, proposedValue) {
  const normalizedCurrent = normalizeClientComparableValue(currentValue);
  const normalizedProposed = normalizeClientComparableValue(proposedValue);
  return {
    fieldCode,
    label,
    currentValue: normalizedCurrent,
    proposedValue: normalizedProposed,
    changed: normalizedCurrent !== normalizedProposed,
  };
}

function buildClientLocationLabel(bundleLike) {
  const parts = [bundleLike?.area?.name, bundleLike?.crag?.name, bundleLike?.sector?.name].filter(
    (value) => typeof value === 'string' && value.trim()
  );
  return parts.length > 0 ? parts.join(' > ') : null;
}

function buildClientCoordinateLabel(routeLike) {
  if (
    !routeLike ||
    routeLike.latitude === null ||
    routeLike.latitude === undefined ||
    routeLike.longitude === null ||
    routeLike.longitude === undefined
  ) {
    return null;
  }
  return `${Number(routeLike.latitude).toFixed(5)}, ${Number(routeLike.longitude).toFixed(5)}`;
}

function normalizeClientComparableValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value).trim();
  return text || null;
}

function togglePendingSubmissionSelection(submissionId, selected) {
  if (!submissionId) {
    return;
  }
  if (selected) {
    state.selectedPendingSubmissionIds.add(submissionId);
  } else {
    state.selectedPendingSubmissionIds.delete(submissionId);
  }
}

function selectPendingSubmissionRevision(revisionId) {
  if (!revisionId || !state.selectedPendingSubmission) {
    return;
  }

  const revision = state.selectedPendingSubmission.revisions?.find((item) => item.id === revisionId);
  if (!revision) {
    return;
  }

  state.selectedPendingRevisionId = revision.id;
  state.selectedPendingRevisionBaseId = deriveDefaultPendingRevisionBaseId(
    state.selectedPendingSubmission,
    revision.id
  );
  renderPendingSubmissionRevisionHistory(state.selectedPendingSubmission.revisions || []);
  renderPendingSubmissionRevisionPreview(revision);
}

function applySelectedRevisionDiffToReview() {
  if (!state.selectedPendingSubmission || !state.selectedPendingRevisionId) {
    return;
  }

  const revision = state.selectedPendingSubmission.revisions?.find((item) => item.id === state.selectedPendingRevisionId);
  if (!revision) {
    return;
  }

  const previewContext = buildPendingRevisionPreviewContext(revision);
  if (previewContext.changedReviewFieldCodes.length === 0) {
    showFlash('error', 'V aktuálním compare nejsou žádná podporovaná pole pro review merge.', 'app');
    return;
  }

  renderPendingSubmissionReviewFieldOptions(
    previewContext.changedReviewFieldCodes,
    previewContext.changedReviewFieldCodes
  );
  state.pendingSubmissionReviewFieldsDirty = true;
  if (!readText(elements.pendingSubmissionFields.targetCatalogId) && revision.targetCatalogId) {
    elements.pendingSubmissionFields.targetCatalogId.value = revision.targetCatalogId;
  }
  showFlash('success', `Do review jsem propsal ${previewContext.changedReviewFieldCodes.length} polí z aktuálního compare revize.`, 'app');
}

function getSelectedPendingReviewFieldCodes() {
  return Array.from(
    elements.pendingSubmissionFields.reviewFieldOptions.querySelectorAll('input[type="checkbox"]:checked')
  ).map((input) => input.value);
}

function buildPendingSubmissionReviewPayload() {
  return {
    targetCatalogId: readText(elements.pendingSubmissionFields.targetCatalogId) || null,
    comment: readText(elements.pendingSubmissionFields.reviewComment) || null,
    fieldCodes: getSelectedPendingReviewFieldCodes(),
    outcome: readText(elements.pendingSubmissionFields.reviewOutcomeInput) || null,
  };
}

function schedulePendingSubmissionPreviewRefresh() {
  if (!state.selectedPendingSubmissionId) {
    return;
  }
  if (state.pendingSubmissionPreviewTimer) {
    window.clearTimeout(state.pendingSubmissionPreviewTimer);
  }
  state.pendingSubmissionPreviewTimer = window.setTimeout(() => {
    refreshPendingSubmissionPreview({ immediate: true });
  }, 250);
}

async function refreshPendingSubmissionPreview({ immediate = false } = {}) {
  if (!state.selectedPendingSubmissionId) {
    return;
  }

  if (state.pendingSubmissionPreviewTimer) {
    window.clearTimeout(state.pendingSubmissionPreviewTimer);
    state.pendingSubmissionPreviewTimer = null;
  }

  const submissionId = state.selectedPendingSubmissionId;
  const requestId = ++state.pendingSubmissionPreviewRequestId;
  const targetCatalogId = readText(elements.pendingSubmissionFields.targetCatalogId) || null;
  const selectedFieldCodes = getSelectedPendingReviewFieldCodes();
  const existingReviewFieldCodes = Array.isArray(state.selectedPendingSubmission?.reviewFieldCodes)
    ? state.selectedPendingSubmission.reviewFieldCodes
    : [];

  elements.pendingSubmissionFields.targetPreviewHint.textContent = immediate
    ? 'Přepočítávám diff proti zvolenému targetu…'
    : 'Načítám diff…';
  elements.pendingSubmissionFields.targetPreviewHint.className = 'hint';

  try {
    const response = await fetchJson(
      `/admin/api/pending-submissions/${encodeURIComponent(submissionId)}/preview-diff?${new URLSearchParams({
        ...(targetCatalogId ? { targetCatalogId } : {}),
        ...(selectedFieldCodes.length > 0 ? { fieldCodes: selectedFieldCodes.join(',') } : {}),
      }).toString()}`
    );
    if (requestId !== state.pendingSubmissionPreviewRequestId || state.selectedPendingSubmissionId !== submissionId) {
      return;
    }

    state.selectedPendingSubmission = {
      ...(state.selectedPendingSubmission || {}),
      ...(response.preview || {}),
    };

    renderPendingSubmissionTargetPreviewHint(state.selectedPendingSubmission);
    renderPendingSubmissionStats(state.selectedPendingSubmission);
    renderPendingSubmissionDiff(state.selectedPendingSubmission);
    renderPendingSubmissionMergePreview(state.selectedPendingSubmission);

    const selectedCodesToKeep =
      state.pendingSubmissionReviewFieldsDirty
        ? selectedFieldCodes
        : existingReviewFieldCodes.length > 0
          ? existingReviewFieldCodes
          : state.selectedPendingSubmission.suggestedReviewFieldCodes || [];
    renderPendingSubmissionReviewFieldOptions(
      selectedCodesToKeep,
      state.selectedPendingSubmission.suggestedReviewFieldCodes || []
    );
  } catch (error) {
    if (requestId !== state.pendingSubmissionPreviewRequestId || state.selectedPendingSubmissionId !== submissionId) {
      return;
    }
    elements.pendingSubmissionFields.targetPreviewHint.textContent = String(error);
    elements.pendingSubmissionFields.targetPreviewHint.className = 'hint hint-danger';
  }
}

function renderAccountStats(account) {
  const summary = account || {
    hasAuthIdentity: false,
    routes: 0,
    ascents: 0,
    sessions: 0,
    areas: 0,
    crags: 0,
    sectors: 0,
    tombstones: 0,
    verificationStatus: 'unverified',
    pendingSubmissionCount: 0,
    approvedSubmissionCount: 0,
    changesRequestedSubmissionCount: 0,
    rejectedSubmissionCount: 0,
    recommendVerification: false,
  };
  const cards = [
    ['Publisher', formatVerificationStatus(summary.verificationStatus)],
    ['Přihlášení', summary.hasAuthIdentity ? 'Ano' : 'Ne'],
    ['Pending review', summary.pendingSubmissionCount || 0],
    ['Schválené', summary.approvedSubmissionCount || 0],
    ['Vrácené k úpravě', summary.changesRequestedSubmissionCount || 0],
    ['Zamítnuté', summary.rejectedSubmissionCount || 0],
    ['Doporučení', summary.recommendVerification ? 'Ověřit účet' : 'Bez akce'],
    ['Cesty', summary.routes || 0],
    ['Výstupy', summary.ascents || 0],
    ['Sessions', summary.sessions || 0],
    ['Oblasti', summary.areas || 0],
    ['Skály', summary.crags || 0],
    ['Sektory', summary.sectors || 0],
    ['Tombstones', summary.tombstones || 0],
  ];
  elements.accountStatGrid.innerHTML = renderStatCards(cards);
}

function renderAdminUserStats(user) {
  const summary = user || {
    role: 'admin',
    activeSessionCount: 0,
    active: true,
    lastSeenAt: null,
  };
  const cards = [
    ['Role', summary.role || 'admin'],
    ['Sessiony', summary.activeSessionCount || 0],
    ['Stav', summary.active ? 'Aktivní' : 'Neaktivní'],
    ['Poslední aktivita', formatTimestamp(summary.lastSeenAt || '')],
  ];
  elements.adminUserStatGrid.innerHTML = renderStatCards(cards);
}

async function handleCatalogSave() {
  setButtonBusy(elements.catalogSaveButton, true, 'Ukládám…');

  try {
    const payload = buildCatalogPayload();
    const isEditing = Boolean(state.selectedCatalogId);
    const response = await fetchJson(
      isEditing ? `/admin/api/catalog/routes/${encodeURIComponent(state.selectedCatalogId)}` : '/admin/api/catalog/routes',
      {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );

    await refreshAll();
    if (response.item) {
      loadCatalogEntry(response.item);
    }
    showFlash('success', `Katalogová položka "${response.item?.route?.name || response.item?.id || ''}" byla uložená.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.catalogSaveButton, false, 'Uložit položku');
  }
}

async function handleCatalogDelete() {
  if (!state.selectedCatalogId) {
    return;
  }
  if (!window.confirm(`Opravdu smazat katalogovou položku "${state.selectedCatalogId}"?`)) {
    return;
  }

  setButtonBusy(elements.catalogDeleteButton, true, 'Mažu…');

  try {
    const deletedId = state.selectedCatalogId;
    await fetchJson(`/admin/api/catalog/routes/${encodeURIComponent(deletedId)}`, { method: 'DELETE' });
    createNewCatalogEntry();
    await refreshAll();
    showFlash('success', `Katalogová položka "${deletedId}" byla smazaná.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.catalogDeleteButton, false, 'Smazat položku');
  }
}

async function handlePendingSubmissionApprove() {
  if (!state.selectedPendingSubmissionId) {
    return;
  }

  setButtonBusy(elements.pendingSubmissionApproveButton, true, 'Schvaluji…');

  try {
    const submissionId = state.selectedPendingSubmissionId;
    const response = await fetchJson(
      `/admin/api/pending-submissions/${encodeURIComponent(submissionId)}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPendingSubmissionReviewPayload()),
      }
    );

    const shouldClearSelection = state.pendingSubmissionStatusFilter === 'pending';
    if (shouldClearSelection) {
      clearPendingSubmissionSelection();
    }
    await refreshAll();
    if (!shouldClearSelection && response.submission) {
      loadPendingSubmission(response.submission);
    }
    showFlash('success', `Submission "${response.submission?.id || submissionId}" byla schválená.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.pendingSubmissionApproveButton, false, 'Schválit');
  }
}

async function handlePendingSubmissionChangesRequested() {
  if (!state.selectedPendingSubmissionId) {
    return;
  }

  try {
    const payload = buildPendingSubmissionReviewPayload();
    if (!payload.comment) {
      throw new Error('Komentář moderátora je povinný.');
    }
    setButtonBusy(elements.pendingSubmissionChangesRequestedButton, true, 'Vracím…');
    const submissionId = state.selectedPendingSubmissionId;
    const response = await fetchJson(
      `/admin/api/pending-submissions/${encodeURIComponent(submissionId)}/changes-requested`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );

    const shouldClearSelection = state.pendingSubmissionStatusFilter === 'pending';
    if (shouldClearSelection) {
      clearPendingSubmissionSelection();
    }
    await refreshAll();
    if (!shouldClearSelection && response.submission) {
      loadPendingSubmission(response.submission);
    }
    showFlash('success', `Submission "${response.submission?.id || submissionId}" byla vrácená k úpravě.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.pendingSubmissionChangesRequestedButton, false, 'Vrátit k úpravě');
  }
}

async function handlePendingSubmissionReject() {
  if (!state.selectedPendingSubmissionId) {
    return;
  }

  try {
    const payload = buildPendingSubmissionReviewPayload();
    if (!payload.comment) {
      throw new Error('Komentář moderátora je povinný.');
    }
    setButtonBusy(elements.pendingSubmissionRejectButton, true, 'Zamítám…');
    const submissionId = state.selectedPendingSubmissionId;
    const response = await fetchJson(
      `/admin/api/pending-submissions/${encodeURIComponent(submissionId)}/reject`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          reason: payload.comment,
        }),
      }
    );

    const shouldClearSelection = state.pendingSubmissionStatusFilter === 'pending';
    if (shouldClearSelection) {
      clearPendingSubmissionSelection();
    }
    await refreshAll();
    if (!shouldClearSelection && response.submission) {
      loadPendingSubmission(response.submission);
    }
    showFlash('success', `Submission "${response.submission?.id || submissionId}" byla zamítnutá.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.pendingSubmissionRejectButton, false, 'Zamítnout');
  }
}

async function handlePendingSubmissionBulkApply() {
  if (state.selectedPendingSubmissionIds.size === 0) {
    showFlash('error', 'Nejdřív vyber submissiony v levé tabulce.', 'app');
    return;
  }

  const payload = buildPendingSubmissionReviewPayload();
  const action = elements.pendingSubmissionBulkAction.value || 'approve';
  if ((action === 'changes_requested' || action === 'reject') && !payload.comment) {
    showFlash('error', 'Bulk vrácení nebo zamítnutí vyžaduje komentář moderátora.', 'app');
    return;
  }

  setButtonBusy(elements.pendingSubmissionBulkApplyButton, true, 'Aplikuji…');

  try {
    const response = await fetchJson('/admin/api/pending-submissions/bulk-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionIds: Array.from(state.selectedPendingSubmissionIds),
        action,
        ...payload,
      }),
    });

    state.selectedPendingSubmissionIds.clear();
    clearPendingSubmissionSelection();
    await refreshAll();
    showFlash('success', `Bulk review dokončeno pro ${response.items?.length || 0} submissionů.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.pendingSubmissionBulkApplyButton, false, 'Aplikovat na vybrané');
  }
}

async function handleCatalogRouteReportStatusChange(nextStatus) {
  if (!state.selectedCatalogRouteReportId || !state.selectedCatalogRouteReport) {
    showFlash('error', 'Nejdřív vyber report v levé tabulce.', 'app');
    return;
  }

  const reportId = state.selectedCatalogRouteReportId;
  const resolutionNote = readText(elements.catalogRouteReportFields.resolutionNote) || null;
  const button =
    nextStatus === 'reviewing'
      ? elements.catalogRouteReportReviewingButton
      : nextStatus === 'resolved'
        ? elements.catalogRouteReportResolveButton
        : elements.catalogRouteReportRejectButton;
  const busyLabel =
    nextStatus === 'reviewing' ? 'Beru do review…' : nextStatus === 'resolved' ? 'Uzavírám…' : 'Zamítám…';

  setButtonBusy(button, true, busyLabel);

  try {
    const response = await fetchJson(`/admin/api/catalog-route-reports/${encodeURIComponent(reportId)}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: nextStatus,
        resolutionNote,
      }),
    });

    state.selectedCatalogRouteReport = response.item || null;
    state.selectedCatalogRouteReportId = response.item?.id || reportId;
    await refreshAll();
    showFlash('success', `Report "${response.item?.id || reportId}" byl aktualizovaný.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(button, false, button.dataset.defaultLabel);
  }
}

async function loadCatalogRouteReportHistory(reportId) {
  const normalizedReportId = typeof reportId === 'string' ? reportId.trim() : '';
  if (!normalizedReportId) {
    state.catalogRouteReportHistoryItems = [];
    renderCatalogRouteReportHistory([]);
    return;
  }

  const requestId = state.catalogRouteReportHistoryRequestId + 1;
  state.catalogRouteReportHistoryRequestId = requestId;

  try {
    const response = await fetchJson(
      `/admin/api/catalog-route-reports/${encodeURIComponent(normalizedReportId)}/history`
    );
    if (state.catalogRouteReportHistoryRequestId !== requestId || state.selectedCatalogRouteReportId !== normalizedReportId) {
      return;
    }
    state.catalogRouteReportHistoryItems = Array.isArray(response.items) ? response.items : [];
    renderCatalogRouteReportHistory(state.catalogRouteReportHistoryItems);
  } catch (error) {
    if (state.catalogRouteReportHistoryRequestId !== requestId || state.selectedCatalogRouteReportId !== normalizedReportId) {
      return;
    }
    state.catalogRouteReportHistoryItems = [];
    renderCatalogRouteReportHistory([], { error: `Audit historii se nepodařilo načíst. ${error.message}` });
  }
}

async function handleAccountSave() {
  setButtonBusy(elements.accountSaveButton, true, 'Ukládám…');

  try {
    const payload = buildAccountPayload();
    const response = await fetchJson(`/admin/api/accounts/${encodeURIComponent(payload.userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: payload.username,
        email: payload.email,
        verificationStatus: payload.verificationStatus,
      }),
    });

    await refreshAll();
    const savedAccount =
      state.accounts.find((item) => item.userId === payload.userId) || mapAccountResponseToSummary(response.account, payload.userId);
    loadAccount(savedAccount);
    showFlash('success', `Účet "${payload.userId}" byl uložený.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.accountSaveButton, false, 'Uložit účet');
  }
}

async function handleAccountDelete() {
  if (!state.selectedAccountId) {
    return;
  }
  if (!window.confirm(`Opravdu smazat účet "${state.selectedAccountId}" a všechna jeho sync data?`)) {
    return;
  }

  setButtonBusy(elements.accountDeleteButton, true, 'Mažu…');

  try {
    const deletedId = state.selectedAccountId;
    await fetchJson(`/admin/api/accounts/${encodeURIComponent(deletedId)}`, { method: 'DELETE' });
    createNewAccount();
    await refreshAll();
    showFlash('success', `Účet "${deletedId}" a jeho data byly smazané.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.accountDeleteButton, false, 'Smazat účet i data');
  }
}

async function handleAccountPasswordReset() {
  try {
    const payload = buildAccountPayload();
    const nextPassword = requiredText(elements.accountFields.password, 'Nové heslo');
    if (nextPassword.length < 8) {
      showFlash('error', 'Heslo musí mít alespoň 8 znaků.', 'app');
      return;
    }

    if (!window.confirm(`Opravdu nastavit nové heslo pro účet "${payload.userId}"?`)) {
      return;
    }

    setButtonBusy(elements.accountResetPasswordButton, true, 'Resetuji…');

    await fetchJson(`/admin/api/accounts/${encodeURIComponent(payload.userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: payload.username,
        email: payload.email,
        verificationStatus: payload.verificationStatus,
      }),
    });

    const response = await fetchJson(`/admin/api/accounts/${encodeURIComponent(payload.userId)}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nextPassword,
      }),
    });

    elements.accountFields.password.value = '';
    await refreshAll();
    const savedAccount =
      state.accounts.find((item) => item.userId === payload.userId) ||
      mapAccountResponseToSummary(
        {
          user_id: payload.userId,
          username: payload.username,
          email: payload.email,
          verification_status: payload.verificationStatus,
          has_auth_identity: true,
        },
        payload.userId
      );
    loadAccount(savedAccount);
    showFlash(
      'success',
      response.createdAuthIdentity
        ? `Přihlášení pro účet "${payload.userId}" bylo vytvořené a heslo nastavené.`
        : `Heslo pro účet "${payload.userId}" bylo resetované. Odhlášené sessiony: ${response.revokedSessionCount || 0}.`,
      'app'
    );
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.accountResetPasswordButton, false, elements.accountResetPasswordButton.dataset.defaultLabel);
  }
}

async function handleAdminUserSave() {
  setButtonBusy(elements.adminUserSaveButton, true, 'Ukládám…');

  try {
    const payload = buildAdminUserPayload();
    const isEditing = Boolean(state.selectedAdminUserId);
    const response = await fetchJson(
      isEditing ? `/admin/api/admin-users/${encodeURIComponent(state.selectedAdminUserId)}` : '/admin/api/admin-users',
      {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );

    await refreshAll();
    const savedUser = response.user ? state.adminUsers.find((item) => item.id === response.user.id) || response.user : null;
    if (savedUser) {
      loadAdminUser(savedUser);
    }
    showFlash('success', `Admin uživatel "${response.user?.email || ''}" byl uložený.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.adminUserSaveButton, false, 'Uložit admina');
  }
}

async function handleAdminUserDelete() {
  if (!state.selectedAdminUserId) {
    return;
  }
  if (!window.confirm(`Opravdu smazat admin uživatele "${state.selectedAdminUserId}"?`)) {
    return;
  }

  setButtonBusy(elements.adminUserDeleteButton, true, 'Mažu…');

  try {
    const deletedId = state.selectedAdminUserId;
    await fetchJson(`/admin/api/admin-users/${encodeURIComponent(deletedId)}`, { method: 'DELETE' });
    createNewAdminUser();
    await refreshAll();
    showFlash('success', `Admin uživatel "${deletedId}" byl smazaný.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.adminUserDeleteButton, false, 'Smazat admina');
  }
}

function buildCatalogPayload() {
  return {
    id: readText(elements.catalogFields.id),
    source: readText(elements.catalogFields.source),
    source_url: readText(elements.catalogFields.sourceUrl),
    area: {
      id: readText(elements.catalogFields.areaId),
      name: requiredText(elements.catalogFields.areaName, 'Název oblasti'),
      type: requiredText(elements.catalogFields.areaType, 'Typ oblasti'),
      latitude: readNumber(elements.catalogFields.areaLatitude),
      longitude: readNumber(elements.catalogFields.areaLongitude),
    },
    crag: buildOptionalLocationGroup({
      id: elements.catalogFields.cragId,
      name: elements.catalogFields.cragName,
      latitude: elements.catalogFields.cragLatitude,
      longitude: elements.catalogFields.cragLongitude,
    }),
    sector: buildOptionalLocationGroup({
      id: elements.catalogFields.sectorId,
      name: elements.catalogFields.sectorName,
      latitude: elements.catalogFields.sectorLatitude,
      longitude: elements.catalogFields.sectorLongitude,
    }),
    route: {
      id: readText(elements.catalogFields.routeId),
      name: requiredText(elements.catalogFields.routeName, 'Název trasy'),
      grade: readText(elements.catalogFields.routeGrade),
      grade_system: readText(elements.catalogFields.routeGradeSystem),
      grade_index: readInteger(elements.catalogFields.routeGradeIndex),
      type: requiredText(elements.catalogFields.routeType, 'Typ trasy'),
      rating: readInteger(elements.catalogFields.routeRating),
      description: readText(elements.catalogFields.routeDescription),
      rock_type: readText(elements.catalogFields.routeRockType),
      indoor_color: readText(elements.catalogFields.routeIndoorColor),
      author_name: readText(elements.catalogFields.routeAuthorName),
      uploaded_by_name: readText(elements.catalogFields.routeUploadedByName),
      route_date: readText(elements.catalogFields.routeDate),
      route_status: readText(elements.catalogFields.routeStatus),
      latitude: readNumber(elements.catalogFields.routeLatitude),
      longitude: readNumber(elements.catalogFields.routeLongitude),
      ascent_count: readInteger(elements.catalogFields.routeAscentCount) ?? 0,
    },
  };
}

function buildAccountPayload() {
  return {
    userId: requiredText(elements.accountFields.userId, 'User ID'),
    username: requiredText(elements.accountFields.username, 'Uživatelské jméno'),
    email: requiredText(elements.accountFields.email, 'E-mail'),
    verificationStatus: normalizeVerificationStatus(elements.accountFields.verificationStatus.value),
  };
}

function buildAdminUserPayload() {
  const isEditing = Boolean(state.selectedAdminUserId);
  const payload = {
    name: requiredText(elements.adminUserFields.name, 'Jméno'),
    email: requiredText(elements.adminUserFields.email, 'E-mail'),
    role: requiredText(elements.adminUserFields.role, 'Role'),
    active: Boolean(elements.adminUserFields.active.checked),
  };

  const password = readText(elements.adminUserFields.password);
  if (!isEditing || password) {
    payload.password = isEditing ? password : requiredText(elements.adminUserFields.password, 'Heslo');
  }

  return payload;
}

function buildOptionalLocationGroup(fields) {
  const id = readText(fields.id);
  const name = readText(fields.name);
  const latitude = readNumber(fields.latitude);
  const longitude = readNumber(fields.longitude);
  if (!id && !name && latitude === null && longitude === null) {
    return null;
  }
  return { id, name, latitude, longitude };
}

function matchesCatalogQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  const haystack = [
    item.id,
    item.source,
    item.area?.name,
    item.crag?.name,
    item.sector?.name,
    item.route?.name,
    item.route?.type,
    item.route?.grade,
    item.route?.description,
    item.route?.rock_type,
    item.route?.indoor_color,
    item.route?.author_name,
    item.route?.uploaded_by_name,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function matchesCatalogQualityFilter(item, filterValue) {
  const qualityFlags = getCatalogQualityFlags(item);

  switch (filterValue) {
    case 'problematic':
      return qualityFlags.isProblematic;
    case 'unclear':
      return qualityFlags.isUnclear;
    case 'needs_review':
      return qualityFlags.needsReview;
    case 'trusted':
      return qualityFlags.isTrusted;
    case 'all':
    default:
      return true;
  }
}

function renderCatalogRow(item) {
  const qualityMeta = buildCatalogQualityMeta(item);
  return `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(item.route?.name || item.id)}</span>
        <span class="row-subtitle">${escapeHtml(item.id)}</span>
        ${item.route?.author_name || item.route?.uploaded_by_name ? `<span class="row-subtitle">${escapeHtml(buildCatalogAuthorMeta(item))}</span>` : ''}
        ${qualityMeta.length > 0 ? `<span class="row-subtitle">${escapeHtml(qualityMeta.join(' · '))}</span>` : ''}
      </td>
      <td>
        <span class="row-title">${escapeHtml(item.sector?.name || item.crag?.name || 'Bez bližší lokace')}</span>
        <span class="row-subtitle">${escapeHtml(buildCatalogLocationMeta(item))}</span>
      </td>
      <td>${escapeHtml(item.route?.type || item.area?.type || '')}</td>
      <td>${escapeHtml(item.route?.grade || '—')}</td>
      <td>${escapeHtml(formatTimestamp(item.route?.updated_at || item.area?.updated_at || ''))}</td>
      <td>
        <div class="row-actions">
          <button class="button button-ghost" type="button" data-catalog-id="${escapeHtml(item.id)}">Upravit</button>
        </div>
      </td>
    </tr>
  `;
}

function getCatalogQualityFlags(item) {
  const quality = item.quality || {};
  const hasDescription = Boolean(item.route?.description && item.route.description.trim());
  const hasAuthor = Boolean(item.route?.author_name && item.route.author_name.trim());
  const hasUploader = Boolean(item.route?.uploaded_by_name && item.route.uploaded_by_name.trim());
  const communityValidationCount = Number(
    quality.community_validation_count ?? item.community_signals?.confirm_total ?? 0
  );
  const communityDisputeCount = Number(
    quality.community_dispute_count ?? item.community_signals?.dispute_total ?? 0
  );
  const hasCommunityConfirmation =
    Number(quality.community_confirmation_count || 0) > 0 || communityValidationCount > 0;
  const hasApprovedEdits = Number(quality.approved_edit_count || 0) > 0;
  const verifiedPublisher = quality.publisher_verification_status === 'verified';
  const lastCheckAgeDays = calculateAgeInDays(quality.last_quality_check_at || item.route?.updated_at || '');
  // Rozpor od komunity posílá záznam do kontroly bez ohledu na stáří.
  const needsReview = lastCheckAgeDays === null || lastCheckAgeDays > 365 || communityDisputeCount > 0;
  const missingContext = !hasDescription || (!hasAuthor && !hasUploader);
  const weakTrustSignals = !verifiedPublisher && !hasCommunityConfirmation && !hasApprovedEdits;
  const isProblematic = needsReview || missingContext;
  const isUnclear = weakTrustSignals || missingContext;
  const isTrusted = !needsReview && verifiedPublisher && (hasCommunityConfirmation || hasApprovedEdits) && hasDescription;

  return {
    hasDescription,
    hasAuthor,
    hasUploader,
    communityValidationCount,
    communityDisputeCount,
    hasCommunityConfirmation,
    hasApprovedEdits,
    verifiedPublisher,
    needsReview,
    isProblematic,
    isUnclear,
    isTrusted,
    lastCheckAgeDays,
  };
}

function buildCatalogQualityMeta(item) {
  const quality = item.quality || {};
  const flags = getCatalogQualityFlags(item);
  const labels = [];

  if (flags.verifiedPublisher) {
    labels.push('ověřený publisher');
  }
  if (flags.hasCommunityConfirmation) {
    labels.push(
      Number(quality.community_confirmation_count || 0) === 1
        ? '1 komunitní potvrzení'
        : `${Number(quality.community_confirmation_count || 0)} komunitní potvrzení`
    );
  } else if (flags.hasApprovedEdits) {
    labels.push(
      Number(quality.approved_edit_count || 0) === 1
        ? '1 schválená úprava'
        : `${Number(quality.approved_edit_count || 0)} schválené úpravy`
    );
  }
  if (flags.communityValidationCount > 0) {
    labels.push(`${flags.communityValidationCount}× potvrzeno komunitou`);
  }
  if (flags.communityDisputeCount > 0) {
    labels.push(`${flags.communityDisputeCount}× rozpor`);
  }
  if (!flags.hasDescription) {
    labels.push('bez popisu');
  }
  if (!flags.hasAuthor && !flags.hasUploader) {
    labels.push('chybí autor/publisher');
  }
  if (flags.needsReview) {
    labels.push('potřebuje kontrolu');
  }

  return labels;
}

function calculateAgeInDays(value) {
  if (!value) {
    return null;
  }
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }
  return Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000));
}

function matchesPendingSubmissionQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  const haystack = [
    item.id,
    item.userId,
    item.username,
    item.email,
    item.routeLocalId,
    item.routeName,
    item.routeGrade,
    item.locationLabel,
    item.submissionStatus,
    item.targetCatalogId,
    item.duplicateCatalogId,
    item.approvedCatalogId,
    item.rejectedReason,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function matchesCatalogRouteReportQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  const haystack = [
    item.id,
    item.catalogRouteId,
    item.reporterUserId,
    item.reporterUsername,
    item.reporterEmail,
    item.routeName,
    item.routeGrade,
    item.routeType,
    item.locationLabel,
    item.reasonCode,
    item.comment,
    item.status,
    item.resolutionNote,
    item.resolvedByAdminName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function groupCatalogItemsByArea(items) {
  const sorted = [...items].sort((left, right) => {
    return [
      left.area?.name || 'Bez oblasti',
      left.crag?.name || '',
      left.sector?.name || '',
      left.route?.name || left.id,
    ]
      .join('\u0000')
      .localeCompare(
        [
          right.area?.name || 'Bez oblasti',
          right.crag?.name || '',
          right.sector?.name || '',
          right.route?.name || right.id,
        ].join('\u0000'),
        'cs'
      );
  });

  return sorted.reduce((groups, item) => {
    const label = item.area?.name || 'Bez oblasti';
    const key = item.area?.id || `area-${label.toLowerCase()}`;
    const current = groups[groups.length - 1];

    if (!current || current.key !== key) {
      groups.push({ key, label, items: [item] });
      return groups;
    }

    current.items.push(item);
    return groups;
  }, []);
}

function buildCatalogAuthorMeta(item) {
  const parts = [];
  if (item.route?.author_name) {
    parts.push(`Autor: ${item.route.author_name}`);
  }
  if (item.route?.uploaded_by_name) {
    parts.push(`Nahrál: ${item.route.uploaded_by_name}`);
  }
  return parts.join(' · ');
}

function buildCatalogLocationMeta(item) {
  const parts = [item.crag?.name, item.sector?.name].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(' · ');
  }
  return item.route?.type || item.area?.type || '';
}

function matchesAccountQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return [item.userId, item.username, item.email, item.verificationStatus]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

function matchesAdminUserQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return [item.name, item.email, item.role].filter(Boolean).join(' ').toLowerCase().includes(needle);
}

function formatCatalogRouteReportReason(value) {
  if (value === 'incorrect') {
    return 'Chybné údaje';
  }
  if (value === 'unsafe') {
    return 'Nevhodné / nebezpečné';
  }
  if (value === 'duplicate') {
    return 'Duplicitní cesta';
  }
  if (value === 'closed') {
    return 'Zavřené / retired';
  }
  if (value === 'other') {
    return 'Jiný problém';
  }
  return value || 'Neznámý důvod';
}

function formatCatalogRouteReportStatus(value) {
  if (value === 'reviewing') {
    return 'V review';
  }
  if (value === 'resolved') {
    return 'Vyřešeno';
  }
  if (value === 'rejected') {
    return 'Zamítnuto';
  }
  return 'Open';
}

function formatCatalogRouteReportHistoryAction(item) {
  if (item?.action === 'created') {
    return 'Report vytvořen';
  }
  if (item?.action === 'status_changed') {
    return 'Změna statusu';
  }
  return item?.action || 'Audit událost';
}

function formatCatalogRouteReportHistoryTransition(item) {
  if (item?.action === 'created') {
    return `nový report -> ${formatCatalogRouteReportStatus(item?.toStatus)}`;
  }
  const fromStatus = formatCatalogRouteReportStatus(item?.fromStatus);
  const toStatus = formatCatalogRouteReportStatus(item?.toStatus);
  return item?.fromStatus ? `${fromStatus} -> ${toStatus}` : toStatus;
}

function formatCatalogRouteReportHistoryActor(item) {
  if (item?.actorAdminName) {
    return `${item.actorAdminName} (admin)`;
  }
  if (item?.actorUsername && item?.actorEmail) {
    return `${item.actorUsername} <${item.actorEmail}>`;
  }
  if (item?.actorUsername) {
    return item.actorUsername;
  }
  if (item?.actorUserId) {
    return item.actorUserId;
  }
  return '—';
}

function showLoggedOutState() {
  state.session = null;
  state.summary = null;
  state.accounts = [];
  state.catalogItems = [];
  state.catalogRouteReports = [];
  state.catalogRouteReportHistoryItems = [];
  state.adminUsers = [];
  state.pendingSubmissions = [];
  state.activeTab = 'catalog';
  state.moderatorNotifications = [];
  state.moderatorNotificationUnreadCount = 0;
  state.moderatorNotificationPreferences = null;
  stopModeratorNotificationPolling();
  elements.authShell.hidden = false;
  elements.appShell.hidden = true;
  elements.authUserBadge.textContent = 'Nepřihlášen';
  elements.loginEmail.focus();
}

function showLoggedInState() {
  elements.authShell.hidden = true;
  elements.appShell.hidden = false;
  elements.authUserBadge.textContent = `${state.session?.user?.name || ''} · ${state.session?.user?.role || ''}`;
  hideFlash('auth');
}

function clearAuth() {
  state.token = '';
  state.session = null;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

function setConnectionStatus(kind, text) {
  elements.connectionBadge.textContent = text;
  elements.connectionBadge.className = 'badge';
  if (kind === 'success') {
    elements.connectionBadge.classList.add('badge-success');
    return;
  }
  if (kind === 'error') {
    elements.connectionBadge.classList.add('badge-danger');
    return;
  }
  elements.connectionBadge.classList.add('badge-muted');
}

function showFlash(kind, message, target = 'app') {
  const element = target === 'auth' ? elements.authFlashMessage : elements.flashMessage;
  element.hidden = false;
  element.textContent = message;
  element.className = `flash-message ${kind === 'error' ? 'is-error' : 'is-success'}`;
}

function hideFlash(target = 'app') {
  const element = target === 'auth' ? elements.authFlashMessage : elements.flashMessage;
  element.hidden = true;
  element.textContent = '';
}

function setButtonBusy(button, isBusy, busyLabel) {
  if (!button.dataset.defaultLabel) {
    button.dataset.defaultLabel = button.textContent;
  }
  button.disabled = isBusy;
  button.textContent = isBusy ? busyLabel : button.dataset.defaultLabel;
}

async function fetchJson(url, options = {}, { skipAuth = false } = {}) {
  const headers = new Headers(options.headers || {});
  if (!skipAuth && state.token) {
    headers.set('Authorization', `Bearer ${state.token}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};

  if (!response.ok) {
    if (response.status === 401 && !skipAuth) {
      clearAuth();
      showLoggedOutState();
    }
    throw new Error(payload.message || `HTTP ${response.status}`);
  }

  return payload;
}

function renderStatCards(cards) {
  return cards.map(([label, value]) => `
    <article class="mini-stat">
      <p class="mini-stat-label">${escapeHtml(String(label))}</p>
      <p class="mini-stat-value">${escapeHtml(String(value))}</p>
    </article>
  `).join('');
}

function emptyStateRow(colspan, text) {
  return `
    <tr>
      <td colspan="${colspan}">
        <div class="empty-state">${escapeHtml(text)}</div>
      </td>
    </tr>
  `;
}

function requiredText(input, label) {
  const value = readText(input);
  if (!value) {
    throw new Error(`${label} je povinné pole.`);
  }
  return value;
}

function readText(input) {
  return input.value.trim();
}

function readNumber(input) {
  const value = input.value.trim();
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Pole "${input.id}" musí být číslo.`);
  }
  return parsed;
}

function readInteger(input) {
  const value = input.value.trim();
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error(`Pole "${input.id}" musí být celé číslo.`);
  }
  return parsed;
}

function toInputNumber(value) {
  return value === null || value === undefined ? '' : String(value);
}

function toInputDate(value) {
  if (!value) {
    return '';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value).slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

function formatTimestamp(value) {
  if (!value) {
    return '—';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleString('cs-CZ');
}

function formatVerificationStatus(value) {
  return normalizeVerificationStatus(value) === 'verified' ? 'Verified' : 'Unverified';
}

function normalizeVerificationStatus(value) {
  return value === 'verified' ? 'verified' : 'unverified';
}

function formatSubmissionStatus(value) {
  if (value === 'approved') {
    return 'Approved';
  }
  if (value === 'changes_requested') {
    return 'Changes requested';
  }
  if (value === 'rejected') {
    return 'Rejected';
  }
  return 'Pending';
}

function formatSubmissionStatusFromAction(value) {
  if (value === 'approve') {
    return 'Schváleno';
  }
  if (value === 'changes_requested') {
    return 'Vráceno k úpravě';
  }
  if (value === 'reject') {
    return 'Zamítnuto';
  }
  return value || 'Review';
}

function formatSubmissionOutcome(value) {
  if (value === 'approved') {
    return 'Approved';
  }
  if (value === 'merged_into_existing') {
    return 'Merged into existing';
  }
  if (value === 'changes_requested') {
    return 'Changes requested';
  }
  if (value === 'duplicate_confirmed') {
    return 'Duplicate confirmed';
  }
  if (value === 'rejected_invalid') {
    return 'Rejected as invalid';
  }
  if (value === 'rejected') {
    return 'Rejected';
  }
  return '';
}

function formatReviewFieldList(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return '—';
  }
  return value
    .map((item) => REVIEW_FIELD_LABELS[item] || item)
    .join(', ');
}

function buildSubmissionUserLabel(submission) {
  const parts = [];
  if (submission.username) {
    parts.push(submission.username);
  }
  if (submission.email) {
    parts.push(`<${submission.email}>`);
  } else if (submission.userId && !submission.username) {
    parts.push(submission.userId);
  }
  return parts.join(' ').trim() || submission.userId || '—';
}

function buildCatalogReferenceLabel(item, fallbackId) {
  if (item?.route?.name) {
    return fallbackId ? `${item.route.name} (${fallbackId})` : item.route.name;
  }
  return fallbackId || '—';
}

function buildPendingSubmissionDuplicateLabel(submission) {
  if (!submission) {
    return '—';
  }

  const reference = buildCatalogReferenceLabel(submission.duplicateItem, submission.duplicateCatalogId);
  const matchSummary = formatDuplicateMatchSummary(submission.duplicateMatch);
  return matchSummary && reference !== '—' ? `${reference} · ${matchSummary}` : reference;
}

function formatPendingSubmissionComparison(submission) {
  if (!submission) {
    return '—';
  }

  const reference = buildCatalogReferenceLabel(submission.comparisonItem, submission.comparisonCatalogId);
  if (submission.comparisonMode === 'target_catalog') {
    return `Target katalog: ${reference}`;
  }
  if (submission.comparisonMode === 'duplicate_candidate') {
    const matchSummary = formatDuplicateMatchSummary(submission.duplicateMatch);
    return `Duplicate kandidát: ${matchSummary ? `${reference} · ${matchSummary}` : reference}`;
  }
  if (submission.comparisonMode === 'approved_catalog') {
    return `Poslední schválená verze: ${reference}`;
  }
  return 'Nová veřejná trasa';
}

function formatDuplicateMatchSummary(match) {
  if (!match || typeof match !== 'object') {
    return '';
  }

  const parts = [];
  const confidenceLabel =
    match.confidence === 'high'
      ? 'vysoká shoda'
      : match.confidence === 'medium'
        ? 'střední shoda'
        : match.confidence === 'low'
          ? 'nižší shoda'
          : '';
  if (confidenceLabel) {
    parts.push(confidenceLabel);
  }
  if (typeof match.similarityScore === 'number') {
    parts.push(`score ${Math.round(match.similarityScore)}`);
  }
  return parts.join(' · ');
}

function buildRevisionLocationLabel(revision) {
  const parts = [
    revision?.payload?.area?.name,
    revision?.payload?.crag?.name,
    revision?.payload?.sector?.name,
  ].filter(Boolean);
  return parts.join(' > ') || 'Bez bližší lokace';
}

function buildAccountSubmissionSummary(account) {
  const parts = [
    formatVerificationStatus(account.verificationStatus),
    `${account.pendingSubmissionCount || 0} pending`,
    `${account.approvedSubmissionCount || 0} approved`,
    `${account.changesRequestedSubmissionCount || 0} changes requested`,
    `${account.rejectedSubmissionCount || 0} rejected`,
  ];
  if (account.recommendVerification) {
    parts.push('doporučeno ověřit');
  }
  return parts.join(' · ');
}

function mapAccountResponseToSummary(account, fallbackUserId) {
  return {
    userId: account?.user_id || fallbackUserId,
    username: account?.username || '',
    email: account?.email || '',
    hasAuthIdentity: Boolean(account?.has_auth_identity || account?.hasAuthIdentity),
    verificationStatus: normalizeVerificationStatus(account?.verification_status),
    verifiedAt: account?.verified_at || null,
    verifiedByAdminId: account?.verified_by_admin_id || null,
    pendingSubmissionCount: 0,
    approvedSubmissionCount: 0,
    changesRequestedSubmissionCount: 0,
    rejectedSubmissionCount: 0,
    recommendVerification: false,
    routes: 0,
    ascents: 0,
    sessions: 0,
    areas: 0,
    crags: 0,
    sectors: 0,
    tombstones: 0,
    latestActivityAt: null,
  };
}

function parseRoleList(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return [];
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function isRoleAllowed(role, allowedRoles) {
  if (!allowedRoles || allowedRoles.length === 0) {
    return true;
  }
  return allowedRoles.includes(role);
}

function getVisibleTabNames() {
  return elements.tabButtons.filter((button) => !button.hidden).map((button) => button.dataset.tab);
}

function canCurrentUserReviewSubmissions() {
  const role = state.session?.user?.role || '';
  return role === 'admin' || role === 'moderator';
}

const FEEDBACK_KIND_LABELS = {
  bug: 'Chyba',
  idea: 'Nápad',
  other: 'Jiné',
};

const FEEDBACK_STATUS_LABELS = {
  new: 'Nové',
  triaged: 'Rozpracované',
  resolved: 'Vyřešené',
  rejected: 'Zamítnuté',
};

function formatFeedbackKind(kind) {
  return FEEDBACK_KIND_LABELS[kind] || kind || '—';
}

function formatFeedbackStatus(status) {
  return FEEDBACK_STATUS_LABELS[status] || status || '—';
}

function matchesFeedbackQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return [
    item.id,
    item.message,
    item.username,
    item.userId,
    item.contactEmail,
    item.appVersion,
    item.platform,
    item.deviceModel,
  ]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(needle));
}

function renderFeedbackTable() {
  if (!canCurrentUserReviewCatalogRouteReports()) {
    elements.feedbackTableBody.innerHTML = emptyStateRow(
      7,
      'Pro zpětnou vazbu je potřeba role admin nebo moderator.'
    );
    return;
  }

  const items = state.feedbackItems.filter((item) => matchesFeedbackQuery(item, state.feedbackQuery));
  if (items.length === 0) {
    elements.feedbackTableBody.innerHTML = emptyStateRow(7, 'Žádné hlášení neodpovídá filtru.');
    return;
  }

  elements.feedbackTableBody.innerHTML = items
    .map(
      (item) => `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(truncateText(item.message, 70))}</span>
        <span class="row-subtitle">${escapeHtml(item.adminNote || 'Bez poznámky')}</span>
      </td>
      <td>${escapeHtml(formatFeedbackKind(item.kind))}</td>
      <td>
        <span class="row-title">${escapeHtml(item.username || item.userId || 'Anonymně')}</span>
        <span class="row-subtitle">${escapeHtml(item.contactEmail || 'Bez kontaktu')}</span>
      </td>
      <td>
        <span class="row-title">${escapeHtml(item.appVersion || '—')}</span>
        <span class="row-subtitle">${escapeHtml(item.platform || '—')}</span>
      </td>
      <td>${escapeHtml(formatFeedbackStatus(item.status))}</td>
      <td>${escapeHtml(formatTimestamp(item.createdAt || ''))}</td>
      <td>
        <div class="row-actions">
          <button class="button button-ghost" type="button" data-feedback-id="${escapeHtml(item.id)}">Detail</button>
        </div>
      </td>
    </tr>
  `
    )
    .join('');
}

function truncateText(value, maxLength) {
  const normalized = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (normalized.length <= maxLength) {
    return normalized || '—';
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function clearFeedbackSelection() {
  state.selectedFeedbackId = null;
  elements.feedbackEditorTitle.textContent = 'Vyber hlášení';
  Object.values(elements.feedbackFields).forEach((field) => {
    field.value = '';
  });
  elements.feedbackTriageButton.disabled = true;
  elements.feedbackResolveButton.disabled = true;
  elements.feedbackRejectButton.disabled = true;
}

function loadFeedback(item, options = {}) {
  state.selectedFeedbackId = item.id;
  elements.feedbackEditorTitle.textContent = `${formatFeedbackKind(item.kind)}: ${truncateText(item.message, 40)}`;
  elements.feedbackFields.message.value = item.message || '';
  elements.feedbackFields.kind.value = formatFeedbackKind(item.kind);
  elements.feedbackFields.status.value = formatFeedbackStatus(item.status);
  elements.feedbackFields.user.value = item.username || item.userId || 'Anonymně';
  elements.feedbackFields.contact.value = item.contactEmail || 'Bez kontaktu';
  elements.feedbackFields.appVersion.value = item.appVersion || '—';
  elements.feedbackFields.platform.value = item.platform || '—';
  elements.feedbackFields.osVersion.value = item.osVersion || '—';
  elements.feedbackFields.device.value = item.deviceModel || '—';
  elements.feedbackFields.createdAt.value = formatTimestamp(item.createdAt || '');
  elements.feedbackFields.resolvedAt.value = item.resolvedAt
    ? `${formatTimestamp(item.resolvedAt)}${item.resolvedByAdminName ? ` · ${item.resolvedByAdminName}` : ''}`
    : '—';
  elements.feedbackFields.adminNote.value = item.adminNote || '';

  elements.feedbackTriageButton.disabled = item.status === 'triaged';
  elements.feedbackResolveButton.disabled = item.status === 'resolved';
  elements.feedbackRejectButton.disabled = item.status === 'rejected';

  if (!options.silent) {
    switchTab('feedback');
  }
}

async function handleFeedbackStatusChange(status) {
  if (!state.selectedFeedbackId) {
    return;
  }

  try {
    const response = await fetchJson(
      `/admin/api/feedback/${encodeURIComponent(state.selectedFeedbackId)}/status`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          adminNote: elements.feedbackFields.adminNote.value || '',
        }),
      }
    );

    showFlash('success', `Hlášení je ve stavu „${formatFeedbackStatus(status)}".`, 'app');
    await refreshAll();
    if (response.item) {
      loadFeedback(response.item, { silent: true });
    }
  } catch (error) {
    showFlash('error', String(error), 'app');
  }
}

function canCurrentUserReviewCatalogRouteReports() {
  const role = state.session?.user?.role || '';
  return role === 'admin' || role === 'moderator';
}

async function resolveRequestMap(requestMap) {
  const entries = Object.entries(requestMap);
  const values = await Promise.all(entries.map(([, request]) => request));
  return Object.fromEntries(entries.map(([key], index) => [key, values[index]]));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
