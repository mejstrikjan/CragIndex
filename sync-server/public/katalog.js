/**
 * Veřejný katalog cest.
 *
 * Čte stejné endpointy jako mobil (`GET /catalog/*`), jen bez přihlášení —
 * proto se v odpovědích nevrací nic osobního (`my_rating` a spol. jsou null).
 * Žádný build step, žádný framework: stejný přístup jako zbytek webu.
 *
 * Rozložení je pracovní plocha: tabulka cest v boxu s vlastním scrollem,
 * vedle ní panel s detailem a mapou. Stránka jako celek se na širokém
 * displeji neposouvá.
 *
 * Stav drží adresa (`?q=&area=&type=&page=&cesta=`), takže hledání jde
 * poslat odkazem a zpětné tlačítko dělá, co má.
 */

const PAGE_SIZE = 100;
const PLAY_URL = 'https://play.google.com/store/apps/details?id=app.cragindex.mobile';

const state = {
  routes: [],
  total: 0,
  page: 0,
  areas: [],
  selectedId: null,
  tab: 'detail',
  mapyApiKey: '',
};

const el = {};

function cacheElements() {
  const ids = [
    'f-query', 'f-area', 'f-type', 'f-grade', 'f-described', 'f-reset',
    'result-count', 'rows', 'table-scroll', 'table-empty', 'detail', 'side',
    'pager', 'pager-prev', 'pager-next', 'pager-info',
    'tab-detail', 'tab-map', 'map-pane', 'map', 'map-note',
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
    const current = el['f-area'].value;
    el['f-area'].innerHTML =
      '<option value="">Všechny</option>' +
      state.areas
        .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)} (${a.routeCount})</option>`)
        .join('');
    el['f-area'].value = current;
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
    renderRows();
    renderPager();
    fillFilterOptions();
    renderResultCount();
    if (state.tab === 'map') {
      renderMap();
    }
  } catch (error) {
    el['rows'].innerHTML = '';
    showTableMessage(`Katalog se nepodařilo načíst: ${error.message}`);
    el['pager'].hidden = true;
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
    const options = [...new Set([...values, current].filter(Boolean))].sort();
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
    : `${from}–${to} z ${state.total}`;
}

/* ---------- tabulka ---------- */

function showTableMessage(text) {
  el['table-empty'].textContent = text;
  el['table-empty'].hidden = !text;
}

/**
 * Server řadí podle oblasti, skály, sektoru a názvu, takže stačí vložit
 * řádek s oblastí pokaždé, když se změní - bez dalšího seskupování.
 */
function renderRows() {
  if (!state.routes.length) {
    el['rows'].innerHTML = '';
    showTableMessage('Žádná cesta neodpovídá filtrům.');
    return;
  }

  showTableMessage('');
  let html = '';
  let lastArea = null;
  for (const item of state.routes) {
    const areaName = item.area?.name || 'Bez oblasti';
    if (areaName !== lastArea) {
      html += `<tr class="group-row"><th colspan="5" scope="colgroup">${escapeHtml(areaName)}</th></tr>`;
      lastArea = areaName;
    }

    const route = item.route || {};
    // Skála a sektor jsou nepovinné, takže se slévají do jednoho sloupce.
    const place = [item.crag?.name, item.sector?.name].filter(Boolean).join(' · ');
    const name = route.name || 'Bez názvu';
    html += `<tr class="route-row" data-id="${escapeHtml(item.id)}" aria-selected="${item.id === state.selectedId}">`;
    html += `<td class="c-grade">${escapeHtml(route.grade || '—')}</td>`;
    html += `<td><button class="row-btn" type="button" title="${escapeHtml(name)}">${escapeHtml(name)}</button></td>`;
    html += `<td class="c-sector" title="${escapeHtml(place)}">${escapeHtml(place || '—')}</td>`;
    html += `<td class="c-type">${escapeHtml(route.type || '—')}</td>`;
    html += `<td class="c-desc">${route.description ? '<span title="Cesta má popis">✓</span>' : ''}</td>`;
    html += '</tr>';
  }
  el['rows'].innerHTML = html;
}

function markSelectedRow({ reveal = false } = {}) {
  for (const row of el['rows'].querySelectorAll('.route-row')) {
    const selected = row.dataset.id === state.selectedId;
    row.setAttribute('aria-selected', String(selected));
    if (selected && reveal) {
      row.scrollIntoView({ block: 'nearest' });
    }
  }
}

function renderPager() {
  const pages = Math.ceil(state.total / PAGE_SIZE);
  el['pager'].hidden = pages <= 1;
  el['pager-info'].textContent = `Stránka ${state.page + 1} z ${pages}`;
  el['pager-prev'].disabled = state.page === 0;
  el['pager-next'].disabled = state.page + 1 >= pages;
}

function goToPage(page) {
  state.page = page;
  writeUrlState();
  loadRoutes();
  el['table-scroll'].scrollTop = 0;
}

/* ---------- boční panel ---------- */

function showTab(tab) {
  state.tab = tab;
  const isMap = tab === 'map';
  el['tab-detail'].setAttribute('aria-selected', String(!isMap));
  el['tab-map'].setAttribute('aria-selected', String(isMap));
  el['detail'].hidden = isMap;
  el['map-pane'].hidden = !isMap;
  if (isMap) {
    renderMap();
  }
}

/**
 * Pod sebou naskládané rozložení (úzký displej) má detail až pod tabulkou,
 * takže by výběr cesty nebyl vidět. Na širokém je panel vedle a nic se
 * posouvat nemusí.
 */
function revealSidePanel() {
  if (window.matchMedia('(max-width: 899px)').matches) {
    el['side'].scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function selectRoute(id, { push = true, switchTab = true, reveal = false } = {}) {
  state.selectedId = id;
  markSelectedRow({ reveal });
  if (push) writeUrlState();
  if (switchTab) {
    showTab('detail');
    revealSidePanel();
  }
  el['detail'].innerHTML = '<p class="muted">Načítám…</p>';

  try {
    const [{ item }, photos] = await Promise.all([
      getJson(`/catalog/routes/${encodeURIComponent(id)}`),
      getJson(`/catalog/routes/${encodeURIComponent(id)}/photos`).catch(() => ({ items: [] })),
    ]);
    // Mezitím mohl uživatel kliknout jinam; starší odpověď nesmí přepsat novější.
    if (state.selectedId !== id) return;
    renderDetail(item, photos.items || []);
  } catch (error) {
    if (state.selectedId !== id) return;
    el['detail'].innerHTML = `<p class="muted">Cestu se nepodařilo načíst: ${escapeHtml(error.message)}</p>`;
  }
}

function clearDetail() {
  el['detail'].innerHTML = '<p class="muted">Vyberte cestu v seznamu.</p>';
}

function formatCoordinate(value) {
  return typeof value === 'number' ? value.toFixed(5) : null;
}

function renderDetail(item, photos) {
  const route = item.route || {};
  const quality = item.quality || {};
  const signals = item.community_signals || {};

  const badges = [];
  if ((signals.confirm_total || 0) > 0) badges.push('<span class="badge">Potvrzeno komunitou</span>');
  if (quality.publisher_verification_status === 'verified') badges.push('<span class="badge">Ověřený publisher</span>');
  if (signals.disputed) badges.push('<span class="badge warn">Potřebuje kontrolu</span>');

  const lat = formatCoordinate(route.latitude);
  const lon = formatCoordinate(route.longitude);
  const rating = item.rating_summary || {};

  const facts = [
    ['Obtížnost', [route.grade, route.grade_system].filter(Boolean).join(' · ')],
    ['Typ', route.type],
    ['Skála / povrch', route.rock_type],
    ['Souřadnice', lat && lon ? `${lat}, ${lon}` : null, 'mono'],
    ['Hodnocení', rating.rating_count > 0
      ? `${Number(rating.average_rating).toFixed(1)} z 5 (${rating.rating_count}×)`
      : null],
    ['Přidal', route.uploaded_by_name || route.author_name],
  ].filter(([, value]) => value);

  const crumbs = [item.area?.name, item.crag?.name, item.sector?.name].filter(Boolean);

  let html = '<div class="detail-head">';
  html += `<span class="grade-chip">${escapeHtml(route.grade || '—')}</span>`;
  html += `<div><h2>${escapeHtml(route.name || 'Bez názvu')}</h2>`;
  if (crumbs.length) {
    html += `<p class="crumbs">${crumbs.map(escapeHtml).join(' › ')}</p>`;
  }
  html += '</div></div>';

  if (badges.length) html += `<div class="badge-row">${badges.join('')}</div>`;

  html += '<dl class="detail-facts">';
  for (const [label, value, className] of facts) {
    html += `<dt>${escapeHtml(label)}</dt>`;
    html += `<dd${className ? ` class="${className}"` : ''}>${escapeHtml(value)}</dd>`;
  }
  html += '</dl>';

  if (route.description) {
    html += `<p class="detail-text">${escapeHtml(route.description)}</p>`;
  }

  if (photos.length) {
    html += '<div class="detail-photos">';
    for (const photo of photos.slice(0, 8)) {
      const base = `/catalog/photos/${encodeURIComponent(photo.id)}/file`;
      html += `<a href="${base}?variant=full" target="_blank" rel="noopener">`;
      html += `<img src="${base}?variant=thumb"`;
      html += ` alt="${escapeHtml(photo.caption || route.name || 'Fotka cesty')}" loading="lazy" /></a>`;
    }
    html += '</div>';
  }

  html += '<p class="detail-note">Zapsat výstup, uložit si cestu nebo navrhnout opravu jde v aplikaci.</p>';
  html += `<a class="btn btn-primary btn-sm" href="${PLAY_URL}">Otevřít v aplikaci</a>`;

  el['detail'].innerHTML = html;
  el['detail'].scrollTop = 0;
}

/* ---------- mapa ---------- */

async function setupMap() {
  try {
    const config = await getJson('/katalog/config');
    state.mapyApiKey = config.mapyApiKey || '';
  } catch {
    state.mapyApiKey = '';
  }
  // Bez klíče mapu nenabízíme vůbec, ať se neklepe na záložku, která
  // skončí prázdným šedým obdélníkem.
  el['tab-map'].hidden = !state.mapyApiKey;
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
  try {
    await ensureLeaflet();
  } catch (error) {
    el['map-note'].hidden = false;
    el['map-note'].textContent = `Mapu se nepodařilo načíst: ${error.message}`;
    return;
  }

  if (!mapInstance) {
    mapInstance = window.L.map(el['map']).setView([49.8, 15.5], 7);
    window.L.tileLayer(
      `https://api.mapy.com/v1/maptiles/basic/256/{z}/{x}/{y}?apikey=${encodeURIComponent(state.mapyApiKey)}`,
      { attribution: '<a href="https://api.mapy.com/copyright" target="_blank">Mapy.com</a>', maxZoom: 19 }
    ).addTo(mapInstance);
    markerLayer = window.L.layerGroup().addTo(mapInstance);
  }

  // Mapa se do schovaného prvku kreslí špatně; velikost se musí přepočítat
  // dřív, než se podle ní počítá výřez.
  mapInstance.invalidateSize();

  markerLayer.clearLayers();
  const points = [];
  for (const item of state.routes) {
    // Souřadnice má častěji sektor nebo skála než cesta sama.
    const lat = item.route?.latitude ?? item.sector?.latitude ?? item.crag?.latitude ?? item.area?.latitude;
    const lon = item.route?.longitude ?? item.sector?.longitude ?? item.crag?.longitude ?? item.area?.longitude;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    points.push([lat, lon]);
    window.L.marker([lat, lon])
      .bindPopup(
        `<strong>${escapeHtml(item.route?.name || '')}</strong> ${escapeHtml(item.route?.grade || '')}<br>` +
        `<button class="popup-link" type="button" data-id="${escapeHtml(item.id)}">Zobrazit detail</button>`
      )
      // Klepnutí na špendlík cestu označí v tabulce, ale z mapy neodskočí.
      .on('click', () => selectRoute(item.id, { switchTab: false, reveal: true }))
      .addTo(markerLayer);
  }

  el['map-note'].hidden = points.length > 0;
  if (!points.length) {
    el['map-note'].textContent = 'Žádná z vypsaných cest nemá souřadnice.';
  } else {
    mapInstance.fitBounds(points, { padding: [30, 30], maxZoom: 14 });
  }
}

