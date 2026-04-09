const state = {
  activeTab: 'catalog',
  summary: null,
  accounts: [],
  catalogItems: [],
  accountQuery: '',
  catalogQuery: '',
  selectedAccountId: null,
  selectedCatalogId: null,
};

const elements = {};

document.addEventListener('DOMContentLoaded', () => {
  cacheElements();
  bindEvents();
  createNewCatalogEntry();
  createNewAccount();
  refreshAll();
});

function cacheElements() {
  elements.connectionBadge = document.getElementById('connection-badge');
  elements.refreshAllButton = document.getElementById('refresh-all-button');
  elements.flashMessage = document.getElementById('flash-message');
  elements.tabButtons = Array.from(document.querySelectorAll('.tab-button'));
  elements.tabPanels = {
    catalog: document.getElementById('catalog-panel'),
    accounts: document.getElementById('accounts-panel'),
  };

  elements.summaryAccounts = document.getElementById('summary-accounts');
  elements.summaryCatalog = document.getElementById('summary-catalog');
  elements.summaryMutations = document.getElementById('summary-mutations');
  elements.summaryRoutes = document.getElementById('summary-routes');

  elements.catalogSearch = document.getElementById('catalog-search');
  elements.catalogTableBody = document.getElementById('catalog-table-body');
  elements.catalogNewButton = document.getElementById('catalog-new-button');
  elements.catalogEditorTitle = document.getElementById('catalog-editor-title');
  elements.catalogForm = document.getElementById('catalog-form');
  elements.catalogSaveButton = document.getElementById('catalog-save-button');
  elements.catalogDeleteButton = document.getElementById('catalog-delete-button');

  elements.accountSearch = document.getElementById('account-search');
  elements.accountTableBody = document.getElementById('account-table-body');
  elements.accountNewButton = document.getElementById('account-new-button');
  elements.accountEditorTitle = document.getElementById('account-editor-title');
  elements.accountForm = document.getElementById('account-form');
  elements.accountSaveButton = document.getElementById('account-save-button');
  elements.accountDeleteButton = document.getElementById('account-delete-button');
  elements.accountReadonlyHint = document.getElementById('account-readonly-hint');
  elements.accountStatGrid = document.getElementById('account-stat-grid');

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
    routeDate: document.getElementById('route-date'),
    routeStatus: document.getElementById('route-status'),
    routeLatitude: document.getElementById('route-latitude'),
    routeLongitude: document.getElementById('route-longitude'),
    routeAscentCount: document.getElementById('route-ascent-count'),
  };

  elements.accountFields = {
    userId: document.getElementById('account-user-id'),
    username: document.getElementById('account-username'),
    email: document.getElementById('account-email'),
  };
}

function bindEvents() {
  elements.refreshAllButton.addEventListener('click', () => refreshAll());
  elements.catalogNewButton.addEventListener('click', () => createNewCatalogEntry());
  elements.accountNewButton.addEventListener('click', () => createNewAccount());
  elements.catalogDeleteButton.addEventListener('click', () => handleCatalogDelete());
  elements.accountDeleteButton.addEventListener('click', () => handleAccountDelete());

  elements.catalogSearch.addEventListener('input', (event) => {
    state.catalogQuery = event.target.value;
    renderCatalogTable();
  });

  elements.accountSearch.addEventListener('input', (event) => {
    state.accountQuery = event.target.value;
    renderAccountTable();
  });

  elements.catalogForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleCatalogSave();
  });

  elements.accountForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleAccountSave();
  });

  elements.tabButtons.forEach((button) => {
    button.addEventListener('click', () => switchTab(button.dataset.tab));
  });

  elements.catalogTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-catalog-id]');
    if (!button) {
      return;
    }
    const itemId = button.dataset.catalogId;
    const item = state.catalogItems.find((entry) => entry.id === itemId);
    if (item) {
      loadCatalogEntry(item);
    }
  });

  elements.accountTableBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-account-id]');
    if (!button) {
      return;
    }
    const accountId = button.dataset.accountId;
    const account = state.accounts.find((entry) => entry.userId === accountId);
    if (account) {
      loadAccount(account);
    }
  });
}

async function refreshAll() {
  setConnectionStatus('loading', 'Načítám data…');

  try {
    const [summary, accountsResponse, catalogResponse] = await Promise.all([
      fetchJson('/admin/api/summary'),
      fetchJson('/admin/api/accounts'),
      fetchJson('/admin/api/catalog/routes'),
    ]);

    state.summary = summary;
    state.accounts = Array.isArray(accountsResponse.items) ? accountsResponse.items : [];
    state.catalogItems = Array.isArray(catalogResponse.items) ? catalogResponse.items : [];

    renderSummary();
    renderCatalogTable();
    renderAccountTable();
    restoreSelectionAfterRefresh();
    setConnectionStatus('success', 'Server dostupný');
  } catch (error) {
    setConnectionStatus('error', 'Server nedostupný');
    showFlash('error', String(error));
  }
}

