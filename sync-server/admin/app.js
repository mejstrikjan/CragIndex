import { elements } from './js/elements.js';
import {
  createNewAccount,
  handleAccountDelete,
  handleAccountGrantAdmin,
  handleAccountPasswordReset,
  handleAccountSave,
  loadAccount,
  renderAccountTable,
} from './js/accounts.js';
import {
  createNewAdminUser,
  handleAdminUserDelete,
  handleAdminUserSave,
  loadAdminUser,
  renderAdminUserTable,
} from './js/adminUsers.js';
import {
  createNewCatalogEntry,
  handleCatalogDelete,
  handleCatalogHistoryBaseChange,
  handleCatalogHistoryVersionChange,
  handleCatalogSave,
  loadCatalogEntry,
  renderCatalogTable,
} from './js/catalog.js';
import {
  REVIEW_FIELD_CODE_SET,
  REVIEW_FIELD_LABELS,
  TOKEN_STORAGE_KEY,
  canCurrentUserReviewSubmissions,
  clearAuth,
  emptyStateRow,
  escapeHtml,
  fetchJson,
  formatTimestamp,
  formatVerificationStatus,
  getVisibleTabNames,
  hideFlash,
  isRoleAllowed,
  normalizeVerificationStatus,
  parseRoleList,
  readInteger,
  readNumber,
  readText,
  renderStatCards,
  requiredText,
  resolveRequestMap,
  setButtonBusy,
  setConnectionStatus,
  setUnauthorizedHandler,
  showFlash,
  state,
  toInputDate,
  toInputNumber,
} from './js/core.js';
import {
  clearFeedbackSelection,
  handleFeedbackStatusChange,
  loadFeedback,
  renderFeedbackTable,
} from './js/feedback.js';
import {
  loadModeratorNotifications,
  markAllModeratorNotificationsRead,
  markModeratorNotificationRead,
  renderModeratorNotifications,
  runEmailQueueNow,
  runModeratorDigestNow,
  runNotificationRetentionNow,
  saveModeratorNotificationFrequency,
  startModeratorNotificationPolling,
  stopModeratorNotificationPolling,
} from './js/inbox.js';
import {
  clearCatalogRouteReportSelection,
  handleCatalogRouteReportStatusChange,
  loadCatalogRouteReport,
  renderCatalogRouteReportTable,
} from './js/reports.js';
import {
  loadPublisherReputations,
  renderPublisherReputations,
  verifyPublisher,
} from './js/reputation.js';
import {
  applySelectedRevisionDiffToReview,
  clearPendingSubmissionSelection,
  handlePendingSubmissionApprove,
  handlePendingSubmissionBulkApply,
  handlePendingSubmissionChangesRequested,
  handlePendingSubmissionReject,
  loadPendingSubmission,
  refreshPendingSubmissionPreview,
  renderPendingSubmissionRevisionPreview,
  renderPendingSubmissionTable,
  schedulePendingSubmissionPreviewRefresh,
  selectPendingSubmissionRevision,
  togglePendingSubmissionSelection,
} from './js/submissions.js';



document.addEventListener('DOMContentLoaded', () => {
  setUnauthorizedHandler(showLoggedOutState);
  cacheElements();
  bindEvents();
  createNewCatalogEntry();
  createNewAccount();
  createNewAdminUser();
  clearCatalogRouteReportSelection();
  clearFeedbackSelection();
  clearPendingSubmissionSelection();
  applyLocationState();
  hydrateSession();
  void setupGoogleSignIn();

  // Tlačítko zpět v prohlížeči vrací o krok v administraci, ne pryč z ní.
  window.addEventListener('hashchange', () => {
    applyLocationState();
    restoreSelectionAfterRefresh();
  });
});

const ROLE_LABELS = { admin: 'správce', moderator: 'moderátor', editor: 'editor' };
function cacheElements() {
  elements.authShell = document.getElementById('auth-shell');
  elements.appShell = document.getElementById('app-shell');
  elements.authFlashMessage = document.getElementById('auth-flash-message');
  elements.flashMessage = document.getElementById('flash-message');
  elements.loginForm = document.getElementById('login-form');
  elements.accountAdminState = document.getElementById('account-admin-state');
  elements.accountAdminRole = document.getElementById('account-admin-role');
  elements.accountGrantAdminButton = document.getElementById('account-grant-admin-button');
  elements.accountAdminPassword = document.getElementById('account-admin-password');
  elements.loginButton = document.getElementById('login-button');
  elements.googleSignInBlock = document.getElementById('google-signin-block');
  elements.googleSignInButton = document.getElementById('google-signin-button');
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
  elements.catalogTableScroll = document.getElementById('catalog-table-scroll');
  elements.catalogPager = document.getElementById('catalog-pager');
  elements.catalogPagerInfo = document.getElementById('catalog-pager-info');
  elements.catalogPagerPrev = document.getElementById('catalog-pager-prev');
  elements.catalogPagerNext = document.getElementById('catalog-pager-next');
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
  elements.accountGrantAdminButton.addEventListener('click', () => handleAccountGrantAdmin());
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
    state.catalogPage = 0;
    renderCatalogTable();
  });
  elements.catalogQualityFilter.addEventListener('change', (event) => {
    state.catalogQualityFilter = event.target.value || 'all';
    state.catalogPage = 0;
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
  elements.catalogPagerPrev.addEventListener('click', () => {
    state.catalogPage = Math.max(0, state.catalogPage - 1);
    renderCatalogTable();
    elements.catalogTableScroll.scrollTop = 0;
  });
  elements.catalogPagerNext.addEventListener('click', () => {
    state.catalogPage += 1;
    renderCatalogTable();
    elements.catalogTableScroll.scrollTop = 0;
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

  setConnectionStatus('loading', 'Ověřuji přihlášení…');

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

/**
 * Přihlášení Googlem.
 *
 * Používá Google Identity Services: skript vykreslí vlastní tlačítko a po
 * výběru účtu zavolá `callback` s ID tokenem. Ten se pošle na server, který
 * ověří podpis a vydá admin session - stejnou, jakou dává heslo.
 *
 * Nenačítáme to natvrdo v HTML: dokud server Google neumí nebo nezná client
 * ID, nemá smysl tahat cizí skript a mást prázdným tlačítkem.
 */
async function setupGoogleSignIn() {
  let config;
  try {
    config = await fetchJson('/auth/providers', {}, { skipAuth: true });
  } catch (error) {
    console.warn('[admin] nepodařilo se zjistit způsoby přihlášení', error);
    return;
  }

  const clientId = config?.googleClientId || '';
  if (!config?.providers?.google || !clientId) {
    return;
  }

  try {
    await loadGoogleIdentityScript();
  } catch (error) {
    console.warn('[admin] Google Identity Services se nenačetly', error);
    return;
  }

  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: (credentialResponse) => {
      void submitGoogleCredential(credentialResponse?.credential || '');
    },
  });
  window.google.accounts.id.renderButton(elements.googleSignInButton, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    locale: 'cs',
  });
  elements.googleSignInBlock.hidden = false;
}

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://accounts.google.com/gsi/client';
    tag.async = true;
    tag.onload = resolve;
    tag.onerror = () => reject(new Error('Skript Google se nepodařilo načíst.'));
    document.head.appendChild(tag);
  });
}

