/**
 * Veřejný katalog cest.
 *
 * Čte stejné endpointy jako mobil (`GET /catalog/*`), jen bez přihlášení —
 * proto se v odpovědích nevrací nic osobního (`my_rating` a spol. jsou null).
 * Žádný build step, žádný framework: stejný přístup jako zbytek webu.
 *
 * Stav drží adresa (`?q=&area=&type=&page=`), takže hledání jde poslat
 * odkazem a zpětné tlačítko dělá, co má.
 */

const PAGE_SIZE = 50;

const state = {
  routes: [],
  total: 0,
  page: 0,
  areas: [],
  selectedId: null,
  mapReady: false,
  mapVisible: false,
  mapyApiKey: '',
};

const el = {};

function cacheElements() {
  const ids = [
    'f-query', 'f-area', 'f-type', 'f-grade', 'f-described', 'f-reset',
    'result-count', 'tree', 'detail', 'pager', 'pager-prev', 'pager-next',
    'pager-info', 'map', 'map-card', 'map-toggle', 'map-note',
  ];
  for (const id of ids) {
    el[id] = document.getElementById(id);
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Server odpověděl ${response.status}`);
  }
  return response.json();
}

/* ---------- adresa ---------- */

function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  el['f-query'].value = params.get('q') || '';
  el['f-area'].value = params.get('area') || '';
  el['f-type'].value = params.get('type') || '';
  el['f-grade'].value = params.get('grade') || '';
  el['f-described'].checked = params.get('described') === '1';
  state.page = Math.max(0, Number.parseInt(params.get('page'), 10) - 1 || 0);
  state.selectedId = params.get('cesta') || null;
}

function writeUrlState({ replace = false } = {}) {
  const params = new URLSearchParams();
  if (el['f-query'].value.trim()) params.set('q', el['f-query'].value.trim());
  if (el['f-area'].value) params.set('area', el['f-area'].value);
  if (el['f-type'].value) params.set('type', el['f-type'].value);
  if (el['f-grade'].value) params.set('grade', el['f-grade'].value);
  if (el['f-described'].checked) params.set('described', '1');
  if (state.page > 0) params.set('page', String(state.page + 1));
  if (state.selectedId) params.set('cesta', state.selectedId);

  const url = params.toString() ? `?${params}` : window.location.pathname;
  if (replace) {
    window.history.replaceState(null, '', url);
  } else {
    window.history.pushState(null, '', url);
  }
}

/* ---------- data ---------- */

function buildQuery() {
  const params = new URLSearchParams();
  if (el['f-query'].value.trim()) params.set('q', el['f-query'].value.trim());
  if (el['f-area'].value) params.set('area_ids', el['f-area'].value);
  if (el['f-type'].value) params.set('type', el['f-type'].value);
  if (el['f-grade'].value) params.set('grade_system', el['f-grade'].value);
  if (el['f-described'].checked) params.set('has_description', 'true');
  params.set('limit', String(PAGE_SIZE));
  params.set('offset', String(state.page * PAGE_SIZE));
  return params.toString();
}

async function loadAreas() {
  try {
    const data = await getJson('/catalog/areas');
    state.areas = data.items || [];
    el['f-area'].innerHTML =
      '<option value="">Všechny</option>' +
      state.areas
        .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)} (${a.routeCount})</option>`)
        .join('');
  } catch (error) {
    console.warn('[katalog] oblasti se nepodařilo načíst', error);
  }
}

async function loadRoutes() {
  el['result-count'].textContent = 'Načítám…';
  try {
    const data = await getJson(`/catalog/routes?${buildQuery()}`);
    state.routes = data.items || [];
    state.total = typeof data.total === 'number' ? data.total : state.routes.length;
    renderTree();
    renderPager();
    fillFilterOptions();
    renderResultCount();
    if (state.mapVisible) {
      renderMap();
    }
  } catch (error) {
    el['tree'].innerHTML = `<p class="muted">Katalog se nepodařilo načíst: ${escapeHtml(error.message)}</p>`;
    el['result-count'].textContent = '';
  }
}