function restoreSelectionAfterRefresh() {
  if (state.selectedCatalogId) {
    const selectedItem = state.catalogItems.find((item) => item.id === state.selectedCatalogId);
    if (selectedItem) {
      loadCatalogEntry(selectedItem, { silent: true });
    } else {
      createNewCatalogEntry();
    }
  }

  if (state.selectedAccountId) {
    const selectedAccount = state.accounts.find((item) => item.userId === state.selectedAccountId);
    if (selectedAccount) {
      loadAccount(selectedAccount, { silent: true });
    } else {
      createNewAccount();
    }
  }
}

function renderSummary() {
  const summary = state.summary || {};
  elements.summaryAccounts.textContent = String(summary.accountCount || 0);
  elements.summaryCatalog.textContent = String(summary.activeRouteCount || 0);
  elements.summaryMutations.textContent = String(summary.lastMutationId || 0);
  elements.summaryRoutes.textContent = String(summary.totals?.routes || 0);
}

function renderCatalogTable() {
  const items = state.catalogItems.filter((item) => matchesCatalogQuery(item, state.catalogQuery));

  if (items.length === 0) {
    elements.catalogTableBody.innerHTML = `
      <tr>
        <td colspan="6">
          <div class="empty-state">Žádná katalogová položka neodpovídá filtru.</div>
        </td>
      </tr>
    `;
    return;
  }

  elements.catalogTableBody.innerHTML = items.map((item) => `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(item.route?.name || item.id)}</span>
        <span class="row-subtitle">${escapeHtml(item.id)}</span>
      </td>
      <td>
        <span class="row-title">${escapeHtml(item.area?.name || 'Bez oblasti')}</span>
        <span class="row-subtitle">${escapeHtml(item.sector?.name || item.crag?.name || 'Bez sektoru')}</span>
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
  `).join('');
}

function renderAccountTable() {
  const items = state.accounts.filter((item) => matchesAccountQuery(item, state.accountQuery));

  if (items.length === 0) {
    elements.accountTableBody.innerHTML = `
      <tr>
        <td colspan="5">
          <div class="empty-state">Žádný účet neodpovídá filtru.</div>
        </td>
      </tr>
    `;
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
        <span class="row-title">${item.routes} cest · ${item.ascents} výstupů</span>
        <span class="row-subtitle">${item.sessions} sessions · ${item.tombstones} tombstones</span>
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

function switchTab(tabName) {
  state.activeTab = tabName;
  elements.tabButtons.forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tab === tabName);
  });
  Object.entries(elements.tabPanels).forEach(([key, panel]) => {
    panel.classList.toggle('is-active', key === tabName);
  });
}

function createNewCatalogEntry() {
  state.selectedCatalogId = null;
  elements.catalogEditorTitle.textContent = 'Nová katalogová položka';
  elements.catalogForm.reset();
  elements.catalogDeleteButton.disabled = true;

  elements.catalogFields.source.value = 'Open Climb DB';
  elements.catalogFields.areaType.value = 'sport';
  elements.catalogFields.routeType.value = 'sport';
  elements.catalogFields.routeDate.value = new Date().toISOString().slice(0, 10);
  elements.catalogFields.routeAscentCount.value = '0';
}

function loadCatalogEntry(item, options = {}) {
  state.selectedCatalogId = item.id;
  elements.catalogEditorTitle.textContent = `Úprava: ${item.route?.name || item.id}`;
  elements.catalogDeleteButton.disabled = false;

  elements.catalogFields.id.value = item.id || '';
  elements.catalogFields.source.value = item.source || '';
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
  elements.catalogFields.routeDate.value = item.route?.route_date || '';
  elements.catalogFields.routeStatus.value = item.route?.route_status || '';
  elements.catalogFields.routeLatitude.value = toInputNumber(item.route?.latitude);
  elements.catalogFields.routeLongitude.value = toInputNumber(item.route?.longitude);
  elements.catalogFields.routeAscentCount.value = toInputNumber(item.route?.ascent_count ?? 0);

  if (!options.silent) {
    switchTab('catalog');
  }
}

function createNewAccount() {
  state.selectedAccountId = null;
  elements.accountEditorTitle.textContent = 'Nový sync účet';
  elements.accountForm.reset();
  elements.accountDeleteButton.disabled = true;
  elements.accountReadonlyHint.hidden = true;
  elements.accountFields.userId.readOnly = false;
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
  renderAccountStats(account);

  if (!options.silent) {
    switchTab('accounts');
  }
}

