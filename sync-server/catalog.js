const fs = require('node:fs/promises');
const path = require('node:path');
const { SyncRequestError } = require('./store');

const CATALOG_FILE_PATH = path.join(__dirname, 'public-route-library.json');

let catalogQueue = Promise.resolve();

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

function enqueueCatalogMutation(task) {
  const nextTask = catalogQueue.then(task, task);
  catalogQueue = nextTask.then(
    () => undefined,
    () => undefined
  );
  return nextTask;
}

async function readCatalogItems() {
  const raw = await fs.readFile(CATALOG_FILE_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new SyncRequestError('Catalog file must contain an array of route entries.', 500);
  }
  return parsed;
}

async function writeCatalogItems(items) {
  await fs.writeFile(CATALOG_FILE_PATH, JSON.stringify(items, null, 2), 'utf8');
}

async function getPublicRouteCatalog(query = '') {
  await catalogQueue;
  const items = await readCatalogItems();
  return cloneValue(filterCatalogItems(items, query));
}

async function listCatalogRoutes() {
  await catalogQueue;
  const items = await readCatalogItems();
  return cloneValue(
    items.slice().sort((left, right) => {
      const leftUpdatedAt = left.route?.updated_at || left.area?.updated_at || '';
      const rightUpdatedAt = right.route?.updated_at || right.area?.updated_at || '';
      if (leftUpdatedAt !== rightUpdatedAt) {
        return rightUpdatedAt.localeCompare(leftUpdatedAt);
      }
      return String(left.route?.name || left.id).localeCompare(String(right.route?.name || right.id), 'cs');
    })
  );
}

async function getCatalogRoute(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new SyncRequestError('Catalog route id must be a non-empty string.');
  }

  await catalogQueue;
  const items = await readCatalogItems();
  const item = items.find((entry) => entry.id === id.trim());
  return item ? cloneValue(item) : null;
}

async function upsertCatalogRoute(input, existingId = null) {
  return enqueueCatalogMutation(async () => {
    const items = await readCatalogItems();
    const requestedExistingId = typeof existingId === 'string' && existingId.trim() ? existingId.trim() : null;
    const existingIndex = requestedExistingId
      ? items.findIndex((item) => item.id === requestedExistingId)
      : -1;
    const existingItem = existingIndex >= 0 ? items[existingIndex] : null;
    const normalized = normalizeCatalogEntry(input, existingItem, requestedExistingId);

    const duplicateIndex = items.findIndex((item, index) => item.id === normalized.id && index !== existingIndex);
    if (duplicateIndex >= 0) {
      throw new SyncRequestError(`Catalog route "${normalized.id}" already exists.`);
    }

    if (existingIndex >= 0) {
      items[existingIndex] = normalized;
    } else {
      items.push(normalized);
    }

    await writeCatalogItems(items);
    return cloneValue(normalized);
  });
}

async function deleteCatalogRoute(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new SyncRequestError('Catalog route id must be a non-empty string.');
  }

  return enqueueCatalogMutation(async () => {
    const routeId = id.trim();
    const items = await readCatalogItems();
    const existingIndex = items.findIndex((item) => item.id === routeId);

    if (existingIndex < 0) {
      throw new SyncRequestError(`Catalog route "${routeId}" was not found.`, 404);
    }

    const [removed] = items.splice(existingIndex, 1);
    await writeCatalogItems(items);
    return cloneValue(removed);
  });
}

function filterCatalogItems(items, query = '') {
  const needle = query.trim().toLowerCase();

  if (!needle) {
    return items;
  }

  return items.filter((item) => {
    const haystack = [
      item.id,
      item.route?.name,
      item.route?.grade,
      item.route?.description,
      item.area?.name,
      item.crag?.name,
      item.sector?.name,
      item.source,
      item.route?.indoor_color,
      item.route?.rock_type,
    ]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(' ')
      .toLowerCase();

    return haystack.includes(needle);
  });
}

