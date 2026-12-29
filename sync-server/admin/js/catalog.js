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
  readInteger,
  readNumber,
  readText,
  requiredText,
  setButtonBusy,
  showFlash,
  state,
  toInputDate,
  toInputNumber,
} from './core.js';
import {
  buildClientBundleDiff,
  renderDiffList,
} from './submissions.js';
import { elements } from './elements.js';

/**
 * Otevřená databáze: veřejné cesty, jejich historie a komunitní signály.
 *
 * Největší agenda - formulář cesty má 37 polí. Značky kvality (chybí GPS,
 * chybí popis, stáří záznamu) se počítají tady na klientovi, protože server
 * je neposílá.
 */


const CATALOG_ROUTES_PER_PAGE = 20;

export function renderCatalogTable() {
  const items = state.catalogItems.filter(
    (item) => matchesCatalogQuery(item, state.catalogQuery) && matchesCatalogQualityFilter(item, state.catalogQualityFilter)
  );
  if (items.length === 0) {
    elements.catalogTableBody.innerHTML = emptyStateRow(6, 'Žádná katalogová položka neodpovídá filtru.');
    elements.catalogPager.hidden = true;
    return;
  }

  // Stránkuje se po cestách: jedna oblast jich může mít přes sto a po
  // oblastech by se tabulka nezkrátila. Nadpis oblasti se na další stránce
  // zopakuje a nese celkový počet cest v oblasti.
  const pageCount = Math.ceil(items.length / CATALOG_ROUTES_PER_PAGE);
  const page = Math.min(Math.max(0, state.catalogPage), pageCount - 1);
  state.catalogPage = page;
  const start = page * CATALOG_ROUTES_PER_PAGE;
  const end = Math.min(start + CATALOG_ROUTES_PER_PAGE, items.length);

  const allGroups = groupCatalogItemsByArea(items);
  const groups = [];
  let offset = 0;
  for (const group of allGroups) {
    const visible = group.items.slice(Math.max(0, start - offset), Math.max(0, end - offset));
    if (visible.length > 0) {
      groups.push({ label: group.label, items: visible, total: group.items.length });
    }
    offset += group.items.length;
  }

  elements.catalogPager.hidden = pageCount <= 1;
  elements.catalogPagerInfo.textContent = `Cesty ${start + 1}–${end} z ${items.length}`;
  elements.catalogPagerPrev.disabled = page === 0;
  elements.catalogPagerNext.disabled = page >= pageCount - 1;

  elements.catalogTableBody.innerHTML = groups.map((group) => `
    <tr class="catalog-group-row">
      <td colspan="6">
        <div class="catalog-group-card">
          <span class="row-title">${escapeHtml(group.label)}</span>
          <span class="row-subtitle">Cest v oblasti: ${group.total}</span>
        </div>
      </td>
    </tr>
    ${group.items.map((item) => renderCatalogRow(item)).join('')}
  `).join('');
}

export function createNewCatalogEntry() {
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

export function loadCatalogEntry(item, options = {}) {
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
  writeLocationState();
}

/** O6: souhrn komunitních signálů a poznámky k rozporům pro moderátora. */

/** O6: souhrn komunitních signálů a poznámky k rozporům pro moderátora. */
export async function loadCatalogValidations(catalogId) {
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

export const CATALOG_VALIDATION_SIGNAL_LABELS = {
  existence: 'Existence cesty',
  grade: 'Obtížnost',
  location: 'Poloha',
};

export function renderCatalogValidations() {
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

export async function loadCatalogHistory(catalogId) {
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

export function deriveDefaultCatalogHistoryBaseId(items, selectedId) {
  if (!Array.isArray(items) || items.length === 0 || !selectedId) {
    return null;
  }
  const selectedIndex = items.findIndex((item) => item.id === selectedId);
  const fallback = items[selectedIndex + 1]?.id || null;
  return state.selectedCatalogHistoryBaseId && items.some((item) => item.id === state.selectedCatalogHistoryBaseId)
    ? state.selectedCatalogHistoryBaseId
    : fallback;
}

export function handleCatalogHistoryVersionChange() {
  state.selectedCatalogHistoryVersionId = elements.catalogHistoryVersionId.value || null;
  state.selectedCatalogHistoryBaseId = deriveDefaultCatalogHistoryBaseId(
    state.catalogHistoryItems,
    state.selectedCatalogHistoryVersionId
  );
  renderCatalogHistory();
}

export function handleCatalogHistoryBaseChange() {
  state.selectedCatalogHistoryBaseId = elements.catalogHistoryBaseId.value || null;
  renderCatalogHistory();
}

export function renderCatalogHistory() {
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
    ? `Správce: ${selectedVersion.actorAdminName}`
    : selectedVersion?.actorUsername
      ? `Uživatel: ${selectedVersion.actorUsername}`
      : 'Neznámý autor změny';
  const sourceParts = [
    selectedVersion?.sourceKind ? `zdroj: ${selectedVersion.sourceKind}` : null,
    selectedVersion?.sourceSubmissionId ? `návrh: ${selectedVersion.sourceSubmissionId}` : null,
    selectedVersion?.sourceReviewId ? `posouzení: ${selectedVersion.sourceReviewId}` : null,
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

export async function handleCatalogSave() {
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

export async function handleCatalogDelete() {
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

export function buildCatalogPayload() {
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
      name: requiredText(elements.catalogFields.routeName, 'Název cesty'),
      grade: readText(elements.catalogFields.routeGrade),
      grade_system: readText(elements.catalogFields.routeGradeSystem),
      grade_index: readInteger(elements.catalogFields.routeGradeIndex),
      type: requiredText(elements.catalogFields.routeType, 'Typ cesty'),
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

export function buildOptionalLocationGroup(fields) {
  const id = readText(fields.id);
  const name = readText(fields.name);
  const latitude = readNumber(fields.latitude);
  const longitude = readNumber(fields.longitude);
  if (!id && !name && latitude === null && longitude === null) {
    return null;
  }
  return { id, name, latitude, longitude };
}

export function matchesCatalogQuery(item, query) {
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

export function matchesCatalogQualityFilter(item, filterValue) {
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

export function renderCatalogRow(item) {
  const qualityMeta = buildCatalogQualityMeta(item);
  return `
    <tr>
      <td>
        <span class="row-title" title="${escapeHtml(item.id)}">${escapeHtml(item.route?.name || item.id)}</span>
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

export function getCatalogQualityFlags(item) {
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

export function buildCatalogQualityMeta(item) {
  const quality = item.quality || {};
  const flags = getCatalogQualityFlags(item);
  const labels = [];

  if (flags.verifiedPublisher) {
    labels.push('ověřený přispěvatel');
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
    labels.push('chybí autor nebo přispěvatel');
  }
  if (flags.needsReview) {
    labels.push('potřebuje kontrolu');
  }

  return labels;
}

export function calculateAgeInDays(value) {
  if (!value) {
    return null;
  }
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }
  return Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000));
}

export function groupCatalogItemsByArea(items) {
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

export function buildCatalogAuthorMeta(item) {
  const parts = [];
  if (item.route?.author_name) {
    parts.push(`Autor: ${item.route.author_name}`);
  }
  if (item.route?.uploaded_by_name) {
    parts.push(`Nahrál: ${item.route.uploaded_by_name}`);
  }
  return parts.join(' · ');
}

export function buildCatalogLocationMeta(item) {
  const parts = [item.crag?.name, item.sector?.name].filter(Boolean);
  if (parts.length > 0) {
    return parts.join(' · ');
  }
  return item.route?.type || item.area?.type || '';
}
