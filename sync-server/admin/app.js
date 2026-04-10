const TOKEN_STORAGE_KEY = 'climbapp-sync-admin-token';

const state = {
  token: window.localStorage.getItem(TOKEN_STORAGE_KEY) || '',
  session: null,
  activeTab: 'catalog',
  summary: null,
  accounts: [],
  catalogItems: [],
  adminUsers: [],
  accountQuery: '',
  catalogQuery: '',
  adminUserQuery: '',
  selectedAccountId: null,
  selectedCatalogId: null,
  selectedAdminUserId: null,
};

const elements = {};

document.addEventListener('DOMContentLoaded', () => {
  cacheElements();
  bindEvents();
  createNewCatalogEntry();
  createNewAccount();
  createNewAdminUser();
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
    accounts: document.getElementById('accounts-panel'),
    'admin-users': document.getElementById('admin-users-panel'),
  };
  elements.summaryAccounts = document.getElementById('summary-accounts');
  elements.summaryCatalog = document.getElementById('summary-catalog');
  elements.summaryMutations = document.getElementById('summary-mutations');
  elements.summaryRoutes = document.getElementById('summary-routes');
  elements.summaryAdminUsers = document.getElementById('summary-admin-users');
  elements.summaryAdminUsersCard = document.getElementById('summary-admin-users-card');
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
  elements.accountFields = {
    userId: document.getElementById('account-user-id'),
    username: document.getElementById('account-username'),
    email: document.getElementById('account-email'),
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
  elements.adminUserDeleteButton.addEventListener('click', () => handleAdminUserDelete());
  elements.catalogSearch.addEventListener('input', (event) => {
    state.catalogQuery = event.target.value;
    renderCatalogTable();
  });
  elements.accountSearch.addEventListener('input', (event) => {
    state.accountQuery = event.target.value;
    renderAccountTable();
  });
  elements.adminUserSearch.addEventListener('input', (event) => {
    state.adminUserQuery = event.target.value;
    renderAdminUserTable();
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

  try {
    const isAdmin = state.session?.user?.role === 'admin';
    const requests = [fetchJson('/admin/api/summary'), fetchJson('/admin/api/catalog/routes')];
    if (isAdmin) {
      requests.push(fetchJson('/admin/api/accounts'));
      requests.push(fetchJson('/admin/api/admin-users'));
    }

    const [summary, catalogResponse, accountsResponse, adminUsersResponse] = await Promise.all(requests);
    state.summary = summary;
    state.catalogItems = Array.isArray(catalogResponse.items) ? catalogResponse.items : [];
    state.accounts = isAdmin && Array.isArray(accountsResponse?.items) ? accountsResponse.items : [];
    state.adminUsers = isAdmin && Array.isArray(adminUsersResponse?.items) ? adminUsersResponse.items : [];

    renderSummary();
    applyRoleVisibility();
    renderCatalogTable();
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
  if (state.selectedCatalogId) {
    const item = state.catalogItems.find((entry) => entry.id === state.selectedCatalogId);
    if (item) {
      loadCatalogEntry(item, { silent: true });
    } else {
      createNewCatalogEntry();
    }
  }

  if (state.selectedAccountId) {
    const item = state.accounts.find((entry) => entry.userId === state.selectedAccountId);
    if (item) {
      loadAccount(item, { silent: true });
    } else {
      createNewAccount();
    }
  }

  if (state.selectedAdminUserId) {
    const item = state.adminUsers.find((entry) => entry.id === state.selectedAdminUserId);
    if (item) {
      loadAdminUser(item, { silent: true });
    } else {
      createNewAdminUser();
    }
  }
}

function applyRoleVisibility() {
  const isAdmin = state.session?.user?.role === 'admin';
  elements.tabButtons.forEach((button) => {
    const requiredRole = button.dataset.role;
    button.hidden = Boolean(requiredRole) && (!state.session || requiredRole !== state.session.user.role);
  });
  elements.summaryAdminUsersCard.hidden = !isAdmin;

  if (!isAdmin && (state.activeTab === 'accounts' || state.activeTab === 'admin-users')) {
    switchTab('catalog');
  } else {
    switchTab(state.activeTab);
  }
}

function renderSummary() {
  const summary = state.summary || {};
  elements.summaryAccounts.textContent = String(summary.accountCount || 0);
  elements.summaryCatalog.textContent = String(summary.activeRouteCount || 0);
  elements.summaryMutations.textContent = String(summary.lastMutationId || 0);
  elements.summaryRoutes.textContent = String(summary.totals?.routes || 0);
  elements.summaryAdminUsers.textContent = String(summary.adminUserCount || 0);
}

function renderCatalogTable() {
  const items = state.catalogItems.filter((item) => matchesCatalogQuery(item, state.catalogQuery));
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
    ${group.items.map((item) => `
      <tr>
        <td>
          <span class="row-title">${escapeHtml(item.route?.name || item.id)}</span>
          <span class="row-subtitle">${escapeHtml(item.id)}</span>
          ${item.route?.author_name || item.route?.uploaded_by_name ? `<span class="row-subtitle">${escapeHtml(buildCatalogAuthorMeta(item))}</span>` : ''}
        </td>
        <td>
          <span class="row-title">${escapeHtml(item.sector?.name || item.crag?.name || 'Bez bližší lokace')}</span>
          <span class="row-subtitle">${escapeHtml(item.crag?.name && item.sector?.name ? item.crag.name : item.route?.type || item.area?.type || '')}</span>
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
    `).join('')}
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
  state.activeTab = tabName;
  elements.tabButtons.forEach((button) => {
    if (button.hidden) {
      button.classList.remove('is-active');
      return;
    }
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
  elements.catalogFields.routeAuthorName.value = item.route?.author_name || '';
  elements.catalogFields.routeUploadedByName.value = item.route?.uploaded_by_name || '';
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

function renderAccountStats(account) {
  const summary = account || {
    routes: 0,
    ascents: 0,
    sessions: 0,
    areas: 0,
    sectors: 0,
    tombstones: 0,
  };
  const cards = [
    ['Cesty', summary.routes || 0],
    ['Výstupy', summary.ascents || 0],
    ['Sessions', summary.sessions || 0],
    ['Oblasti', summary.areas || 0],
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
    showFlash('success', `Účet "${response.account?.id || payload.userId}" byl uložený.`, 'app');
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

function matchesAccountQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return [item.userId, item.username, item.email].filter(Boolean).join(' ').toLowerCase().includes(needle);
}

function matchesAdminUserQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return [item.name, item.email, item.role].filter(Boolean).join(' ').toLowerCase().includes(needle);
}

function showLoggedOutState() {
  state.session = null;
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
