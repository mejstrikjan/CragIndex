import {
  refreshAll,
  switchTab,
} from '../app.js';
import {
  emptyStateRow,
  escapeHtml,
  fetchJson,
  formatRole,
  formatTimestamp,
  readText,
  renderStatCards,
  requiredText,
  setButtonBusy,
  showFlash,
  state,
} from './core.js';
import { elements } from './elements.js';

/**
 * Správa admin účtů a rolí. Jen pro roli admin.
 */


export function renderAdminUserTable() {
  if (state.session?.user?.role !== 'admin') {
    elements.adminUserTableBody.innerHTML = emptyStateRow(5, 'Pro správu správců je potřeba role správce.');
    return;
  }

  const items = state.adminUsers.filter((item) => matchesAdminUserQuery(item, state.adminUserQuery));
  if (items.length === 0) {
    elements.adminUserTableBody.innerHTML = emptyStateRow(5, 'Žádný správce neodpovídá filtru.');
    return;
  }

  elements.adminUserTableBody.innerHTML = items.map((item) => `
    <tr>
      <td>
        <span class="row-title">${escapeHtml(item.name)}</span>
        <span class="row-subtitle">${escapeHtml(item.email)}</span>
      </td>
      <td>${escapeHtml(formatRole(item.role))}</td>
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

export function createNewAdminUser() {
  state.selectedAdminUserId = null;
  elements.adminUserEditorTitle.textContent = 'Nový správce';
  elements.adminUserForm.reset();
  elements.adminUserDeleteButton.disabled = true;
  elements.adminUserFields.id.value = '';
  elements.adminUserFields.role.value = 'admin';
  elements.adminUserFields.active.checked = true;
  renderAdminUserStats(null);
}

export function loadAdminUser(user, options = {}) {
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

export function renderAdminUserStats(user) {
  const summary = user || {
    role: 'admin',
    activeSessionCount: 0,
    active: true,
    lastSeenAt: null,
  };
  const cards = [
    ['Role', formatRole(summary.role || 'admin')],
    ['Přihlášení', summary.activeSessionCount || 0],
    ['Stav', summary.active ? 'Aktivní' : 'Neaktivní'],
    ['Poslední aktivita', formatTimestamp(summary.lastSeenAt || '')],
  ];
  elements.adminUserStatGrid.innerHTML = renderStatCards(cards);
}

export async function handleAdminUserSave() {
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
    showFlash('success', `Správce "${response.user?.email || ''}" byl uložen.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.adminUserSaveButton, false, 'Uložit správce');
  }
}

export async function handleAdminUserDelete() {
  if (!state.selectedAdminUserId) {
    return;
  }
  if (!window.confirm(`Opravdu smazat správce "${state.selectedAdminUserId}"?`)) {
    return;
  }

  setButtonBusy(elements.adminUserDeleteButton, true, 'Mažu…');

  try {
    const deletedId = state.selectedAdminUserId;
    await fetchJson(`/admin/api/admin-users/${encodeURIComponent(deletedId)}`, { method: 'DELETE' });
    createNewAdminUser();
    await refreshAll();
    showFlash('success', `Správce "${deletedId}" byl smazán.`, 'app');
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.adminUserDeleteButton, false, 'Smazat správce');
  }
}

export function buildAdminUserPayload() {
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

export function matchesAdminUserQuery(item, query) {
  if (!query.trim()) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return [item.name, item.email, item.role, formatRole(item.role)].filter(Boolean).join(' ').toLowerCase().includes(needle);
}
