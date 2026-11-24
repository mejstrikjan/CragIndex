import {
  refreshAll,
  switchTab,
  writeLocationState,
} from '../app.js';
import {
  REVIEW_FIELD_CODE_SET,
  REVIEW_FIELD_LABELS,
  canCurrentUserReviewSubmissions,
  emptyStateRow,
  escapeHtml,
  fetchJson,
  formatTimestamp,
  formatVerificationStatus,
  readText,
  renderStatCards,
  setButtonBusy,
  showFlash,
  state,
} from './core.js';
import { elements } from './elements.js';

/**
 * Review fronta: návrhy na zveřejnění veřejných cest.
 *
 * Jádro moderace a zdaleka největší agenda. Rozhodnutí není jen schválit či
 * zamítnout - moderátor vybírá, která pole se propíšou do katalogu, a může
 * návrh sloučit do existující cesty.
 *
 * Poznámka k dluhu: diff se počítá dvakrát, jednou na serveru a podruhé tady
 * v prohlížeči (buildClientBundleDiff). Ty dvě implementace se můžou rozejít
 * a patří sjednotit.
 */


export function renderPendingSubmissionTable() {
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

export function clearPendingSubmissionSelection() {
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

export function loadPendingSubmission(submission, options = {}) {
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
  writeLocationState();
}

export function renderPendingSubmissionStats(submission) {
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

export function renderPendingSubmissionTargetPreviewHint(submission) {
  const hint = submission
    ? `Diff se porovnává proti: ${formatPendingSubmissionComparison(submission)}.`
    : 'Diff se porovnává proti aktuálnímu targetu submissionu.';
  elements.pendingSubmissionFields.targetPreviewHint.textContent = hint;
  elements.pendingSubmissionFields.targetPreviewHint.className = 'hint';
}

export function renderPendingSubmissionReviewFieldOptions(selectedCodes, suggestedCodes = []) {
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

export function renderPendingSubmissionDiff(submission) {
  renderDiffList(elements.pendingSubmissionFields.diffList, submission?.diff, {
    emptyMessage: 'Není co porovnat.',
    currentLabel: 'V katalogu',
    proposedLabel: 'Navržené',
  });
}

export function renderPendingSubmissionMergePreview(submission) {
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

export function renderPendingSubmissionReviewHistory(items) {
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

export function renderPendingSubmissionRevisionHistory(items) {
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

export function renderPendingSubmissionRevisionPreview(revision) {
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

export function renderDiffList(container, items, { emptyMessage, currentLabel, proposedLabel }) {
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

export function buildPendingRevisionComparisonOptions(revision) {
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

export function buildPendingRevisionPreviewContext(revision) {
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

export function deriveDefaultPendingRevisionBaseId(submission, revisionId) {
  const revisions = submission?.revisions || [];
  const selectedIndex = revisions.findIndex((item) => item.id === revisionId);
  if (selectedIndex >= 0 && revisions[selectedIndex + 1]) {
    return revisions[selectedIndex + 1].id;
  }
  return 'catalog';
}

export function resolvePendingRevisionComparisonSource(revision) {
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

export function buildPendingRevisionDiff(baseRevision, selectedRevision) {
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

export function buildClientBundleDiff(currentBundleLike, proposedBundleLike) {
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

export function buildClientDiffEntry(fieldCode, label, currentValue, proposedValue) {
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

export function buildClientLocationLabel(bundleLike) {
  const parts = [bundleLike?.area?.name, bundleLike?.crag?.name, bundleLike?.sector?.name].filter(
    (value) => typeof value === 'string' && value.trim()
  );
  return parts.length > 0 ? parts.join(' > ') : null;
}

export function buildClientCoordinateLabel(routeLike) {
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

export function normalizeClientComparableValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value).trim();
  return text || null;
}

export function togglePendingSubmissionSelection(submissionId, selected) {
  if (!submissionId) {
    return;
  }
  if (selected) {
    state.selectedPendingSubmissionIds.add(submissionId);
  } else {
    state.selectedPendingSubmissionIds.delete(submissionId);
  }
}

export function selectPendingSubmissionRevision(revisionId) {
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

export function applySelectedRevisionDiffToReview() {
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

export function getSelectedPendingReviewFieldCodes() {
  return Array.from(
    elements.pendingSubmissionFields.reviewFieldOptions.querySelectorAll('input[type="checkbox"]:checked')
  ).map((input) => input.value);
}

export function buildPendingSubmissionReviewPayload() {
  return {
    targetCatalogId: readText(elements.pendingSubmissionFields.targetCatalogId) || null,
    comment: readText(elements.pendingSubmissionFields.reviewComment) || null,
    fieldCodes: getSelectedPendingReviewFieldCodes(),
    outcome: readText(elements.pendingSubmissionFields.reviewOutcomeInput) || null,
  };
}

export function schedulePendingSubmissionPreviewRefresh() {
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

export async function refreshPendingSubmissionPreview({ immediate = false } = {}) {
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

export async function handlePendingSubmissionApprove() {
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

export async function handlePendingSubmissionChangesRequested() {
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

export async function handlePendingSubmissionReject() {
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

export async function handlePendingSubmissionBulkApply() {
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

export function matchesPendingSubmissionQuery(item, query) {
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

export function formatSubmissionStatus(value) {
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

export function formatSubmissionStatusFromAction(value) {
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

export function formatSubmissionOutcome(value) {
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

export function formatReviewFieldList(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return '—';
  }
  return value
    .map((item) => REVIEW_FIELD_LABELS[item] || item)
    .join(', ');
}

export function buildSubmissionUserLabel(submission) {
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

export function buildCatalogReferenceLabel(item, fallbackId) {
  if (item?.route?.name) {
    return fallbackId ? `${item.route.name} (${fallbackId})` : item.route.name;
  }
  return fallbackId || '—';
}

export function buildPendingSubmissionDuplicateLabel(submission) {
  if (!submission) {
    return '—';
  }

  const reference = buildCatalogReferenceLabel(submission.duplicateItem, submission.duplicateCatalogId);
  const matchSummary = formatDuplicateMatchSummary(submission.duplicateMatch);
  return matchSummary && reference !== '—' ? `${reference} · ${matchSummary}` : reference;
}

export function formatPendingSubmissionComparison(submission) {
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

export function formatDuplicateMatchSummary(match) {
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

export function buildRevisionLocationLabel(revision) {
  const parts = [
    revision?.payload?.area?.name,
    revision?.payload?.crag?.name,
    revision?.payload?.sector?.name,
  ].filter(Boolean);
  return parts.join(' > ') || 'Bez bližší lokace';
}