function normalizeCatalogEntry(input, existingItem, requestedExistingId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new SyncRequestError('Catalog route body must be an object.');
  }

  const now = new Date().toISOString();
  const existing = existingItem || null;

  const areaRaw = ensureRecordObject(input.area, 'Catalog route area');
  const routeRaw = ensureRecordObject(input.route, 'Catalog route route');
  const cragRaw = normalizeOptionalRecord(input.crag);
  const sectorRaw = normalizeOptionalRecord(input.sector);

  const areaName = requireNonEmptyText(areaRaw.name, 'Area name');
  const areaType = requireNonEmptyText(areaRaw.type, 'Area type');
  const routeName = requireNonEmptyText(routeRaw.name, 'Route name');
  const routeType = normalizeText(routeRaw.type) || normalizeText(existing?.route?.type) || areaType;

  const entryId =
    normalizeId(input.id) ||
    normalizeId(existing?.id) ||
    normalizeId(requestedExistingId) ||
    `open-${toSlug(areaName)}-${toSlug(routeName)}`;

  const areaId = normalizeId(areaRaw.id) || normalizeId(existing?.area?.id) || `open-area-${toSlug(areaName)}`;
  const cragId =
    cragRaw && hasMeaningfulRecord(cragRaw)
      ? normalizeId(cragRaw.id) || normalizeId(existing?.crag?.id) || `open-crag-${toSlug(cragRaw.name)}`
      : null;
  const sectorId =
    sectorRaw && hasMeaningfulRecord(sectorRaw)
      ? normalizeId(sectorRaw.id) || normalizeId(existing?.sector?.id) || `open-sector-${toSlug(sectorRaw.name)}`
      : null;

  const area = {
    id: areaId,
    name: areaName,
    type: areaType,
    favorite: Boolean(areaRaw.favorite ?? existing?.area?.favorite ?? false),
    preview_uri: normalizeNullableText(areaRaw.preview_uri, existing?.area?.preview_uri),
    latitude: normalizeNullableNumber(areaRaw.latitude, existing?.area?.latitude),
    longitude: normalizeNullableNumber(areaRaw.longitude, existing?.area?.longitude),
    created_at: normalizeText(areaRaw.created_at) || existing?.area?.created_at || now,
    updated_at: now,
    synced: true,
  };

  const crag =
    cragId && cragRaw && hasMeaningfulRecord(cragRaw)
      ? {
          id: cragId,
          name: requireNonEmptyText(cragRaw.name, 'Crag name'),
          area_id: area.id,
          latitude: normalizeNullableNumber(cragRaw.latitude, existing?.crag?.latitude),
          longitude: normalizeNullableNumber(cragRaw.longitude, existing?.crag?.longitude),
          created_at: normalizeText(cragRaw.created_at) || existing?.crag?.created_at || now,
          updated_at: now,
          synced: true,
        }
      : null;

  const sector =
    sectorId && sectorRaw && hasMeaningfulRecord(sectorRaw)
      ? {
          id: sectorId,
          name: requireNonEmptyText(sectorRaw.name, 'Sector name'),
          crag_id: crag?.id || null,
          area_id: area.id,
          latitude: normalizeNullableNumber(sectorRaw.latitude, existing?.sector?.latitude),
          longitude: normalizeNullableNumber(sectorRaw.longitude, existing?.sector?.longitude),
          created_at: normalizeText(sectorRaw.created_at) || existing?.sector?.created_at || now,
          updated_at: now,
          synced: true,
        }
      : null;

  const route = {
    id: normalizeId(routeRaw.id) || normalizeId(existing?.route?.id) || `open-route-${toSlug(routeName)}`,
    name: routeName,
    grade: normalizeText(routeRaw.grade) || normalizeText(existing?.route?.grade) || '',
    grade_system: normalizeText(routeRaw.grade_system) || normalizeText(existing?.route?.grade_system) || '',
    grade_index: normalizeNullableInteger(routeRaw.grade_index, existing?.route?.grade_index),
    type: routeType,
    description: normalizeText(routeRaw.description) || normalizeText(existing?.route?.description) || '',
    rating: normalizeNullableInteger(routeRaw.rating, existing?.route?.rating),
    latitude: normalizeNullableNumber(routeRaw.latitude, existing?.route?.latitude),
    longitude: normalizeNullableNumber(routeRaw.longitude, existing?.route?.longitude),
    area_id: area.id,
    crag_id: crag?.id || null,
    sector_id: sector?.id || null,
    photo_uri: normalizeNullableText(routeRaw.photo_uri, existing?.route?.photo_uri),
    rock_type: normalizeText(routeRaw.rock_type) || normalizeText(existing?.route?.rock_type) || '',
    indoor_color: normalizeText(routeRaw.indoor_color) || normalizeText(existing?.route?.indoor_color) || '',
    route_date: normalizeText(routeRaw.route_date) || normalizeText(existing?.route?.route_date) || now.slice(0, 10),
    route_status: normalizeText(routeRaw.route_status) || normalizeText(existing?.route?.route_status) || '',
    favorite: Boolean(routeRaw.favorite ?? existing?.route?.favorite ?? false),
    last_ascent_date: normalizeNullableText(routeRaw.last_ascent_date, existing?.route?.last_ascent_date),
    ascent_count: normalizeNonNegativeInteger(routeRaw.ascent_count, existing?.route?.ascent_count),
    created_at: normalizeText(routeRaw.created_at) || existing?.route?.created_at || now,
    updated_at: now,
    synced: true,
  };

  return {
    id: entryId,
    source: normalizeText(input.source) || normalizeText(existing?.source) || 'Open Climb DB',
    source_url:
      normalizeText(input.source_url) ||
      normalizeText(existing?.source_url) ||
      `https://local.open-climb-db/catalog/${entryId}`,
    area,
    crag,
    sector,
    route,
  };
}

function ensureRecordObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new SyncRequestError(`${label} must be an object.`);
  }
  return value;
}

function normalizeOptionalRecord(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new SyncRequestError('Optional catalog records must be objects or null.');
  }
  return value;
}

function hasMeaningfulRecord(record) {
  return Boolean(
    normalizeText(record.name) ||
      normalizeId(record.id) ||
      normalizeNullableNumber(record.latitude) !== null ||
      normalizeNullableNumber(record.longitude) !== null
  );
}

function requireNonEmptyText(value, label) {
  const normalized = normalizeText(value);
  if (!normalized) {
    throw new SyncRequestError(`${label} must be a non-empty string.`);
  }
  return normalized;
}

function normalizeText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeNullableText(value, fallback = null) {
  const normalized = normalizeText(value);
  if (normalized) {
    return normalized;
  }
  if (fallback === null || fallback === undefined || fallback === '') {
    return null;
  }
  return String(fallback);
}

function normalizeId(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeNullableNumber(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback ?? null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new SyncRequestError(`Value "${value}" must be a valid number.`);
  }

  return parsed;
}

function normalizeNullableInteger(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback ?? null;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new SyncRequestError(`Value "${value}" must be a valid integer.`);
  }

  return parsed;
}

function normalizeNonNegativeInteger(value, fallback = 0) {
  const normalized = normalizeNullableInteger(value, fallback);
  if (normalized === null) {
    return 0;
  }
  if (normalized < 0) {
    throw new SyncRequestError('Value must not be negative.');
  }
  return normalized;
}

function toSlug(value) {
  const normalized = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized || 'item';
}

module.exports = {
  CATALOG_FILE_PATH,
  deleteCatalogRoute,
  getCatalogRoute,
  getPublicRouteCatalog,
  listCatalogRoutes,
  upsertCatalogRoute,
};
