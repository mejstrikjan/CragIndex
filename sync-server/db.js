const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { ENTITY_NAMES } = require('./contracts');
const { createId, createPasswordHash } = require('./auth-crypto');
const { buildCatalogSelectQuery, mapCatalogRow, upsertCatalogEntry } = require('./catalog-model');
const { recordCatalogRouteVersion } = require('./catalog-history');

const DEFAULT_DATABASE_URL =
  process.env.SYNC_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://climbapp:climbapp@127.0.0.1:5432/climbapp_sync';
const DEFAULT_ADMIN_EMAIL = process.env.SYNC_ADMIN_EMAIL || 'admin@local';
const DEFAULT_ADMIN_PASSWORD = process.env.SYNC_ADMIN_PASSWORD || 'admin1234';
const DEFAULT_ADMIN_NAME = process.env.SYNC_ADMIN_NAME || 'Local Admin';
const LEGACY_STORE_FILE_PATH =
  process.env.SYNC_SERVER_LEGACY_STORE_PATH || path.join(__dirname, 'data', 'store.json');
const LEGACY_CATALOG_FILE_PATH =
  process.env.SYNC_SERVER_LEGACY_CATALOG_PATH || path.join(__dirname, 'public-route-library.json');
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

const pool = new Pool({
  connectionString: DEFAULT_DATABASE_URL,
});

let initPromise = null;

pool.on('error', (error) => {
  console.error('[sync-server] postgres pool error');
  console.error(error);
});

async function ensureDatabaseReady() {
  if (!initPromise) {
    initPromise = initializeDatabase().catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  return initPromise;
}

async function initializeDatabase() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await ensureMigrationTable(client);
    await applyPendingMigrations(client);
    await ensureDefaultAdminUser(client);
    await importLegacyDataIfNeeded(client);
    await ensureCatalogRouteVersionBaselines(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function ensureMigrationTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function applyPendingMigrations(client) {
  const migrationFiles = await readMigrationFiles();
  const appliedResult = await client.query(`SELECT version FROM schema_migrations`);
  const appliedVersions = new Set(appliedResult.rows.map((row) => Number(row.version)));

  for (const migration of migrationFiles) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }

    const sql = await fs.readFile(migration.filePath, 'utf8');
    await client.query(sql);
    await client.query(
      `
        INSERT INTO schema_migrations (version, name)
        VALUES ($1, $2)
      `,
      [migration.version, migration.fileName]
    );
  }
}

async function readMigrationFiles() {
  const fileNames = (await fs.readdir(MIGRATIONS_DIR))
    .filter((fileName) => fileName.toLowerCase().endsWith('.sql'))
    .sort((left, right) => left.localeCompare(right));

  return fileNames.map((fileName) => {
    const match = /^(\d+)/.exec(fileName);
    if (!match) {
      throw new Error(`Migration file "${fileName}" must start with a numeric version prefix.`);
    }

    return {
      version: Number(match[1]),
      fileName,
      filePath: path.join(MIGRATIONS_DIR, fileName),
    };
  });
}

async function importLegacyDataIfNeeded(client) {
  const syncCount = await countRows(client, 'sync_records');
  if (syncCount === 0) {
    await importLegacySyncStore(client);
  }

  const catalogCount = await countRows(client, 'catalog_routes');
  if (catalogCount === 0) {
    await importLegacyCatalog(client);
  }
}

async function ensureDefaultAdminUser(client) {
  const result = await client.query(`SELECT COUNT(*)::INTEGER AS count FROM admin_users`);
  if (Number(result.rows[0]?.count || 0) > 0) {
    return;
  }

  await client.query(
    `
      INSERT INTO admin_users (id, email, name, role, password_hash, active)
      VALUES ($1, $2, $3, 'admin', $4, TRUE)
    `,
    [createId('admin-user'), DEFAULT_ADMIN_EMAIL.trim().toLowerCase(), DEFAULT_ADMIN_NAME.trim(), createPasswordHash(DEFAULT_ADMIN_PASSWORD)]
  );
}

