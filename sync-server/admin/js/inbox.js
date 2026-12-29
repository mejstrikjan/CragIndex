import {
  canCurrentUserReviewSubmissions,
  escapeHtml,
  fetchJson,
  formatTimestamp,
  showFlash,
  state,
} from './core.js';
import { elements } from './elements.js';

/**
 * Moderátorský inbox a provozní běhy.
 *
 * Upozornění na nové návrhy a reporty, nastavení frekvence a ruční spuštění
 * e-mailové fronty, retence a denního souhrnu.
 */


export const MODERATOR_NOTIFICATION_TYPE_LABELS = {
  new_submission_pending: 'Nový návrh ve frontě',
  submission_flagged: 'Podezřelý návrh',
  new_report: 'Nové nahlášení',
  high_priority_report: 'Hlášení s vysokou prioritou',
  moderator_digest: 'Souhrn fronty',
  submission_approved: 'Návrh schválen',
  submission_rejected: 'Návrh zamítnut',
  submission_changes_requested: 'Vyžádané změny',
  new_route_in_watched_area: 'Nová cesta ve sledované oblasti',
  route_updated: 'Sledovaná cesta upravena',
  report_resolved: 'Nahlášení vyřešeno',
  mention: 'Zmínka v komentáři',
};

/** O12: inbox moderátora. Volá se při refreshi i při polling tiku. */

/** O12: inbox moderátora. Volá se při refreshi i při polling tiku. */
export async function loadModeratorNotifications() {
  if (!canCurrentUserReviewSubmissions()) {
    return;
  }

  try {
    const payload = await fetchJson(
      `/admin/api/notifications?${new URLSearchParams({
        audience: state.moderatorNotificationAudience,
        unread_only: state.moderatorNotificationUnreadOnly ? '1' : '0',
        limit: '50',
      })}`
    );
    state.moderatorNotifications = Array.isArray(payload?.items) ? payload.items : [];
    state.moderatorNotificationsLinked = payload?.linkedAppUser !== false;
    renderModeratorNotifications();
  } catch (error) {
    showFlash('error', `Notifikace se nepodařilo načíst. ${error.message}`);
  }
}

export function renderModeratorNotifications() {
  if (!elements.notificationsList) {
    return;
  }

  const items = state.moderatorNotifications || [];
  const unreadCount = items.filter((item) => !item.read).length;
  state.moderatorNotificationUnreadCount = unreadCount;

  if (elements.notificationsTabBadge) {
    elements.notificationsTabBadge.hidden = unreadCount === 0;
    elements.notificationsTabBadge.textContent = String(unreadCount);
  }

  if (elements.notificationsFrequency) {
    const frequency = state.moderatorNotificationPreferences?.moderatorFrequency || 'immediate';
    elements.notificationsFrequency.value = frequency;
    elements.notificationsFrequency.disabled = !state.moderatorNotificationsLinked;
  }
  const isAdminRole = state.session?.user?.role === 'admin';
  if (elements.notificationsDigestRunButton) {
    elements.notificationsDigestRunButton.hidden = !isAdminRole;
  }
  if (elements.notificationsRetentionRunButton) {
    elements.notificationsRetentionRunButton.hidden = !isAdminRole;
  }
  if (elements.notificationsEmailRunButton) {
    elements.notificationsEmailRunButton.hidden = !isAdminRole || !state.emailQueueStats?.configured;
  }
  if (elements.notificationsEmailMeta) {
    elements.notificationsEmailMeta.textContent = buildEmailQueueLabel(state.emailQueueStats);
    elements.notificationsEmailMeta.className =
      state.emailQueueStats && !state.emailQueueStats.configured ? 'hint hint-warning' : 'hint';
  }
  if (elements.notificationsReadAllButton) {
    elements.notificationsReadAllButton.disabled = unreadCount === 0;
  }

  if (!state.moderatorNotificationsLinked) {
    elements.notificationsMeta.textContent =
      'K tomuto účtu správce neexistuje účet aplikace se stejným e-mailem, takže nemá schránku notifikací.';
    elements.notificationsMeta.className = 'hint hint-warning';
    elements.notificationsList.innerHTML = '<div class="empty-state">Žádné notifikace.</div>';
    return;
  }

  elements.notificationsMeta.textContent = `Celkem ${items.length} · nepřečtených ${unreadCount}`;
  elements.notificationsMeta.className = unreadCount > 0 ? 'hint hint-warning' : 'hint';

  elements.notificationsList.innerHTML =
    items.length === 0
      ? '<div class="empty-state">Žádné notifikace neodpovídají filtru.</div>'
      : items
          .map((item) => `
    <article class="stack-card ${item.read ? '' : 'is-unread'}">
      <div class="stack-card-header">
        <div>
          <strong>${escapeHtml(item.title || MODERATOR_NOTIFICATION_TYPE_LABELS[item.type] || item.type || '')}</strong>
          <p class="stack-line">${escapeHtml(MODERATOR_NOTIFICATION_TYPE_LABELS[item.type] || item.type || '')}</p>
        </div>
        <span class="row-subtitle">${escapeHtml(formatTimestamp(item.createdAt || ''))}</span>
      </div>
      <p class="stack-line">${escapeHtml(item.body || '')}</p>
      <p class="stack-line"><span>Průběh:</span> ${escapeHtml(buildNotificationAuditLabel(item))}</p>
      <div class="row-actions">
        ${
          item.read
            ? '<span class="row-subtitle">Přečteno</span>'
            : `<button class="button button-ghost" type="button" data-notification-id="${escapeHtml(item.id || '')}">Označit jako přečtené</button>`
        }
        ${buildModeratorNotificationLink(item)}
      </div>
    </article>
  `)
          .join('');
}

