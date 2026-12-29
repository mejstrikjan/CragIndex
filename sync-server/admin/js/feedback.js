import {
  refreshAll,
  switchTab,
  writeLocationState,
} from '../app.js';
import {
  emptyStateRow,
  escapeHtml,
  fetchJson,
  formatTimestamp,
  showFlash,
  state,
} from './core.js';
import {
  canCurrentUserReviewCatalogRouteReports,
} from './reports.js';
import { elements } from './elements.js';

/**
 * Zpětná vazba z aplikace.
 *
 * Fronta nahlášených chyb a nápadů: nové, zatříděné, vyřešené, zamítnuté.
 */


export const FEEDBACK_KIND_LABELS = {
  bug: 'Chyba',
  idea: 'Nápad',
  other: 'Jiné',
};

export const FEEDBACK_STATUS_LABELS = {
  new: 'Nové',
  triaged: 'Rozpracované',
  resolved: 'Vyřešené',
  rejected: 'Zamítnuté',
};

export function formatFeedbackKind(kind) {
  return FEEDBACK_KIND_LABELS[kind] || kind || '—';
}

export function formatFeedbackStatus(status) {
  return FEEDBACK_STATUS_LABELS[status] || status || '—';
}

export function matchesFeedbackQuery(item, query) {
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

export function renderFeedbackTable() {
  if (!canCurrentUserReviewCatalogRouteReports()) {
    elements.feedbackTableBody.innerHTML = emptyStateRow(
      7,
      'Pro zpětnou vazbu je potřeba role správce nebo moderátor.'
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

export function truncateText(value, maxLength) {
  const normalized = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (normalized.length <= maxLength) {
    return normalized || '—';
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

export function clearFeedbackSelection() {
  state.selectedFeedbackId = null;
  elements.feedbackEditorTitle.textContent = 'Vyber hlášení';
  Object.values(elements.feedbackFields).forEach((field) => {
    field.value = '';
  });
  elements.feedbackTriageButton.disabled = true;
  elements.feedbackResolveButton.disabled = true;
  elements.feedbackRejectButton.disabled = true;
}

export function loadFeedback(item, options = {}) {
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
  writeLocationState();
}

export async function handleFeedbackStatusChange(status) {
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