/* ---------- události ---------- */

let searchTimer = null;

function onFilterChange({ immediate = false } = {}) {
  window.clearTimeout(searchTimer);
  const run = () => {
    state.page = 0;
    writeUrlState();
    loadRoutes();
    el['table-scroll'].scrollTop = 0;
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

  el['rows'].addEventListener('click', (event) => {
    const row = event.target.closest('.route-row');
    if (row) selectRoute(row.dataset.id);
  });

  // Šipky nahoru a dolů přecházejí mezi cestami jako v tabulkovém editoru.
  el['rows'].addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...el['rows'].querySelectorAll('.row-btn')];
    const index = buttons.indexOf(document.activeElement);
    if (index === -1) return;
    const next = buttons[index + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  });

  el['pager-prev'].addEventListener('click', () => {
    if (state.page > 0) goToPage(state.page - 1);
  });
  el['pager-next'].addEventListener('click', () => goToPage(state.page + 1));

  el['tab-detail'].addEventListener('click', () => showTab('detail'));
  el['tab-map'].addEventListener('click', () => showTab('map'));

  el['map'].addEventListener('click', (event) => {
    const link = event.target.closest('.popup-link');
    if (link) selectRoute(link.dataset.id);
  });

  window.addEventListener('popstate', async () => {
    readUrlState();
    await loadRoutes();
    if (state.selectedId) {
      selectRoute(state.selectedId, { push: false, switchTab: false, reveal: true });
    } else {
      clearDetail();
    }
  });
}

async function start() {
  cacheElements();
  bindEvents();
  // Nabídka oblastí se plní ze serveru, takže hodnota z adresy do ní jde
  // dosadit až potom - proto se adresa čte po načtení oblastí.
  await loadAreas();
  readUrlState();
  await Promise.all([loadRoutes(), setupMap()]);
  if (state.selectedId) {
    await selectRoute(state.selectedId, { push: false, switchTab: false, reveal: true });
  }
}

start();