/**
 * Nabídky typu a systému obtížnosti se plní z toho, co katalog opravdu
 * obsahuje. Pevný seznam by nabízel volby, které nic nevrátí.
 */
function fillFilterOptions() {
  const fill = (select, values, label) => {
    const current = select.value;
    const options = [...new Set(values.filter(Boolean))].sort();
    if (!options.length) return;
    select.innerHTML =
      `<option value="">${label}</option>` +
      options.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    select.value = current;
  };
  fill(el['f-type'], state.routes.map((i) => i.route?.type), 'Všechny');
  fill(el['f-grade'], state.routes.map((i) => i.route?.grade_system), 'Všechny systémy');
}

function renderResultCount() {
  const from = state.total === 0 ? 0 : state.page * PAGE_SIZE + 1;
  const to = Math.min(state.total, (state.page + 1) * PAGE_SIZE);
  el['result-count'].textContent = state.total === 0
    ? 'Nic nenalezeno'
    : `${from}–${to} z ${state.total} cest`;
}

/* ---------- strom ---------- */

function groupRoutes(items) {
  const areas = new Map();
  for (const item of items) {
    const areaName = item.area?.name || 'Bez oblasti';
    if (!areas.has(areaName)) areas.set(areaName, new Map());
    const groups = areas.get(areaName);
    // Skála a sektor jsou nepovinné, takže se slévají do jednoho popisku.
    const parts = [item.crag?.name, item.sector?.name].filter(Boolean);
    const groupName = parts.length ? parts.join(' · ') : 'Bez sektoru';
    if (!groups.has(groupName)) groups.set(groupName, []);
    groups.get(groupName).push(item);
  }
  return areas;
}

function renderTree() {
  if (!state.routes.length) {
    el['tree'].innerHTML = '<p class="muted">Žádná cesta neodpovídá filtrům.</p>';
    return;
  }

  const areas = groupRoutes(state.routes);
  const openAll = areas.size <= 3;
  let html = '';
  for (const [areaName, groups] of areas) {
    const areaCount = [...groups.values()].reduce((sum, list) => sum + list.length, 0);
    html += `<details class="tree-area" ${openAll ? 'open' : ''}>`;
    html += `<summary>${escapeHtml(areaName)}<span class="tree-count">${areaCount}</span></summary>`;
    for (const [groupName, list] of groups) {
      html += `<details class="tree-group" ${openAll ? 'open' : ''}>`;
      html += `<summary>${escapeHtml(groupName)}<span class="tree-count">${list.length}</span></summary>`;
      for (const item of list) {
        const grade = item.route?.grade || '—';
        const meta = [item.route?.type, item.route?.description ? 'popis' : null].filter(Boolean).join(' · ');
        html += `<button class="route-row" type="button" data-id="${escapeHtml(item.id)}"`;
        html += ` aria-current="${item.id === state.selectedId}">`;
        html += `<span class="route-grade">${escapeHtml(grade)}</span>`;
        html += `<span>${escapeHtml(item.route?.name || 'Bez názvu')}</span>`;
        html += `<span class="route-meta">${escapeHtml(meta)}</span>`;
        html += '</button>';
      }
      html += '</details>';
    }
    html += '</details>';
  }
  el['tree'].innerHTML = html;
}

function renderPager() {
  const pages = Math.ceil(state.total / PAGE_SIZE);
  el['pager'].hidden = pages <= 1;
  el['pager-info'].textContent = `Stránka ${state.page + 1} z ${pages}`;
  el['pager-prev'].disabled = state.page === 0;
  el['pager-next'].disabled = state.page + 1 >= pages;
}

/* ---------- detail ---------- */