/**
 * O14: audit doručení jedné notifikace - kdy vznikla, kdy se přečetla a kdy
 * na ni uživatel klikl.
 */

/**
 * O14: audit doručení jedné notifikace - kdy vznikla, kdy se přečetla a kdy
 * na ni uživatel klikl.
 */
export function buildNotificationAuditLabel(item) {
  const parts = [`odeslána ${formatTimestamp(item.createdAt || '')}`];
  if (item.readAt) {
    parts.push(`přečtena ${formatTimestamp(item.readAt)}`);
  } else {
    parts.push('nepřečtena');
  }
  if (item.clickedAt) {
    parts.push(`otevřena ${formatTimestamp(item.clickedAt)}`);
  }
  if (item.archivedAt) {
    parts.push(`archivována ${formatTimestamp(item.archivedAt)}`);
  }
  return parts.join(' · ');
}

/** O13: jednoradkovy stav e-mailove fronty pro adminovi. */

/** O13: jednoradkovy stav e-mailove fronty pro adminovi. */
export function buildEmailQueueLabel(stats) {
  if (!stats) {
    return 'E-mailová fronta: stav není k dispozici.';
  }
  if (!stats.configured) {
    return `E-mailová fronta: poskytovatel není nastavený (${stats.reason || 'chybí konfigurace'}). Zprávy čekají ve frontě.`;
  }
  return `E-mailová fronta (${stats.provider}): ve frontě ${Number(stats.pending || 0)}, odesláno ${Number(
    stats.sent || 0
  )}, selhalo ${Number(stats.failed || 0)}.`;
}

export async function runEmailQueueNow() {
  try {
    const payload = await fetchJson('/admin/api/notifications/email-run', { method: 'POST' });
    const queue = payload?.result?.queue || {};
    const digest = payload?.result?.digest || {};
    showFlash(
      'success',
      `E-mailová fronta hotová. Odesláno ${Number(queue.sentCount || 0)}, selhalo ${Number(
        queue.failedCount || 0
      )}, souhrnů zařazeno ${Number(digest.queuedCount || 0)}.`
    );
    const stats = await fetchJson('/admin/api/notifications/email-queue');
    state.emailQueueStats = stats?.stats || null;
    renderModeratorNotifications();
  } catch (error) {
    showFlash('error', `E-mailovou frontu se nepodařilo odeslat. ${error.message}`);
  }
}

