import {
  refreshAll,
  switchTab,
} from '../app.js';
import {
  emptyStateRow,
  escapeHtml,
  fetchJson,
  formatTimestamp,
  formatVerificationStatus,
  normalizeVerificationStatus,
  renderStatCards,
  requiredText,
  setButtonBusy,
  showFlash,
  state,
  formatRole,
} from './core.js';
import { elements } from './elements.js';

/**
 * Uživatelské účty aplikace. Jen pro roli admin - jsou tu hesla a mazání.
 */


export function renderAccountTable() {
  if (state.session?.user?.role !== 'admin') {
    elements.accountTableBody.innerHTML = emptyStateRow(5, 'Pro správu účtů je potřeba role správce.');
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

export function createNewAccount() {
  state.selectedAccountId = null;
  elements.accountEditorTitle.textContent = 'Nový účet';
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

export function loadAccount(account, options = {}) {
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

export function updateAccountPasswordUi(account) {
  let buttonLabel = 'Vytvořit účet a nastavit heslo';
  let hint = 'Po vyplnění profilu můžeš rovnou vytvořit přihlášení prvním heslem.';

  if (account) {
    const hasAuthIdentity = Boolean(account.hasAuthIdentity || account.has_auth_identity);
    buttonLabel = hasAuthIdentity ? 'Resetovat heslo' : 'Nastavit první heslo';
    hint = hasAuthIdentity
      ? 'Reset hesla odhlásí uživatele ze všech aktivních přihlášení.'
      : 'Účet zatím nemá přihlašovací identitu. Nastavení hesla ji založí.';
  }

  elements.accountResetPasswordButton.textContent = buttonLabel;
  elements.accountResetPasswordButton.dataset.defaultLabel = buttonLabel;
  elements.accountPasswordHint.textContent = hint;

  renderAccountAdminState(account);
}

/**
 * Ukáže, jestli účet už nějakou roli v administraci má.
 *
 * Bere se z načteného seznamu admin uživatelů a páruje se e-mailem — stejně,
 * jako to dělá server. Bez téhle informace by admin udělovat roli naslepo
 * a nevěděl, že ji náhodou snižuje.
 */
function renderAccountAdminState(account) {
  elements.accountAdminPassword.hidden = true;
  elements.accountAdminPassword.textContent = '';

  const email = String(account?.email || '').toLowerCase();
  const match = email
    ? (state.adminUsers || []).find((row) => String(row.email || '').toLowerCase() === email)
    : null;

  if (!account) {
    elements.accountAdminState.textContent = 'Roli lze udělit až po uložení účtu.';
    elements.accountGrantAdminButton.disabled = true;
    return;
  }

  elements.accountGrantAdminButton.disabled = false;
  if (match) {
    elements.accountAdminState.textContent = match.active
      ? `Už má roli "${formatRole(match.role)}". Udělením se role přepíše.`
      : `Má roli "${formatRole(match.role)}", ale účet je deaktivovaný. Udělením se zase zapne.`;
    elements.accountAdminRole.value = match.role;
  } else {
    elements.accountAdminState.textContent =
      'Bez role v administraci. Udělením získá přístup do administrace i do moderace v mobilu.';
  }
}

export function renderAccountStats(account) {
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
    ['Přispěvatel', formatVerificationStatus(summary.verificationStatus)],
    ['Přihlášení', summary.hasAuthIdentity ? 'Ano' : 'Ne'],
    ['Čeká na schválení', summary.pendingSubmissionCount || 0],
    ['Schválené', summary.approvedSubmissionCount || 0],
    ['Vrácené k úpravě', summary.changesRequestedSubmissionCount || 0],
    ['Zamítnuté', summary.rejectedSubmissionCount || 0],
    ['Doporučení', summary.recommendVerification ? 'Ověřit účet' : 'Bez akce'],
    ['Cesty', summary.routes || 0],
    ['Výstupy', summary.ascents || 0],
    ['Session', summary.sessions || 0],
    ['Oblasti', summary.areas || 0],
    ['Skály', summary.crags || 0],
    ['Sektory', summary.sectors || 0],
    ['Smazané záznamy', summary.tombstones || 0],
  ];
  elements.accountStatGrid.innerHTML = renderStatCards(cards);
}

export async function handleAccountSave() {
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

export async function handleAccountDelete() {
  if (!state.selectedAccountId) {
    return;
  }
  if (!window.confirm(`Opravdu smazat účet "${state.selectedAccountId}" a všechna jeho data?`)) {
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

/**
 * Udělí vybranému uživateli roli v administraci.
 *
 * Vychází se z účtu v aplikaci, ne z e-mailu psaného ručně: role se páruje
 * shodou e-mailu, takže překlep by vyrobil admin účet, ke kterému se nikdo
 * nepřihlásí. Takhle e-mail přijde z databáze.
 */
export async function handleAccountGrantAdmin() {
  try {
    const payload = buildAccountPayload();
    const role = elements.accountAdminRole.value;

    if (!window.confirm(
      `Udělit účtu "${payload.userId}" roli "${formatRole(role)}"? Získá přístup do administrace i moderace v mobilu.`
    )) {
      return;
    }

    setButtonBusy(elements.accountGrantAdminButton, true, 'Uděluji…');
    const result = await fetchJson(
      `/admin/api/accounts/${encodeURIComponent(payload.userId)}/grant-admin`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      }
    );

    if (result.generatedPassword) {
      // Heslo se ukáže jednou a nikde se neukládá. Kdo má Google login,
      // nepotřebuje ho vůbec - proto je to poznámka, ne varování.
      elements.accountAdminPassword.hidden = false;
      elements.accountAdminPassword.textContent =
        `Vygenerované heslo do administrace: ${result.generatedPassword} — zobrazí se jen teď. ` +
        'Kdo se přihlašuje Googlem, heslo nepotřebuje.';
    }

    showFlash('success', `Role "${formatRole(role)}" udělena.`, 'app');
    await refreshAll();
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.accountGrantAdminButton, false, 'Udělit roli');
  }
}

export async function handleAccountPasswordReset() {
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
        : `Heslo pro účet "${payload.userId}" bylo resetované. Zrušená přihlášení: ${response.revokedSessionCount || 0}.`,
      'app'
    );
  } catch (error) {
    showFlash('error', String(error), 'app');
  } finally {
    setButtonBusy(elements.accountResetPasswordButton, false, elements.accountResetPasswordButton.dataset.defaultLabel);
  }
}

export function buildAccountPayload() {
  return {
    userId: requiredText(elements.accountFields.userId, 'ID uživatele'),
    username: requiredText(elements.accountFields.username, 'Uživatelské jméno'),
    email: requiredText(elements.accountFields.email, 'E-mail'),
    verificationStatus: normalizeVerificationStatus(elements.accountFields.verificationStatus.value),
  };
}

export function matchesAccountQuery(item, query) {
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

export function buildAccountSubmissionSummary(account) {
  const parts = [
    formatVerificationStatus(account.verificationStatus),
    `${account.pendingSubmissionCount || 0} čeká`,
    `${account.approvedSubmissionCount || 0} schváleno`,
    `${account.changesRequestedSubmissionCount || 0} k úpravě`,
    `${account.rejectedSubmissionCount || 0} zamítnuto`,
  ];
  if (account.recommendVerification) {
    parts.push('doporučeno ověřit');
  }
  return parts.join(' · ');
}

export function mapAccountResponseToSummary(account, fallbackUserId) {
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
