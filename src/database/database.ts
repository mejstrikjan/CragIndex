import * as SQLite from 'expo-sqlite';
import {
  buildRouteNameUniquenessKey,
  getRouteNameUniquenessIndexSql,
  ROUTE_NAME_UNIQUE_INDEX,
} from './routeNameUniqueness';
import { SYNC_DELETIONS_TABLE_SQL } from './syncDeletions';

const DB_NAME = 'climbing.db';
const SCHEMA_VERSION = 29;

let db: SQLite.SQLiteDatabase | null = null;
let dbInitialization: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) {
    return db;
  }

  if (!dbInitialization) {
    dbInitialization = initializeDatabase();
  }

  try {
    return await dbInitialization;
  } catch (error) {
    dbInitialization = null;
    db = null;
    throw error;
  }
}

async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  const database = await SQLite.openDatabaseAsync(DB_NAME);
  await initDatabase(database);
  db = database;
  return database;
}

async function initDatabase(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS areas (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'sport',
      favorite INTEGER NOT NULL DEFAULT 0,
      preview_uri TEXT,
      latitude REAL,
      longitude REAL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS crags (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      area_id TEXT,
      latitude REAL,
      longitude REAL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS sectors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      crag_id TEXT,
      area_id TEXT,
      latitude REAL,
      longitude REAL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (crag_id) REFERENCES crags(id) ON DELETE SET NULL,
      FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS routes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      grade TEXT NOT NULL DEFAULT '',
      grade_system TEXT NOT NULL DEFAULT 'French',
      grade_index INTEGER NOT NULL DEFAULT -1,
      type TEXT NOT NULL DEFAULT 'sport',
      description TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL DEFAULT 0,
      latitude REAL,
      longitude REAL,
      area_id TEXT,
      crag_id TEXT,
      sector_id TEXT,
      photo_uri TEXT,
      rock_type TEXT NOT NULL DEFAULT '',
      indoor_color TEXT NOT NULL DEFAULT '',
      author_name TEXT NOT NULL DEFAULT '',
      uploaded_by_name TEXT NOT NULL DEFAULT '',
      route_date TEXT NOT NULL DEFAULT '',
      route_status TEXT NOT NULL DEFAULT '',
      favorite INTEGER NOT NULL DEFAULT 0,
      published_to_catalog INTEGER NOT NULL DEFAULT 0,
      published_catalog_id TEXT,
      published_at TEXT,
      catalog_route_id TEXT,
      catalog_source TEXT,
      catalog_route_updated_at TEXT,
      publish_submission_id TEXT,
      publish_submission_status TEXT,
      publish_submission_created_at TEXT,
      publish_submission_updated_at TEXT,
      publish_rejected_reason TEXT,
      publish_review_outcome TEXT,
      publish_review_comment TEXT,
      publish_review_field_codes TEXT,
      publish_reviewed_at TEXT,
      publish_submission_revision INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE SET NULL,
      FOREIGN KEY (crag_id) REFERENCES crags(id) ON DELETE SET NULL,
      FOREIGN KEY (sector_id) REFERENCES sectors(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS ascents (
      id TEXT PRIMARY KEY,
      route_id TEXT NOT NULL,
      session_id TEXT,
      date TEXT NOT NULL,
      style TEXT NOT NULL DEFAULT 'redpoint',
      category TEXT NOT NULL DEFAULT '',
      success INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      partners TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      area_id TEXT,
      auto_name INTEGER NOT NULL DEFAULT 1,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS user_profile (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'unverified',
      verified_at TEXT,
      verified_by_admin_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sync_config (
      id TEXT PRIMARY KEY,
      server_url TEXT NOT NULL,
      current_user_id TEXT,
      last_cursor INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      auth_token TEXT,
      auth_expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS app_preferences (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS moderation_notifications (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      route_id TEXT,
      route_name TEXT,
      submission_id TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );

    CREATE TABLE IF NOT EXISTS offline_area_packages (
      area_id TEXT PRIMARY KEY,
      area_name TEXT NOT NULL,
      route_count INTEGER NOT NULL DEFAULT 0,
      photo_count INTEGER NOT NULL DEFAULT 0,
      byte_size INTEGER NOT NULL DEFAULT 0,
      downloaded_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offline_photo_files (
      photo_id TEXT NOT NULL,
      variant TEXT NOT NULL,
      area_id TEXT NOT NULL,
      local_uri TEXT NOT NULL,
      byte_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (photo_id, variant)
    );

    CREATE INDEX IF NOT EXISTS idx_offline_photo_files_area
      ON offline_photo_files(area_id);

    CREATE TABLE IF NOT EXISTS offline_catalog_photos (
      photo_id TEXT PRIMARY KEY,
      area_id TEXT NOT NULL,
      target_kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      photo_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_offline_catalog_photos_target
      ON offline_catalog_photos(target_kind, target_id);

    CREATE INDEX IF NOT EXISTS idx_offline_catalog_photos_area
      ON offline_catalog_photos(area_id);

    CREATE TABLE IF NOT EXISTS feedback_queue (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'bug',
      message TEXT NOT NULL,
      contact_email TEXT NOT NULL DEFAULT '',
      app_screen TEXT NOT NULL DEFAULT '',
      app_version TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      os_version TEXT NOT NULL DEFAULT '',
      device_model TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      last_attempt_at TEXT,
      last_error TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_queue_created
      ON feedback_queue(created_at);
  `);

  await ensureSchemaVersion(database);
}

async function ensureSchemaVersion(database: SQLite.SQLiteDatabase): Promise<void> {
  const userVersionRow = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = userVersionRow?.user_version ?? 0;

  if (currentVersion < 3) {
    await ensureColumn(database, 'areas', 'preview_uri', 'TEXT');
  }

  if (currentVersion < 4) {
    await ensureColumn(database, 'ascents', 'category', "TEXT NOT NULL DEFAULT ''");
  }

  if (currentVersion < 5) {
    await ensureColumn(database, 'routes', 'route_date', "TEXT NOT NULL DEFAULT ''");
    await database.execAsync(`UPDATE routes SET route_date = substr(created_at, 1, 10) WHERE route_date = '';`);
  }

  if (currentVersion < 6) {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        date TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        synced INTEGER NOT NULL DEFAULT 0
      );
    `);
    await ensureColumn(database, 'ascents', 'session_id', 'TEXT');
  }

  if (currentVersion < 7) {
    await ensureColumn(database, 'sessions', 'notes', "TEXT NOT NULL DEFAULT ''");
  }

  if (currentVersion < 8) {
    await ensureColumn(database, 'routes', 'rock_type', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(database, 'routes', 'indoor_color', "TEXT NOT NULL DEFAULT ''");
  }

  if (currentVersion < 9) {
    await ensureColumn(database, 'areas', 'type', "TEXT NOT NULL DEFAULT 'sport'");
    await database.execAsync(`
      UPDATE areas
         SET type = COALESCE(
           (
             SELECT routes.type
               FROM routes
              WHERE routes.area_id = areas.id
              GROUP BY routes.type
              ORDER BY COUNT(*) DESC,
                CASE routes.type
                  WHEN 'sport' THEN 0
                  WHEN 'boulder' THEN 1
                  WHEN 'trad' THEN 2
                  WHEN 'indoor' THEN 3
                  ELSE 4
                END
              LIMIT 1
           ),
           'sport'
         );
    `);
  }

  if (currentVersion < 10) {
    await ensureColumn(database, 'sessions', 'auto_name', 'INTEGER NOT NULL DEFAULT 0');
  }

  if (currentVersion < 11) {
    await ensureColumn(database, 'routes', 'route_status', "TEXT NOT NULL DEFAULT ''");
    await database.execAsync(`
      UPDATE routes
         SET route_status = 'sent'
       WHERE id IN (
         SELECT route_id
           FROM ascents
          WHERE success = 1
       );
    `);
    await database.execAsync(`
      UPDATE routes
         SET route_status = 'project'
       WHERE route_status = ''
         AND id IN (
           SELECT route_id
             FROM ascents
            GROUP BY route_id
         );
    `);
  }

  if (currentVersion < 12) {
    await ensureColumn(database, 'routes', 'favorite', 'INTEGER NOT NULL DEFAULT 0');
  }

  if (currentVersion < 13) {
    await ensureColumn(database, 'areas', 'favorite', 'INTEGER NOT NULL DEFAULT 0');
  }

  if (currentVersion < 14) {
    await ensureColumn(database, 'areas', 'updated_at', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(database, 'crags', 'updated_at', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(database, 'sectors', 'updated_at', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(database, 'user_profile', 'updated_at', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(database, 'user_profile', 'synced', 'INTEGER NOT NULL DEFAULT 0');
    await database.execAsync(`
      UPDATE areas
         SET updated_at = CASE
           WHEN updated_at IS NULL OR updated_at = '' THEN created_at
           ELSE updated_at
         END;
      UPDATE crags
         SET updated_at = CASE
           WHEN updated_at IS NULL OR updated_at = '' THEN created_at
           ELSE updated_at
         END;
      UPDATE sectors
         SET updated_at = CASE
           WHEN updated_at IS NULL OR updated_at = '' THEN created_at
           ELSE updated_at
         END;
    `);
    await database.execAsync(`
      UPDATE user_profile
         SET updated_at = CASE
           WHEN updated_at IS NULL OR updated_at = '' THEN created_at
           ELSE updated_at
         END,
             synced = COALESCE(synced, 0);
    `);
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS sync_config (
        id TEXT PRIMARY KEY,
        server_url TEXT NOT NULL,
        current_user_id TEXT,
        last_cursor INTEGER NOT NULL DEFAULT 0,
        last_synced_at TEXT,
        auth_token TEXT,
        auth_expires_at TEXT
      );
    `);
  }

  if (currentVersion < 15) {
    await deduplicateRouteNamesByPlace(database);
  }

  if (currentVersion < 16) {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS app_preferences (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  if (currentVersion < 17) {
    await ensureColumn(database, 'routes', 'published_to_catalog', 'INTEGER NOT NULL DEFAULT 0');
    await ensureColumn(database, 'routes', 'published_catalog_id', 'TEXT');
    await ensureColumn(database, 'routes', 'published_at', 'TEXT');
  }

  if (currentVersion < 18) {
    await ensureColumn(database, 'routes', 'author_name', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(database, 'routes', 'uploaded_by_name', "TEXT NOT NULL DEFAULT ''");
  }

  if (currentVersion < 19) {
    await ensureColumn(database, 'routes', 'catalog_route_id', 'TEXT');
    await ensureColumn(database, 'routes', 'catalog_source', 'TEXT');
    await ensureColumn(database, 'routes', 'catalog_route_updated_at', 'TEXT');
  }

  if (currentVersion < 20) {
    await ensureColumn(database, 'sync_config', 'auth_token', 'TEXT');
    await ensureColumn(database, 'sync_config', 'auth_expires_at', 'TEXT');
  }

  if (currentVersion < 21) {
    await ensureColumn(database, 'routes', 'publish_submission_id', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_submission_status', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_submission_created_at', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_submission_updated_at', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_rejected_reason', 'TEXT');
  }

  if (currentVersion < 22) {
    await ensureColumn(database, 'user_profile', 'verification_status', "TEXT NOT NULL DEFAULT 'unverified'");
    await ensureColumn(database, 'user_profile', 'verified_at', 'TEXT');
    await ensureColumn(database, 'user_profile', 'verified_by_admin_id', 'TEXT');
  }

  if (currentVersion < 23) {
    await ensureColumn(database, 'routes', 'publish_review_outcome', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_review_comment', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_review_field_codes', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_reviewed_at', 'TEXT');
    await ensureColumn(database, 'routes', 'publish_submission_revision', 'INTEGER');
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS moderation_notifications (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        route_id TEXT,
        route_name TEXT,
        submission_id TEXT,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read_at TEXT
      );
    `);
  }

  if (currentVersion < 24) {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS catalog_cache (
        id TEXT PRIMARY KEY,
        bundle_json TEXT NOT NULL,
        area_id TEXT,
        area_name TEXT,
        route_name TEXT NOT NULL,
        route_updated_at TEXT,
        cached_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_catalog_cache_area ON catalog_cache(area_id);
      CREATE INDEX IF NOT EXISTS idx_catalog_cache_updated ON catalog_cache(route_updated_at);

      CREATE TABLE IF NOT EXISTS catalog_cache_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  if (currentVersion < 25) {
    // Fronta neodeslané zpětné vazby. Appka je offline-first a na chybu se
    // narazí klidně na skále bez signálu, takže hlášení musí přežít v zařízení
    // a odejít, až bude síť.
    await database.execAsync(`
    CREATE TABLE IF NOT EXISTS feedback_queue (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'bug',
      message TEXT NOT NULL,
      contact_email TEXT NOT NULL DEFAULT '',
      app_screen TEXT NOT NULL DEFAULT '',
      app_version TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      os_version TEXT NOT NULL DEFAULT '',
      device_model TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      last_attempt_at TEXT,
      last_error TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_queue_created
      ON feedback_queue(created_at);
    `);
  }

  if (currentVersion < 26) {
    // Oblast, ve které session běží. Není to jen statistika: seznam cest se
    // podle ní sám omezí, takže uživatel pod skalami nevidí celou databázi.
    // Starým session se nedoplňuje - oblast se u nich odvodí z výstupů.
    await ensureColumn(database, 'sessions', 'area_id', 'TEXT');
  }

  if (currentVersion < 27) {
    // Offline balíček oblasti: co je stažené a kde leží soubory fotek.
    // Samotné bajty jdou na disk přes expo-file-system, v databázi zůstává
    // jen manifest - SQLite se nemá nafukovat o megabajty obrázků.
    await database.execAsync(`
    CREATE TABLE IF NOT EXISTS offline_area_packages (
      area_id TEXT PRIMARY KEY,
      area_name TEXT NOT NULL,
      route_count INTEGER NOT NULL DEFAULT 0,
      photo_count INTEGER NOT NULL DEFAULT 0,
      byte_size INTEGER NOT NULL DEFAULT 0,
      downloaded_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offline_photo_files (
      photo_id TEXT NOT NULL,
      variant TEXT NOT NULL,
      area_id TEXT NOT NULL,
      local_uri TEXT NOT NULL,
      byte_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (photo_id, variant)
    );

    CREATE INDEX IF NOT EXISTS idx_offline_photo_files_area
      ON offline_photo_files(area_id);

    CREATE TABLE IF NOT EXISTS offline_catalog_photos (
      photo_id TEXT PRIMARY KEY,
      area_id TEXT NOT NULL,
      target_kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      photo_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_offline_catalog_photos_target
      ON offline_catalog_photos(target_kind, target_id);

    CREATE INDEX IF NOT EXISTS idx_offline_catalog_photos_area
      ON offline_catalog_photos(area_id);
    `);
  }

  // v29: s kým uživatel v session lezl (volný text).
  if (currentVersion < 29) {
    await ensureColumn(database, 'sessions', 'partners', "TEXT NOT NULL DEFAULT ''");
  }

  // v28: fronta smazání čekajících na odeslání. Bez podmínky na verzi -
  // CREATE IF NOT EXISTS je idempotentní a čerstvá instalace ji potřebuje taky.
  await database.execAsync(SYNC_DELETIONS_TABLE_SQL);

  await database.execAsync(
    `CREATE UNIQUE INDEX IF NOT EXISTS ${ROUTE_NAME_UNIQUE_INDEX}
     ON routes (${getRouteNameUniquenessIndexSql()});`
  );

  await database.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
}

async function ensureColumn(
  database: SQLite.SQLiteDatabase,
  tableName: string,
  columnName: string,
  definition: string
): Promise<void> {
  const columns = await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${tableName})`);
  const columnExists = columns.some((column) => column.name === columnName);
  if (!columnExists) {
    await database.execAsync(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`);
  }
}

async function deduplicateRouteNamesByPlace(database: SQLite.SQLiteDatabase): Promise<void> {
  const routes = await database.getAllAsync<{
    id: string;
    name: string;
    area_id: string | null;
    crag_id: string | null;
    sector_id: string | null;
    latitude: number | null;
    longitude: number | null;
  }>(
    `SELECT id, name, area_id, crag_id, sector_id, latitude, longitude
       FROM routes
      ORDER BY created_at ASC, id ASC`
  );
  const usedKeys = new Set<string>();

  for (const route of routes) {
    const baseName = route.name.trim() || 'Bez názvu';
    let nextName = route.name;
    let suffix = 2;
    let uniquenessKey = buildRouteNameUniquenessKey({
      name: baseName,
      area_id: route.area_id,
      crag_id: route.crag_id,
      sector_id: route.sector_id,
      latitude: route.latitude,
      longitude: route.longitude,
    });

    while (usedKeys.has(uniquenessKey)) {
      nextName = `${baseName} (${suffix})`;
      uniquenessKey = buildRouteNameUniquenessKey({
        name: nextName,
        area_id: route.area_id,
        crag_id: route.crag_id,
        sector_id: route.sector_id,
        latitude: route.latitude,
        longitude: route.longitude,
      });
      suffix += 1;
    }

    usedKeys.add(uniquenessKey);

    if (nextName !== route.name) {
      await database.runAsync(`UPDATE routes SET name = ? WHERE id = ?`, [nextName, route.id]);
    }
  }
}