async function selectRoute(id) {
  state.selectedId = id;
  for (const row of el['tree'].querySelectorAll('.route-row')) {
    row.setAttribute('aria-current', String(row.dataset.id === id));
  }
  writeUrlState();
  el['detail'].innerHTML = '<p class="muted">Načítám…</p>';

  try {
    const [{ item }, photos] = await Promise.all([
      getJson(`/catalog/routes/${encodeURIComponent(id)}`),
      getJson(`/catalog/routes/${encodeURIComponent(id)}/photos`).catch(() => ({ items: [] })),
    ]);
    renderDetail(item, photos.items || []);
  } catch (error) {
    el['detail'].innerHTML = `<p class="muted">Cestu se nepodařilo načíst: ${escapeHtml(error.message)}</p>`;
  }
}

function renderDetail(item, photos) {
  const route = item.route || {};
  const quality = item.quality || {};
  const signals = item.community_signals || {};

  const badges = [];
  if ((signals.confirm_total || 0) > 0) badges.push('<span class="badge">Potvrzeno komunitou</span>');
  if (quality.publisher_verification_status === 'verified') badges.push('<span class="badge">Ověřený publisher</span>');
  if (signals.disputed) badges.push('<span class="badge warn">Potřebuje kontrolu</span>');

  const facts = [
    ['Obtížnost', [route.grade, route.grade_system].filter(Boolean).join(' · ')],
    ['Typ', route.type],
    ['Oblast', item.area?.name],
    ['Skála', item.crag?.name],
    ['Sektor', item.sector?.name],
    ['Skála / povrch', route.rock_type],
    ['Přidal', route.uploaded_by_name || route.author_name],
  ].filter(([, value]) => value);

  let html = '';
  if (photos.length) {
    html += '<div class="detail-photos">';
    for (const photo of photos.slice(0, 8)) {
      html += `<img src="/catalog/photos/${encodeURIComponent(photo.id)}/file?variant=full"`;
      html += ` alt="${escapeHtml(photo.caption || route.name || 'Fotka cesty')}" loading="lazy" />`;
    }
    html += '</div>';
  }

  html += `<h2>${escapeHtml(route.name || 'Bez názvu')}</h2>`;
  if (badges.length) html += `<div class="badge-row">${badges.join('')}</div>`;

  html += '<dl class="detail-facts">';
  for (const [label, value] of facts) {
    html += `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`;
  }
  html += '</dl>';

  if (route.description) {
    html += `<p>${escapeHtml(route.description)}</p>`;
  }

  const rating = item.rating_summary || {};
  if (rating.rating_count > 0) {
    html += `<p class="muted">Hodnocení ${Number(rating.average_rating).toFixed(1)} z 5`;
    html += ` (${rating.rating_count}×)</p>`;
  }

  html += '<p class="muted">Zapsat výstup, uložit si cestu nebo navrhnout opravu jde v aplikaci.</p>';
  html += '<a class="app-cta" href="https://play.google.com/store/apps/details?id=app.cragindex.mobile">';
  html += 'Otevřít v aplikaci</a>';

  el['detail'].innerHTML = html;
}

/* ---------- mapa ---------- */

async function setupMap() {
  try {
    const config = await getJson('/katalog/config');
    state.mapyApiKey = config.mapyApiKey || '';
  } catch {
    state.mapyApiKey = '';
  }

  el['map-card'].hidden = false;
  if (!state.mapyApiKey) {
    // Bez klíče mapu nenabízíme vůbec, ať se neklepe na tlačítko, které
    // skončí prázdným šedým obdélníkem.
    el['map-toggle'].hidden = true;
    el['map-note'].hidden = false;
    el['map-note'].textContent =
      'Mapa je dočasně nedostupná — serveru chybí klíč k mapovým podkladům.';
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = src;
    tag.onload = resolve;
    tag.onerror = () => reject(new Error(`Nepodařilo se načíst ${src}`));
    document.head.appendChild(tag);
  });
}

