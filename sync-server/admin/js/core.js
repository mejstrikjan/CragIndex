import { elements } from './elements.js';
/**
 * Jádro administrace.
 *
 * Stav, HTTP vrstva, hlášky a formátovače - tedy to, co používají všechny
 * agendy. Dřív to bylo rozpuštěné v jednom souboru o 3 900 řádcích, takže
 * nešlo poznat, co je sdílené a co patří jedné obrazovce.
 *
 * Pravidlo: jádro nesmí volat nic z agend ani ze shellu. Co potřebuje ven,
 * si nechá zaregistrovat (viz setUnauthorizedHandler).
 */

/** Co udělat, když server odmítne token. Registruje entry point. */
let unauthorizedHandler = () => {};

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export const TOKEN_STORAGE_KEY = 'climbapp-sync-admin-token';
export const REVIEW_FIELD_LABELS = {
  route_name: 'Název cesty',
  route_grade: 'Obtížnost',
  route_type: 'Typ cesty',
  route_status: 'Stav cesty',
  location: 'Poloha',
  description: 'Popis',
  author_name: 'Autor cesty',
  uploaded_by: 'Nahrál do aplikace',
  coordinates: 'GPS souřadnice',
};
export const REVIEW_FIELD_CODE_SET = new Set(Object.keys(REVIEW_FIELD_LABELS));

export const state = {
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
  catalogPage: 0,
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


export function clearAuth() {
  state.token = '';
  state.session = null;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function setConnectionStatus(kind, text) {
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

export function showFlash(kind, message, target = 'app') {
  const element = target === 'auth' ? elements.authFlashMessage : elements.flashMessage;
  element.hidden = false;
  element.textContent = message;
  element.className = `flash-message ${kind === 'error' ? 'is-error' : 'is-success'}`;
}

export function hideFlash(target = 'app') {
  const element = target === 'auth' ? elements.authFlashMessage : elements.flashMessage;
  element.hidden = true;
  element.textContent = '';
}

export function setButtonBusy(button, isBusy, busyLabel) {
  if (!button.dataset.defaultLabel) {
    button.dataset.defaultLabel = button.textContent;
  }
  button.disabled = isBusy;
  button.textContent = isBusy ? busyLabel : button.dataset.defaultLabel;
}

export async function fetchJson(url, options = {}, { skipAuth = false } = {}) {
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
      // Jádro nesmí volat shell přímo, jinak by moduly tvořily kruh.
      // Obrazovku odhlášení si zaregistruje entry point.
      unauthorizedHandler();
    }
    throw new Error(payload.message || `HTTP ${response.status}`);
  }

  return payload;
}

export function renderStatCards(cards) {
  return cards.map(([label, value]) => `
    <article class="mini-stat">
      <p class="mini-stat-label">${escapeHtml(String(label))}</p>
      <p class="mini-stat-value">${escapeHtml(String(value))}</p>
    </article>
  `).join('');
}

export function emptyStateRow(colspan, text) {
  return `
    <tr>
      <td colspan="${colspan}">
        <div class="empty-state">${escapeHtml(text)}</div>
      </td>
    </tr>
  `;
}

export function requiredText(input, label) {
  const value = readText(input);
  if (!value) {
    throw new Error(`${label} je povinné pole.`);
  }
  return value;
}

export function readText(input) {
  return input.value.trim();
}

export function readNumber(input) {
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

export function readInteger(input) {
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

export function toInputNumber(value) {
  return value === null || value === undefined ? '' : String(value);
}

export function toInputDate(value) {
  if (!value) {
    return '';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value).slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

export function formatTimestamp(value) {
  if (!value) {
    return '—';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleString('cs-CZ');
}

export function formatVerificationStatus(value) {
  return normalizeVerificationStatus(value) === 'verified' ? 'Ověřený' : 'Neověřený';
}

const ROLE_LABELS = { admin: 'správce', moderator: 'moderátor', editor: 'editor' };

export function formatRole(role) {
  return ROLE_LABELS[role] || role || '';
}

export function normalizeVerificationStatus(value) {
  return value === 'verified' ? 'verified' : 'unverified';
}


export function parseRoleList(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return [];
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function isRoleAllowed(role, allowedRoles) {
  if (!allowedRoles || allowedRoles.length === 0) {
    return true;
  }
  return allowedRoles.includes(role);
}

export function getVisibleTabNames() {
  return elements.tabButtons.filter((button) => !button.hidden).map((button) => button.dataset.tab);
}

export function canCurrentUserReviewSubmissions() {
  const role = state.session?.user?.role || '';
  return role === 'admin' || role === 'moderator';
}


export async function resolveRequestMap(requestMap) {
  const entries = Object.entries(requestMap);
  const values = await Promise.all(entries.map(([, request]) => request));
  return Object.fromEntries(entries.map(([key], index) => [key, values[index]]));
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

