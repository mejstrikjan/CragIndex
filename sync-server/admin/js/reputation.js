import {
  canCurrentUserReviewSubmissions,
  escapeHtml,
  fetchJson,
  showFlash,
  state,
} from './core.js';
import { elements } from './elements.js';

/**
 * Reputace publisherů a doporučení k ověření.
 *
 * Dřív byla přilepená dovnitř review fronty, i když je to jiná agenda -
 * tohle je rozhodnutí o člověku, ne o jednom návrhu.
 */


/** O8: seznam publisherů s doporučením k ověření. */
export async function loadPublisherReputations() {
  if (!canCurrentUserReviewSubmissions()) {
    return;
  }

  try {
    const payload = await fetchJson(
      `/admin/api/publisher-reputation?${new URLSearchParams({
        recommended: state.reputationFilter === 'recommended' ? '1' : '0',
        limit: '50',
      })}`
    );
    state.publisherReputations = Array.isArray(payload?.items) ? payload.items : [];
    renderPublisherReputations();
  } catch (error) {
    showFlash('error', `Reputaci přispěvatelů se nepodařilo načíst. ${error.message}`);
  }
}

export function renderPublisherReputations() {
  if (!elements.reputationList) {
    return;
  }

  const items = state.publisherReputations || [];
  elements.reputationFilter.value = state.reputationFilter;
  elements.reputationMeta.textContent =
    state.reputationFilter === 'recommended'
      ? `Doporučených k ověření: ${items.length}`
      : `Přispěvatelů v seznamu: ${items.length}`;

  elements.reputationList.innerHTML =
    items.length === 0
      ? '<div class="empty-state">Nikdo zatím nesplňuje podmínky pro doporučení.</div>'
      : items
          .map((item) => `
    <article class="stack-card">
      <div class="stack-card-header">
        <div>
          <strong>${escapeHtml(item.username || item.userId || '')}</strong>
          <p class="stack-line">${escapeHtml(item.level?.label || '')} · ${escapeHtml(item.email || '')}</p>
        </div>
        ${
          item.verificationStatus === 'verified'
            ? '<span class="row-subtitle">Ověřený</span>'
            : `<button class="button button-ghost" type="button" data-verify-user-id="${escapeHtml(item.userId || '')}">Ověřit přispěvatele</button>`
        }
      </div>
      <p class="stack-line"><span>Návrhy:</span> ${escapeHtml(buildReputationStatsLabel(item))}</p>
      <p class="stack-line"><span>Komunita:</span> ${escapeHtml(buildReputationCommunityLabel(item))}</p>
      <p class="stack-line"><span>Doporučení:</span> ${escapeHtml(
        (item.recommendation?.reasons || []).join(' ') || '—'
      )}</p>
    </article>
  `)
          .join('');
}

export function buildReputationStatsLabel(item) {
  const stats = item.stats || {};
  const parts = [
    `${Number(stats.approvedCount || 0)} schválených`,
    `${Number(stats.changesRequestedCount || 0)} k úpravě`,
    `${Number(stats.rejectedCount || 0)} zamítnutých`,
    `${Number(stats.pendingCount || 0)} ve frontě`,
  ];
  if (stats.approvalRate !== null && stats.approvalRate !== undefined) {
    parts.push(`úspěšnost ${Math.round(Number(stats.approvalRate) * 100)} %`);
  }
  return parts.join(' · ');
}

export function buildReputationCommunityLabel(item) {
  const stats = item.stats || {};
  return [
    `${Number(stats.communityConfirmCount || 0)}× potvrzeno`,
    `${Number(stats.communityDisputeCount || 0)}× rozpor`,
    `${Number(stats.openReportCount || 0)} otevřených nahlášení`,
    `${Number(stats.describedRouteCount || 0)}/${Number(stats.ownedRouteCount || 0)} cest s popisem`,
  ].join(' · ');
}

/**
 * Ověření jde přes existující account endpoint (vyžaduje roli admin),
 * reputace je jen podklad pro rozhodnutí.
 */

/**
 * Ověření jde přes existující account endpoint (vyžaduje roli admin),
 * reputace je jen podklad pro rozhodnutí.
 */
export async function verifyPublisher(userId) {
  if (!userId) {
    return;
  }

  const item = (state.publisherReputations || []).find((entry) => entry.userId === userId);
  if (!item) {
    return;
  }
  if (state.session?.user?.role !== 'admin') {
    showFlash('error', 'Ověřit přispěvatele může jen správce. Moderátor vidí jen doporučení.');
    return;
  }

  try {
    await fetchJson(`/admin/api/accounts/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: item.username || userId,
        email: item.email || userId,
        verificationStatus: 'verified',
      }),
    });
    showFlash('success', `Přispěvatel ${item.username || userId} je ověřený.`);
    await loadPublisherReputations();
  } catch (error) {
    showFlash('error', `Ověření se nepodařilo. ${error.message}`);
  }
}