async function ensureLeaflet() {
  if (window.L) return;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  document.head.appendChild(css);
  await loadScript('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
}

let mapInstance = null;
let markerLayer = null;

async function renderMap() {
  if (!state.mapyApiKey) return;
  await ensureLeaflet();

  if (!mapInstance) {
    mapInstance = window.L.map(el['map']).setView([49.8, 15.5], 7);
    window.L.tileLayer(
      `https://api.mapy.com/v1/maptiles/basic/256/{z}/{x}/{y}?apikey=${encodeURIComponent(state.mapyApiKey)}`,
      { attribution: '<a href="https://api.mapy.com/copyright" target="_blank">Mapy.com</a>', maxZoom: 19 }
    ).addTo(mapInstance);
    markerLayer = window.L.layerGroup().addTo(mapInstance);
  }

  markerLayer.clearLayers();
  const points = [];
  for (const item of state.routes) {
    // Souřadnice má častěji sektor nebo skála než cesta sama.
    const lat = item.route?.latitude ?? item.sector?.latitude ?? item.crag?.latitude ?? item.area?.latitude;
    const lon = item.route?.longitude ?? item.sector?.longitude ?? item.crag?.longitude ?? item.area?.longitude;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    points.push([lat, lon]);
    window.L.marker([lat, lon])
      .bindPopup(`<strong>${escapeHtml(item.route?.name || '')}</strong><br>${escapeHtml(item.route?.grade || '')}`)
      .on('click', () => selectRoute(item.id))
      .addTo(markerLayer);
  }

  el['map-note'].hidden = points.length > 0;
  if (!points.length) {
    el['map-note'].textContent = 'Žádná z vyfiltrovaných cest nemá souřadnice.';
  } else {
    mapInstance.fitBounds(points, { padding: [30, 30], maxZoom: 14 });
  }
  // Mapa se kreslí do schovaného prvku špatně, tohle ji po zobrazení srovná.
  setTimeout(() => mapInstance.invalidateSize(), 0);
}

/* ---------- události ---------- */

let searchTimer = null;

function onFilterChange({ immediate = false } = {}) {
  window.clearTimeout(searchTimer);
  const run = () => {
    state.page = 0;
    writeUrlState();
    loadRoutes();
  };
  if (immediate) run();
  else searchTimer = window.setTimeout(run, 250);
}

function bindEvents() {
  el['f-query'].addEventListener('input', () => onFilterChange());
  for (const id of ['f-area', 'f-type', 'f-grade', 'f-described']) {
    el[id].addEventListener('change', () => onFilterChange({ immediate: true }));
  }

  el['f-reset'].addEventListener('click', () => {
    el['f-query'].value = '';
    el['f-area'].value = '';
    el['f-type'].value = '';
    el['f-grade'].value = '';
    el['f-described'].checked = false;
    onFilterChange({ immediate: true });
  });

  el['tree'].addEventListener('click', (event) => {
    const row = event.target.closest('.route-row');
    if (row) selectRoute(row.dataset.id);
  });

  el['pager-prev'].addEventListener('click', () => {
    if (state.page === 0) return;
    state.page -= 1;
    writeUrlState();
    loadRoutes();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  el['pager-next'].addEventListener('click', () => {
    state.page += 1;
    writeUrlState();
    loadRoutes();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  el['map-toggle'].addEventListener('click', async () => {
    state.mapVisible = !state.mapVisible;
    el['map'].hidden = !state.mapVisible;
    el['map-toggle'].textContent = state.mapVisible ? 'Skrýt mapu' : 'Zobrazit mapu';
    el['map-toggle'].setAttribute('aria-expanded', String(state.mapVisible));
    if (state.mapVisible) await renderMap();
  });

  window.addEventListener('popstate', () => {
    readUrlState();
    loadRoutes().then(() => {
      if (state.selectedId) selectRoute(state.selectedId);
    });
  });
}

async function start() {
  cacheElements();
  bindEvents();
  readUrlState();
  await loadAreas();
  await loadRoutes();
  setupMap();
  if (state.selectedId) await selectRoute(state.selectedId);
}

start();
