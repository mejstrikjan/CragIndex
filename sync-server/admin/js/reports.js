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
  readText,
  setButtonBusy,
  showFlash,
  state,
} from './core.js';
import { elements } from './elements.js';

/**
 * Reporty veřejných cest.
 *
 * Nahlášené chyby v katalogu a posun stavu otevřeno -> řeší se -> vyřešeno.
 * Nebezpečná a zavřená cesta jsou prioritní, protože prodleva u nich může
 * někomu ublížit.
 */


export function renderCatalogRouteReportTable() {
  if (!canCurrentUserReviewCatalogRouteReports()) {
    elements.catalogRouteReportTableBody.innerHTML = emptyStateRow(6, 'Pro hlášení je potřeba role správce nebo moderátor.');
    return;
  }

  const items = state.catalogRouteReports.filter((item) =>
    matchesCatalogRouteReportQuery(item, state.catalogRouteReportQuery)
  );
  if (items.length === 0) {
    elements.catalogRouteReportTableBody.innerHTML = emptyStateRow(6, 'Žádné hlášení neodpovídá filtru.');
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

export function clearCatalogRouteReportSelection() {
  state.selectedCatalogRouteReportId = null;
  state.selectedCatalogRouteReport = null;
  state.catalogRouteReportHistoryItems = [];
  elements.catalogRouteReportEditorTitle.textContent = 'Vyber hlášení';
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

export function loadCatalogRouteReport(report, options = {}) {
  state.selectedCatalogRouteReportId = report.id;
  state.selectedCatalogRouteReport = report;
  state.catalogRouteReportHistoryItems = [];
  elements.catalogRouteReportEditorTitle.textContent = `Hlášení: ${report.routeName || report.catalogRouteId}`;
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
  writeLocationState();
}

export function renderCatalogRouteReportHistory(items, options = {}) {
  if (options.loading) {
    elements.catalogRouteReportHistory.innerHTML = '<div class="empty-state">Načítám historii změn…</div>';
    return;
  }
  if (options.error) {
    elements.catalogRouteReportHistory.innerHTML = `<div class="empty-state">${escapeHtml(options.error)}</div>`;
    return;
  }
  if (!Array.isArray(items) || items.length === 0) {
    elements.catalogRouteReportHistory.innerHTML = '<div class="empty-state">Zatím bez historie změn.</div>';
    return;
  }

  elements.catalogRouteReportHistory.innerHTML = items.map((item) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <strong>${escapeHtml(formatCatalogRouteReportHistoryAction(item))}</strong>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(item.createdAt || ''))}</span>
      </div>
      <p class="stack-line"><span>Stav:</span> ${escapeHtml(formatCatalogRouteReportHistoryTransition(item))}</p>
      <p class="stack-line"><span>Provedl:</span> ${escapeHtml(formatCatalogRouteReportHistoryActor(item))}</p>
      <p class="stack-line"><span>Poznámka:</span> ${escapeHtml(item.note || '—')}</p>
    </article>
  `).join('');
}

export async function handleCatalogRouteReportStatusChange(nextStatus) {
  if (!state.selectedCatalogRouteReportId || !state.selectedCatalogRouteReport) {
    showFlash('error', 'Nejdřív vyber hlášení v levé tabulce.', 'app');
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
    nextStatus === 'reviewing' ? 'Beru do řešení…' : nextStatus === 'resolved' ? 'Uzavírám…' : 'Zamítám…';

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
    showFlash('success', `Hlášení "${response.item?.id || reportId}" bylo aktualizováno.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(button, false, button.dataset.defaultLabel);
  }
}

export async function loadCatalogRouteReportHistory(reportId) {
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
    renderCatalogRouteReportHistory([], { error: `Historii změn se nepodařilo načíst. ${error.message}` });
  }
}

export function matchesCatalogRouteReportQuery(item, query) {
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

export function formatCatalogRouteReportReason(value) {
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
    return 'Uzavřená nebo vyřazená cesta';
  }
  if (value === 'other') {
    return 'Jiný problém';
  }
  return value || 'Neznámý důvod';
}

export function formatCatalogRouteReportStatus(value) {
  if (value === 'reviewing') {
    return 'V řešení';
  }
  if (value === 'resolved') {
    return 'Vyřešeno';
  }
  if (value === 'rejected') {
    return 'Zamítnuto';
  }
  return 'Otevřené';
}

export function formatCatalogRouteReportHistoryAction(item) {
  if (item?.action === 'created') {
    return 'Hlášení vytvořeno';
  }
  if (item?.action === 'status_changed') {
    return 'Změna stavu';
  }
  return item?.action || 'Jiná událost';
}

export function formatCatalogRouteReportHistoryTransition(item) {
  if (item?.action === 'created') {
    return `nové hlášení -> ${formatCatalogRouteReportStatus(item?.toStatus)}`;
  }
  const fromStatus = formatCatalogRouteReportStatus(item?.fromStatus);
  const toStatus = formatCatalogRouteReportStatus(item?.toStatus);
  return item?.fromStatus ? `${fromStatus} -> ${toStatus}` : toStatus;
}

export function formatCatalogRouteReportHistoryActor(item) {
  if (item?.actorAdminName) {
    return `${item.actorAdminName} (správce)`;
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

export function canCurrentUserReviewCatalogRouteReports() {
  const role = state.session?.user?.role || '';
  return role === 'admin' || role === 'moderator';
}