async function importLegacySyncStore(client) {
  const legacyStore = await readJsonIfExists(LEGACY_STORE_FILE_PATH);
  if (!legacyStore || typeof legacyStore !== 'object' || !legacyStore.entities) {
    return;
  }

  let maxMutationId = 0;

  for (const entityName of ENTITY_NAMES) {
    const entityRecords = legacyStore.entities?.[entityName] || {};
    for (const record of Object.values(entityRecords)) {
      const normalized = normalizeLegacySyncRecord(entityName, record);
      await client.query(
        `
          INSERT INTO sync_records (
            entity_name,
            id,
            user_id,
            record_json,
            deleted_at,
            server_updated_at,
            version,
            last_mutation_id,
            client_mutation_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `,
        [
          normalized.entity_name,
          normalized.id,
          normalized.user_id,
          normalized.record_json,
          normalized.deleted_at,
          normalized.server_updated_at,
          normalized.version,
          normalized.last_mutation_id,
          normalized.client_mutation_id,
        ]
      );

      maxMutationId = Math.max(maxMutationId, normalized.last_mutation_id);
    }
  }

  for (const [appliedKey, response] of Object.entries(legacyStore.appliedMutations || {})) {
    const separatorIndex = appliedKey.indexOf(':');
    if (separatorIndex <= 0) {
      continue;
    }

    const userId = appliedKey.slice(0, separatorIndex);
    const clientMutationId = appliedKey.slice(separatorIndex + 1);
    await client.query(
      `
        INSERT INTO applied_mutations (user_id, client_mutation_id, response_json)
        VALUES ($1, $2, $3)
      `,
      [userId, clientMutationId, response]
    );

    maxMutationId = Math.max(maxMutationId, Number(response?.last_mutation_id || 0));
  }

  await setMutationSequence(client, maxMutationId);
}

async function importLegacyCatalog(client) {
  if (await migrateLegacyPostgresCatalog(client)) {
    return;
  }

  const catalogItems = await readJsonIfExists(LEGACY_CATALOG_FILE_PATH);
  if (!Array.isArray(catalogItems)) {
    return;
  }

  for (const item of catalogItems) {
    await upsertCatalogEntry(client, item, null, null);
  }
}

async function ensureCatalogRouteVersionBaselines(client) {
  const result = await client.query(
    buildCatalogSelectQuery(`
      WHERE NOT EXISTS (
        SELECT 1
        FROM catalog_route_versions version
        WHERE version.catalog_route_id = route.id
      )
      ORDER BY route.created_at ASC, route.updated_at ASC, route.id ASC
    `)
  );

  for (const row of result.rows) {
    const snapshot = mapCatalogRow(row);
    await recordCatalogRouteVersion(client, {
      routeId: snapshot.id,
      snapshot,
      previousSnapshot: null,
      action: snapshot.route?.route_status === 'retired' ? 'retired' : 'created',
      sourceKind: 'baseline_import',
      createdAt: snapshot.route?.created_at || snapshot.route?.updated_at || new Date().toISOString(),
    });
  }
}

async function migrateLegacyPostgresCatalog(client) {
  const tableExists = await hasTable(client, 'public_catalog_routes');
  if (!tableExists) {
    return false;
  }

  const result = await client.query(`
    SELECT id, source, source_url, area_json, crag_json, sector_json, route_json
    FROM public_catalog_routes
    ORDER BY updated_at DESC, id ASC
  `);

  if (result.rowCount === 0) {
    return false;
  }

  for (const row of result.rows) {
    await upsertCatalogEntry(
      client,
      {
        id: row.id,
        source: row.source,
        source_url: row.source_url,
        area: row.area_json || {},
        crag: row.crag_json || null,
        sector: row.sector_json || null,
        route: row.route_json || {},
      },
      null,
      null
    );
  }

  return true;
}

async function hasTable(client, tableName) {
  const result = await client.query(
    `
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = $1
      ) AS exists
    `,
    [tableName]
  );

  return Boolean(result.rows[0]?.exists);
}