async function submitGoogleCredential(idToken) {
  if (!idToken) {
    showFlash('error', 'Google nevrátil přihlašovací token.', 'auth');
    return;
  }

  hideFlash('auth');
  try {
    const response = await fetchJson(
      '/admin/api/auth/google',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
      { skipAuth: true }
    );

    state.token = response.session?.token || '';
    state.session = response.session || null;
    window.localStorage.setItem(TOKEN_STORAGE_KEY, state.token);
    showLoggedInState();
    await refreshAll();
    showFlash('success', 'Přihlášení proběhlo.', 'app');
  } catch (error) {
    showFlash('error', String(error), 'auth');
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

export async function refreshAll() {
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

function restoreSelectionAfterRefresh() {
  // Adresa se po obnove dat srovná s tím, co je opravdu vybrané.
  setTimeout(writeLocationState, 0);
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

/**
 * Nastaví záložku a výběr podle adresy.
 *
 * Výběr se jen zapíše do stavu; vybrat ho umí `restoreSelectionAfterRefresh`,
 * který běží po načtení dat - v tu chvíli teprve existuje seznam, ve kterém
 * se dá záznam najít.
 */
export function applyLocationState() {
  const target = readLocationState();
  if (!target?.tab) {
    return;
  }

  switchTab(target.tab);
  if (!target.id) {
    return;
  }

  switch (target.tab) {
    case 'catalog': state.selectedCatalogId = target.id; break;
    case 'pending-submissions': state.selectedPendingSubmissionId = target.id; break;
    case 'catalog-route-reports': state.selectedCatalogRouteReportId = target.id; break;
    case 'feedback': state.selectedFeedbackId = target.id; break;
    case 'accounts': state.selectedAccountId = target.id; break;
    case 'admin-users': state.selectedAdminUserId = target.id; break;
    default: break;
  }
}

export function switchTab(tabName) {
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
  applySummaryVisibility(nextTab);
  writeLocationState();
}

/**
 * Souhrnné karty patřící k aktivní záložce.
 *
 * Karta bez `data-summary-tabs` je společná a zůstává vidět vždycky.
 */
function applySummaryVisibility(tabName) {
  document.querySelectorAll('[data-summary-tabs]').forEach((card) => {
    const tabs = (card.dataset.summaryTabs || '').split(',').map((value) => value.trim());
    card.hidden = tabs.length > 0 && !tabs.includes(tabName);
  });
}

/**
 * Stav v adrese: záložka a vybraný záznam.
 *
 * Bez toho nešlo poslat kolegovi odkaz na konkrétní návrh a tlačítko zpět
 * v prohlížeči zavřelo celou administraci místo návratu o krok.
 */
export function writeLocationState() {
  const selected = selectedIdForTab(state.activeTab);
  const next = selected
    ? `#${state.activeTab}/${encodeURIComponent(selected)}`
    : `#${state.activeTab}`;
  if (window.location.hash !== next) {
    window.history.replaceState(null, '', next);
  }
}

function selectedIdForTab(tabName) {
  switch (tabName) {
    case 'catalog': return state.selectedCatalogId;
    case 'pending-submissions': return state.selectedPendingSubmissionId;
    case 'catalog-route-reports': return state.selectedCatalogRouteReportId;
    case 'feedback': return state.selectedFeedbackId;
    case 'accounts': return state.selectedAccountId;
    case 'admin-users': return state.selectedAdminUserId;
    default: return null;
  }
}

/** Přečte záložku a vybraný záznam z adresy. Vrací `null`, když tam nic není. */
export function readLocationState() {
  const raw = (window.location.hash || '').replace(/^#/, '');
  if (!raw) {
    return null;
  }
  const [tab, id] = raw.split('/');
  return { tab, id: id ? decodeURIComponent(id) : null };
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
  elements.authUserBadge.textContent = `${state.session?.user?.name || ''} · ${ROLE_LABELS[state.session?.user?.role] || state.session?.user?.role || ''}`;
  hideFlash('auth');
}