function renderAccountStats(account) {
  const summary = account || {
    routes: 0,
    ascents: 0,
    sessions: 0,
    areas: 0,
    crags: 0,
    sectors: 0,
    tombstones: 0,
    totalRecords: 0,
  };

  const cards = [
    ['Cesty', summary.routes || 0],
    ['Výstupy', summary.ascents || 0],
    ['Sessions', summary.sessions || 0],
    ['Oblasti', summary.areas || 0],
    ['Sektory', summary.sectors || 0],
    ['Tombstones', summary.tombstones || 0],
  ];

  elements.accountStatGrid.innerHTML = cards.map(([label, value]) => `
    <article class="mini-stat">
      <p class="mini-stat-label">${escapeHtml(label)}</p>
      <p class="mini-stat-value">${escapeHtml(String(value))}</p>
    </article>
  `).join('');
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
    const savedItem = response.item;
    if (savedItem) {
      loadCatalogEntry(savedItem);
    }
    showFlash('success', `Katalogová položka "${savedItem?.route?.name || savedItem?.id || ''}" byla uložená.`);
  } catch (error) {
    showFlash('error', String(error));
  } finally {
    setButtonBusy(elements.catalogSaveButton, false, 'Uložit položku');
  }
}

async function handleCatalogDelete() {
  if (!state.selectedCatalogId) {
    return;
  }

  const confirmed = window.confirm(`Opravdu smazat katalogovou položku "${state.selectedCatalogId}"?`);
  if (!confirmed) {
    return;
  }

  setButtonBusy(elements.catalogDeleteButton, true, 'Mažu…');

  try {
    const deletedId = state.selectedCatalogId;
    await fetchJson(`/admin/api/catalog/routes/${encodeURIComponent(deletedId)}`, {
      method: 'DELETE',
    });
    createNewCatalogEntry();
    await refreshAll();
    showFlash('success', `Katalogová položka "${deletedId}" byla smazaná.`);
  } catch (error) {
    showFlash('error', String(error));
  } finally {
    setButtonBusy(elements.catalogDeleteButton, false, 'Smazat položku');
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
      }),
    });

    await refreshAll();
    const savedAccount = state.accounts.find((item) => item.userId === response.account?.id) || {
      userId: response.account?.id,
      username: response.account?.username,
      email: response.account?.email,
      routes: 0,
      ascents: 0,
      sessions: 0,
      areas: 0,
      sectors: 0,
      tombstones: 0,
    };
    loadAccount(savedAccount);
    showFlash('success', `Účet "${response.account?.id || payload.userId}" byl uložený.`);
  } catch (error) {
    showFlash('error', String(error));
  } finally {
    setButtonBusy(elements.accountSaveButton, false, 'Uložit účet');
  }
}

async function handleAccountDelete() {
  if (!state.selectedAccountId) {
    return;
  }

  const confirmed = window.confirm(
    `Opravdu smazat účet "${state.selectedAccountId}" a všechna jeho sync data?`
  );
  if (!confirmed) {
    return;
  }

  setButtonBusy(elements.accountDeleteButton, true, 'Mažu…');

  try {
    const deletedId = state.selectedAccountId;
    await fetchJson(`/admin/api/accounts/${encodeURIComponent(deletedId)}`, {
      method: 'DELETE',
    });
    createNewAccount();
    await refreshAll();
    showFlash('success', `Účet "${deletedId}" a jeho data byly smazané.`);
  } catch (error) {
    showFlash('error', String(error));
  } finally {
    setButtonBusy(elements.accountDeleteButton, false, 'Smazat účet i data');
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
  };
}

function buildOptionalLocationGroup(fields) {
  const id = readText(fields.id);
  const name = readText(fields.name);
  const latitude = readNumber(fields.latitude);
  const longitude = readNumber(fields.longitude);

  if (!id && !name && latitude === null && longitude === null) {
    return null;
  }

  return {
    id,
    name,
    latitude,
    longitude,
  };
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
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return haystack.includes(needle);
}

function matchesAccountQuery(item, query) {
  if (!query.trim()) {
    return true;
  }

  const needle = query.trim().toLowerCase();
  const haystack = [item.userId, item.username, item.email].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(needle);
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

function showFlash(kind, message) {
  elements.flashMessage.hidden = false;
  elements.flashMessage.textContent = message;
  elements.flashMessage.className = `flash-message ${kind === 'error' ? 'is-error' : 'is-success'}`;
}

function setButtonBusy(button, isBusy, busyLabel) {
  if (!button.dataset.defaultLabel) {
    button.dataset.defaultLabel = button.textContent;
  }

  button.disabled = isBusy;
  button.textContent = isBusy ? busyLabel : button.dataset.defaultLabel;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};

  if (!response.ok) {
    throw new Error(payload.message || `HTTP ${response.status}`);
  }

  return payload;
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
    throw new Error(`Pole "${input.previousElementSibling?.textContent || input.id}" musí být číslo.`);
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
    throw new Error(`Pole "${input.previousElementSibling?.textContent || input.id}" musí být celé číslo.`);
  }
  return parsed;
}

function toInputNumber(value) {
  return value === null || value === undefined ? '' : String(value);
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

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