async function countRows(client, tableName) {
  const result = await client.query(`SELECT COUNT(*)::INTEGER AS count FROM ${tableName}`);
  return Number(result.rows[0]?.count || 0);
}

function normalizeLegacySyncRecord(entityName, record) {
  return {
    entity_name: entityName,
    id: String(record.id),
    user_id: String(record.userId),
    record_json: record.record ?? null,
    deleted_at: record.deletedAt || null,
    server_updated_at: record.serverUpdatedAt || new Date().toISOString(),
    version: Number(record.version || 1),
    last_mutation_id: Number(record.lastMutationId || 0),
    client_mutation_id: record.clientMutationId || null,
  };
}

async function readJsonIfExists(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function query(sql, params = []) {
  await ensureDatabaseReady();
  return pool.query(sql, params);
}

async function withTransaction(task) {
  await ensureDatabaseReady();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await task(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function nextMutationId(client) {
  const result = await client.query(`SELECT nextval('server_mutation_seq') AS value`);
  return Number(result.rows[0]?.value || 0);
}

async function getLastMutationId(client = null) {
  const executor = client || { query };
  const result = await executor.query(`SELECT last_value, is_called FROM server_mutation_seq`);
  const row = result.rows[0];
  if (!row) {
    return 0;
  }
  return row.is_called ? Number(row.last_value) : 0;
}

async function getSchemaVersion(client = null) {
  const executor = client || { query };
  const result = await executor.query(`SELECT MAX(version)::INTEGER AS schema_version FROM schema_migrations`);
  return Number(result.rows[0]?.schema_version || 0);
}

async function setMutationSequence(client, value) {
  const nextValue = Number(value || 0);
  await client.query(`SELECT setval('server_mutation_seq', $1, $2)`, [
    Math.max(nextValue, 1),
    nextValue > 0,
  ]);
}

async function getExistingResetTables(client) {
  // Pořadí je od závislých tabulek k nadřazeným. Chybějící tabulka tu neznamená
  // jen zapomenutá data — TRUNCATE spadne, jakmile na mazanou tabulku míří cizí
  // klíč z tabulky, která v seznamu není.
  const resetTables = [
    'app_feedback',
    'catalog_photos',
    'catalog_route_report_history',
    'catalog_route_reports',
    'catalog_route_comments',
    'catalog_route_ratings',
    'catalog_route_versions',
    'app_user_watched_areas',
    'watchlist_items',
    'notification_devices',
    'notification_preferences',
    'notifications',
    'pending_catalog_submission_reviews',
    'pending_catalog_submission_revisions',
    'pending_catalog_submissions',
    'applied_mutations',
    'sync_records',
    'admin_sessions',
    'app_sessions',
    'app_users',
    'catalog_routes',
    'catalog_sectors',
    'catalog_crags',
    'catalog_areas',
    'admin_users',
  ];
  const result = await client.query(
    `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::TEXT[])
    `,
    [resetTables]
  );
  const existingTables = new Set(result.rows.map((row) => row.table_name));
  return resetTables.filter((tableName) => existingTables.has(tableName));
}

async function resetDatabase() {
  return withTransaction(async (client) => {
    const resetTables = await getExistingResetTables(client);
    if (resetTables.length > 0) {
      await client.query(`
        TRUNCATE TABLE
          ${resetTables.join(',\n          ')}
      `);
    }
    await setMutationSequence(client, 0);
    await ensureDefaultAdminUser(client);
    await importLegacyCatalog(client);

    return {
      databaseUrl: DEFAULT_DATABASE_URL,
    };
  });
}

module.exports = {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_ADMIN_NAME,
  DEFAULT_DATABASE_URL,
  LEGACY_CATALOG_FILE_PATH,
  LEGACY_STORE_FILE_PATH,
  MIGRATIONS_DIR,
  ensureDatabaseReady,
  getLastMutationId,
  getSchemaVersion,
  nextMutationId,
  query,
  resetDatabase,
  withTransaction,
};