export async function runNotificationRetentionNow() {
  try {
    const payload = await fetchJson('/admin/api/notifications/retention-run', { method: 'POST' });
    const archived = Number(payload?.result?.archivedCount || 0);
    const deleted = Number(payload?.result?.deletedCount || 0);
    showFlash('success', `Úklid hotový. Archivováno ${archived}, smazáno ${deleted}.`);
    await loadModeratorNotifications();
  } catch (error) {
    showFlash('error', `Úklid se nepodařilo spustit. ${error.message}`);
  }
}

/** Odkaz na frontu, které se notifikace týká. */

/** Odkaz na frontu, které se notifikace týká. */
export function buildModeratorNotificationLink(item) {
  const payload = item.payload || {};
  if (payload.submissionId) {
    return '<span class="row-subtitle">Záložka Návrhy ke schválení</span>';
  }
  if (payload.reportId) {
    return '<span class="row-subtitle">Záložka Hlášení</span>';
  }
  return '';
}

export async function markModeratorNotificationRead(notificationId) {
  if (!notificationId) {
    return;
  }

  try {
    await fetchJson(`/admin/api/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
    await loadModeratorNotifications();
  } catch (error) {
    showFlash('error', `Notifikaci se nepodařilo označit. ${error.message}`);
  }
}

export async function markAllModeratorNotificationsRead() {
  try {
    await fetchJson('/admin/api/notifications/read-all', { method: 'PATCH' });
    await loadModeratorNotifications();
    showFlash('success', 'Všechny notifikace jsou označené jako přečtené.');
  } catch (error) {
    showFlash('error', `Označení se nepodařilo. ${error.message}`);
  }
}

export async function saveModeratorNotificationFrequency() {
  const frequency = elements.notificationsFrequency.value || 'immediate';
  try {
    const payload = await fetchJson('/admin/api/notifications/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moderator_frequency: frequency }),
    });
    state.moderatorNotificationPreferences = payload?.preferences || null;
    renderModeratorNotifications();
    showFlash('success', 'Frekvence notifikací je uložená.');
  } catch (error) {
    showFlash('error', `Frekvenci se nepodařilo uložit. ${error.message}`);
  }
}

export async function runModeratorDigestNow() {
  try {
    const payload = await fetchJson('/admin/api/notifications/digest-run', { method: 'POST' });
    const sent = Number(payload?.result?.sentCount || 0);
    showFlash(
      'success',
      sent > 0 ? `Souhrn odeslán ${sent} moderátorům.` : 'Není co poslat - fronta je od posledního souhrnu prázdná.'
    );
    await loadModeratorNotifications();
  } catch (error) {
    showFlash('error', `Souhrn se nepodařilo poslat. ${error.message}`);
  }
}

/**
 * Polling inboxu. Websocket by tu byl navíc - stav se mění v řádu minut
 * a poll běží jen když je admin přihlášený a okno aktivní.
 */

/**
 * Polling inboxu. Websocket by tu byl navíc - stav se mění v řádu minut
 * a poll běží jen když je admin přihlášený a okno aktivní.
 */
export const MODERATOR_NOTIFICATION_POLL_MS = 45000;

export let moderatorNotificationPollTimer = null;

export function startModeratorNotificationPolling() {
  if (moderatorNotificationPollTimer) {
    return;
  }

  moderatorNotificationPollTimer = window.setInterval(() => {
    if (!state.token || document.hidden || !canCurrentUserReviewSubmissions()) {
      return;
    }
    void loadModeratorNotifications();
  }, MODERATOR_NOTIFICATION_POLL_MS);
}

export function stopModeratorNotificationPolling() {
  if (moderatorNotificationPollTimer) {
    window.clearInterval(moderatorNotificationPollTimer);
    moderatorNotificationPollTimer = null;
  }
}
