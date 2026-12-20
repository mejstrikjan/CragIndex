import { isCurrentServerUrl, normalizeServerUrl, SYNC_SERVER_URL } from '../config/sync';
import { getPendingDeletions } from './syncDeletions';
import { clearLoginMethod, saveLoginMethod } from './preferencesRepository';
import { signOutFromGoogle } from '../services/googleAuth';
import { appVersionHeaders } from '../config/appVersion';
import { reportUnsupportedAppVersion } from '../services/appVersionGate';
import { PublicRouteBundle, SyncAccount, SyncConfig, UserProfile } from '../types';
import { getDatabase } from './database';
import {
  buildRouteNameUniquenessParams,
  getRouteNameUniquenessWhereSql,
  isDuplicateRouteNameError,
} from './routeNameUniqueness';

const SYNC_CONFIG_ID = 'default';

export const SYNC_ENTITY_ORDER = [
  'user_profile',
  'areas',
  'crags',
  'sectors',
  'routes',
  'sessions',
  'ascents',
] as const;

export type SyncEntityName = typeof SYNC_ENTITY_ORDER[number];

export type PendingSyncMutation =
  | {
      entity: SyncEntityName;
      operation: 'upsert';
      clientMutationId: string;
      record: Record<string, unknown>;
    }
  | {
      entity: SyncEntityName;
      operation: 'delete';
      clientMutationId: string;
      id: string;
    };

export interface SyncPullChange {
  id: string;
  version: number;
  server_updated_at: string;
  deleted_at: string | null;
  record: Record<string, unknown> | null;
}

interface RemoteAuthSessionResponse {
  session?: {
    token?: string;
    tokenType?: string;
    expiresAt?: string | null;
    user?: {
      userId: string;
      username: string;
      email: string;
      verificationStatus?: 'unverified' | 'verified';
      verifiedAt?: string | null;
      verifiedByAdminId?: string | null;
      createdAt?: string | null;
      updatedAt?: string | null;
      active?: boolean;
      hasPassword?: boolean;
      hasGoogleLogin?: boolean;
      avatarUrl?: string | null;
    };
  };
}

interface TableSpec {
  columns: readonly string[];
  booleanColumns: readonly string[];
}

const TABLE_SPECS: Record<SyncEntityName, TableSpec> = {
  user_profile: {
    columns: [
      'id',
      'username',
      'email',
      'verification_status',
      'verified_at',
      'verified_by_admin_id',
      'created_at',
      'updated_at',
      'synced',
    ],
    booleanColumns: ['synced'],
  },
  areas: {
    columns: ['id', 'name', 'type', 'favorite', 'preview_uri', 'latitude', 'longitude', 'created_at', 'updated_at', 'synced'],
    booleanColumns: ['favorite', 'synced'],
  },
  crags: {
    columns: ['id', 'name', 'area_id', 'latitude', 'longitude', 'created_at', 'updated_at', 'synced'],
    booleanColumns: ['synced'],
  },
  sectors: {
    columns: ['id', 'name', 'crag_id', 'area_id', 'latitude', 'longitude', 'created_at', 'updated_at', 'synced'],
    booleanColumns: ['synced'],
  },
  routes: {
    columns: [
      'id',
      'name',
      'grade',
      'grade_system',
      'grade_index',
      'type',
      'description',
      'rating',
      'latitude',
      'longitude',
      'area_id',
      'crag_id',
      'sector_id',
      'photo_uri',
      'rock_type',
      'indoor_color',
      'author_name',
      'uploaded_by_name',
      'route_date',
      'route_status',
      'favorite',
      'published_to_catalog',
      'published_catalog_id',
      'published_at',
      'catalog_route_id',
      'catalog_source',
      'catalog_route_updated_at',
      'publish_submission_id',
      'publish_submission_status',
      'publish_submission_created_at',
      'publish_submission_updated_at',
      'publish_rejected_reason',
      'publish_review_outcome',
      'publish_review_comment',
      'publish_review_field_codes',
      'publish_reviewed_at',
      'publish_submission_revision',
      'created_at',
      'updated_at',
      'synced',
    ],
    booleanColumns: ['favorite', 'published_to_catalog', 'synced'],
  },
  sessions: {
    columns: ['id', 'name', 'notes', 'partners', 'date', 'area_id', 'auto_name', 'started_at', 'ended_at', 'active', 'created_at', 'updated_at', 'synced'],
    booleanColumns: ['auto_name', 'active', 'synced'],
  },
  ascents: {
    columns: ['id', 'route_id', 'session_id', 'date', 'style', 'category', 'success', 'notes', 'created_at', 'updated_at', 'synced'],
    booleanColumns: ['success', 'synced'],
  },
};

export async function getSyncAccount(): Promise<SyncAccount> {
  const db = await getDatabase();
  const configRow = await db.getFirstAsync<any>('SELECT * FROM sync_config WHERE id = ?', [SYNC_CONFIG_ID]);
  const config = mapSyncConfig(configRow);
  const profile = config.current_user_id
    ? await db.getFirstAsync<any>('SELECT * FROM user_profile WHERE id = ?', [config.current_user_id])
    : null;

  return {
    config,
    profile: profile ? mapUserProfile(profile) : null,
    isAuthenticated: Boolean(profile && config.auth_token),
  };
}

export async function refreshSyncSession(): Promise<SyncAccount> {
  const account = await getSyncAccount();
  if (!account.profile || !account.config.auth_token) {
    return account;
  }

  try {
    const response = await fetchRemoteJson<RemoteAuthSessionResponse>(
      `${normalizeServerUrl(account.config.server_url)}/auth/me`,
      {
        headers: {
          Authorization: `Bearer ${account.config.auth_token}`,
        },
      }
    );
    return persistAuthenticatedAccountState(account, response);
  } catch (error) {
    if (isUnauthorizedMessage(String(error))) {
      await clearStoredSession(account);
      return getSyncAccount();
    }
    throw error;
  }
}

export async function registerSyncAccount(input: {
  username: string;
  email: string;
  password: string;
}): Promise<SyncAccount> {
  const username = input.username.trim();
  if (!username) {
    throw new Error('Zadejte uživatelské jméno.');
  }

  return authenticateSyncAccount('/auth/register', {
    username,
    email: input.email,
    password: input.password,
  });
}

export async function loginSyncAccount(input: {
  email: string;
  password: string;
}): Promise<SyncAccount> {
  return authenticateSyncAccount('/auth/login', {
    email: input.email,
    password: input.password,
  });
}

/**
 * Přihlášení Google ID tokenem. Server token ověří u Googlu a vrátí úplně
 * stejnou session jako `/auth/login`, takže sync, katalog i publikování
 * fungují dál bez jakékoli změny.
 */
export async function loginWithGoogleSyncAccount(input: {
  idToken: string;
}): Promise<SyncAccount> {
  const idToken = input.idToken.trim();
  if (!idToken) {
    throw new Error('Google nevrátil ID token.');
  }

  return postAuthRequest(SYNC_SERVER_URL, '/auth/google', { idToken });
}

export async function logoutSyncAccount(): Promise<SyncAccount> {
  const account = await getSyncAccount();

  if (account.config.auth_token) {
    try {
      await fetchRemoteJson(`${normalizeServerUrl(account.config.server_url)}/auth/logout`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${account.config.auth_token}`,
        },
      });
    } catch {
      // Best effort logout on server. Local session is still cleared below.
    }
  }

  await signOutFromGoogle();
  await clearLoginMethod();
  await clearStoredSession(account);

  return getSyncAccount();
}

export async function changeSyncPassword(currentPassword: string, nextPassword: string): Promise<void> {
  const account = await getSyncAccount();
  if (!account.profile || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const current = currentPassword.trim();
  const next = nextPassword.trim();

  if (!current) {
    throw new Error('Zadejte současné heslo.');
  }
  if (next.length < 8) {
    throw new Error('Nové heslo musí mít alespoň 8 znaků.');
  }

  await fetchRemoteJson(`${normalizeServerUrl(account.config.server_url)}/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${account.config.auth_token}`,
    },
    body: JSON.stringify({
      currentPassword: current,
      nextPassword: next,
    }),
  });

  await clearStoredSession(account);
}

export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 40;

/**
 * Změní uživatelské jméno na serveru a uloží odpověď do telefonu.
 *
 * Bez připojení to nejde schválně: jméno je vidět u cest a komentářů
 * ostatním, takže platí až ve chvíli, kdy ho server přijal.
 */
export async function changeSyncUsername(nextUsername: string): Promise<SyncAccount> {
  const account = await getSyncAccount();
  if (!account.profile || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const username = nextUsername.replace(/\s+/g, ' ').trim();
  const length = Array.from(username).length;
  if (length < USERNAME_MIN_LENGTH) {
    throw new Error(`Uživatelské jméno musí mít alespoň ${USERNAME_MIN_LENGTH} znaky.`);
  }
  if (length > USERNAME_MAX_LENGTH) {
    throw new Error(`Uživatelské jméno může mít nejvýše ${USERNAME_MAX_LENGTH} znaků.`);
  }

  const response = await fetchRemoteJson<RemoteAuthSessionResponse>(
    `${normalizeServerUrl(account.config.server_url)}/auth/change-username`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.config.auth_token}`,
      },
      body: JSON.stringify({ username }),
    }
  );

  return persistAuthenticatedAccountState(account, response);
}

async function authenticateSyncAccount(
  endpoint: '/auth/register' | '/auth/login',
  input: {
    username?: string;
    email: string;
    password: string;
  }
): Promise<SyncAccount> {
  const email = normalizeEmail(input.email);
  const password = input.password.trim();

  if (!email) {
    throw new Error('Zadejte email sync účtu.');
  }
  if (!password) {
    throw new Error('Zadejte heslo.');
  }

  return postAuthRequest(
    SYNC_SERVER_URL,
    endpoint,
    endpoint === '/auth/register' ? { username: input.username, email, password } : { email, password },
    email
  );
}

/**
 * Společný konec všech přihlašovacích cest: odeslat tělo, ověřit session,
 * zkontrolovat, že si nepřepisujeme lokální data jiného uživatele, a uložit.
 */
async function postAuthRequest(
  serverUrl: string,
  endpoint: '/auth/register' | '/auth/login' | '/auth/google',
  body: Record<string, unknown>,
  fallbackEmail?: string
): Promise<SyncAccount> {
  const existingAccount = await getSyncAccount();
  const response = await fetchRemoteJson<RemoteAuthSessionResponse>(`${serverUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const sessionUser = response.session?.user;
  const authToken = response.session?.token?.trim();
  if (!sessionUser || !authToken) {
    throw new Error('Sync server nevrátil platnou session.');
  }

  const userId = buildSyncUserId(sessionUser.userId || fallbackEmail || '');
  assertCompatibleLocalAccount(existingAccount, userId);

  // Google účet nemá heslo - nastavení podle toho skrývá "Změnit heslo".
  await saveLoginMethod(endpoint === '/auth/google' ? 'google' : 'password');

  return persistAuthenticatedAccountState(
    {
      ...existingAccount,
      config: {
        ...existingAccount.config,
        server_url: serverUrl,
      },
    },
    response
  );
}

export async function buildPendingSyncPayload(): Promise<{
  userId: string;
  serverUrl: string;
  cursor: number;
  mutations: PendingSyncMutation[];
}> {
  const account = await getSyncAccount();
  if (!account.profile) {
    throw new Error('Sync účet zatím není nastavený.');
  }

  const db = await getDatabase();
  const mutations: PendingSyncMutation[] = [];

  for (const entity of SYNC_ENTITY_ORDER) {
    const spec = TABLE_SPECS[entity];
    const query =
      entity === 'user_profile'
        ? `SELECT ${spec.columns.join(', ')} FROM ${entity} WHERE id = ? AND synced = 0`
        : `SELECT ${spec.columns.join(', ')} FROM ${entity} WHERE synced = 0`;
    const params = entity === 'user_profile' ? [account.profile.id] : [];
    const rows = await db.getAllAsync<Record<string, unknown>>(query, params);

    rows.forEach((row) => {
      const timestampCandidate = typeof row.updated_at === 'string' && row.updated_at
        ? row.updated_at
        : typeof row.created_at === 'string' && row.created_at
          ? row.created_at
          : 'initial';

      mutations.push({
        entity,
        operation: 'upsert',
        clientMutationId: `${entity}:${String(row.id)}:${timestampCandidate}`,
        record: normalizeRecordForSync(entity, row, true),
      });
    });
  }

  // Smazání až za úpravy: server zpracovává změny v pořadí, v jakém přišly,
  // a poslední slovo tak má smazání.
  for (const deletion of await getPendingDeletions(db)) {
    mutations.push({
      entity: deletion.entity,
      operation: 'delete',
      clientMutationId: `${deletion.entity}:${deletion.record_id}:deleted:${deletion.deleted_at}`,
      id: deletion.record_id,
    });
  }

  return {
    userId: account.profile.id,
    serverUrl: normalizeServerUrl(account.config.server_url),
    cursor: account.config.last_cursor,
    mutations,
  };
}

export async function markMutationsSynced(mutations: PendingSyncMutation[]): Promise<void> {
  const db = await getDatabase();
  const grouped = new Map<SyncEntityName, Set<string>>();
  const deletions = mutations.filter((mutation) => mutation.operation === 'delete');

  mutations.forEach((mutation) => {
    if (mutation.operation !== 'upsert') {
      return;
    }
    const ids = grouped.get(mutation.entity) ?? new Set<string>();
    const recordId = typeof mutation.record.id === 'string' ? mutation.record.id : null;
    if (recordId) {
      ids.add(recordId);
    }
    grouped.set(mutation.entity, ids);
  });

  await db.withTransactionAsync(async () => {
    for (const [entity, ids] of grouped.entries()) {
      for (const id of ids) {
        await db.runAsync(`UPDATE ${entity} SET synced = 1 WHERE id = ?`, [id]);
      }
    }
    for (const deletion of deletions) {
      if (deletion.operation === 'delete') {
        await db.runAsync('DELETE FROM sync_deletions WHERE entity = ? AND record_id = ?', [
          deletion.entity,
          deletion.id,
        ]);
      }
    }
  });
}

export async function applyPullChanges(changes: Partial<Record<SyncEntityName, SyncPullChange[]>>): Promise<{
  upserted: number;
  deleted: number;
}> {
  const db = await getDatabase();
  let upserted = 0;
  let deleted = 0;

  const pendingDeletionKeys = new Set(
    (await getPendingDeletions(db)).map((item) => `${item.entity}:${item.record_id}`)
  );

  await db.execAsync('PRAGMA foreign_keys = OFF');

  try {
    for (const entity of SYNC_ENTITY_ORDER) {
      const entityChanges = changes[entity] ?? [];
      // Zápis po dávkách v transakci. Bez ní má každý příkaz vlastní commit
      // se zápisem na disk, takže první synchronizace s tisíci záznamy trvala
      // desítky vteřin a obrazovky po tu dobu čekaly na databázi. Dávky jsou
      // krátké, aby se do transakce nepřimíchalo moc zápisů z obrazovek.
      for (let offset = 0; offset < entityChanges.length; offset += PULL_APPLY_BATCH_SIZE) {
        const batch = entityChanges.slice(offset, offset + PULL_APPLY_BATCH_SIZE);
        await db.withTransactionAsync(async () => {
          for (const change of batch) {
            const result = await applyPullChange(db, entity, change, pendingDeletionKeys);
            if (result === 'upserted') {
              upserted += 1;
            } else if (result === 'deleted') {
              deleted += 1;
            }
          }
        });
      }
    }
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON');
  }

  return { upserted, deleted };
}

const PULL_APPLY_BATCH_SIZE = 100;

/** Zapíše jednu staženou změnu. Chyba jednoho záznamu nesmí shodit ostatní. */
async function applyPullChange(
  db: Awaited<ReturnType<typeof getDatabase>>,
  entity: SyncEntityName,
  change: SyncPullChange,
  pendingDeletionKeys: Set<string>
): Promise<'upserted' | 'deleted' | 'skipped'> {
  try {
    if (change.deleted_at) {
      await db.runAsync(`DELETE FROM ${entity} WHERE id = ?`, [change.id]);
      return 'deleted';
    }

    if (!change.record) {
      return 'skipped';
    }

    // Záznam, který je lokálně smazaný a smazání ještě neodešlo, se
    // stažením nesmí vrátit.
    if (pendingDeletionKeys.has(`${entity}:${change.id}`)) {
      return 'skipped';
    }

    const previousRecord =
      entity === 'routes' || entity === 'user_profile'
        ? await db.getFirstAsync<any>(`SELECT * FROM ${entity} WHERE id = ?`, [change.id])
        : null;

    await upsertEntityRecord(db, entity, {
      ...change.record,
      synced: 1,
    });

    if (entity === 'routes') {
      await maybeCreateRouteModerationNotification(db, previousRecord, {
        ...change.record,
        synced: true,
      });
    }
    if (entity === 'user_profile') {
      await maybeCreateVerificationNotification(db, previousRecord, {
        ...change.record,
        synced: true,
      });
    }
    return 'upserted';
  } catch (changeError) {
    // Skip individual record errors, continue with next
    console.warn(`Sync: skipping ${entity} ${change.id}:`, changeError);
    return 'skipped';
  }
}

export async function updateSyncCursor(lastCursor: number, lastSyncedAt: string | null): Promise<void> {
  const account = await getSyncAccount();
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO sync_config (id, server_url, current_user_id, last_cursor, last_synced_at, auth_token, auth_expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       server_url = excluded.server_url,
       current_user_id = excluded.current_user_id,
       last_cursor = excluded.last_cursor,
       last_synced_at = excluded.last_synced_at,
       auth_token = excluded.auth_token,
       auth_expires_at = excluded.auth_expires_at`,
    [
      SYNC_CONFIG_ID,
      normalizeServerUrl(account.config.server_url),
      account.config.current_user_id,
      lastCursor,
      lastSyncedAt,
      account.config.auth_token,
      account.config.auth_expires_at,
    ]
  );
}

export async function getLocalRouteIds(): Promise<Set<string>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ id: string }>('SELECT id FROM routes');
  return new Set(rows.map((row) => row.id));
}

export async function getLocalCatalogRouteIds(): Promise<Set<string>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    catalog_route_id: string | null;
    published_catalog_id: string | null;
  }>('SELECT catalog_route_id, published_catalog_id FROM routes');
  const ids = new Set<string>();

  rows.forEach((row) => {
    if (row.catalog_route_id) {
      ids.add(row.catalog_route_id);
    }
    if (row.published_catalog_id) {
      ids.add(row.published_catalog_id);
    }
  });

  return ids;
}

export async function importPublicRouteBundle(bundle: PublicRouteBundle): Promise<{
  alreadyPresent: boolean;
  linkedExisting: boolean;
  localRouteId: string | null;
}> {
  const db = await getDatabase();
  const existing = await findLocalRouteByCatalogReference(db, bundle.id);
  if (existing) {
    return { alreadyPresent: true, linkedExisting: false, localRouteId: existing.id };
  }

  const now = new Date().toISOString();
  const duplicate = await findRouteByNameAndPlace(db, bundle);
  if (duplicate) {
    if (duplicate.catalog_route_id === bundle.id || duplicate.published_catalog_id === bundle.id) {
      return { alreadyPresent: true, linkedExisting: false, localRouteId: duplicate.id };
    }
    if (duplicate.catalog_route_id || duplicate.published_catalog_id) {
      throw new Error(
        'Na stejném místě už máte lokální cestu, která je navázaná na jiný katalogový záznam.'
      );
    }

    await linkExistingRouteToCatalog(db, duplicate.id, bundle, now);
    return { alreadyPresent: false, linkedExisting: true, localRouteId: duplicate.id };
  }

  const localRouteId = generateLocalRouteId();

  await db.execAsync('PRAGMA foreign_keys = OFF');

  try {
    await db.withTransactionAsync(async () => {
      if (bundle.area) {
        await upsertEntityRecord(db, 'areas', await mergeCatalogArea(db, bundle.area, now));
      }

      if (bundle.crag) {
        await upsertEntityRecord(db, 'crags', {
          ...bundle.crag,
          created_at: bundle.crag.created_at || now,
          updated_at: bundle.crag.updated_at || bundle.crag.created_at || now,
          synced: 0,
        });
      }

      if (bundle.sector) {
        await upsertEntityRecord(db, 'sectors', {
          ...bundle.sector,
          created_at: bundle.sector.created_at || now,
          updated_at: bundle.sector.updated_at || bundle.sector.created_at || now,
          synced: 0,
        });
      }

      await upsertEntityRecord(db, 'routes', {
        ...bundle.route,
        id: localRouteId,
        area_id: bundle.area?.id ?? bundle.route.area_id ?? null,
        crag_id: bundle.crag?.id ?? bundle.route.crag_id ?? null,
        sector_id: bundle.sector?.id ?? bundle.route.sector_id ?? null,
        catalog_route_id: bundle.id,
        catalog_source: bundle.source ?? null,
        catalog_route_updated_at: bundle.route.updated_at || now,
        published_to_catalog: false,
        published_catalog_id: null,
        published_at: null,
        created_at: bundle.route.created_at || now,
        updated_at: bundle.route.updated_at || bundle.route.created_at || now,
        synced: 0,
      });
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isDuplicateRouteNameError(error) || message.includes('UNIQUE constraint')) {
      const duplicateAfterInsert = await findRouteByNameAndPlace(db, bundle);
      if (duplicateAfterInsert) {
        if (!duplicateAfterInsert.catalog_route_id && !duplicateAfterInsert.published_catalog_id) {
          try {
            await linkExistingRouteToCatalog(db, duplicateAfterInsert.id, bundle, now);
          } catch {
            // Ignore linking errors - route exists
          }
        }
        return { alreadyPresent: false, linkedExisting: true, localRouteId: duplicateAfterInsert.id };
      }
      // Route already imported, treat as success
      return { alreadyPresent: true, linkedExisting: false, localRouteId: null };
    }
    throw error;
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON');
  }

  return { alreadyPresent: false, linkedExisting: false, localRouteId };
}

export function buildSyncUserId(email: string): string {
  return normalizeEmail(email);
}

function mapSyncConfig(row: any): SyncConfig {
  const sameServer = isCurrentServerUrl(row?.server_url);
  return {
    // Adresa serveru je daná sestavením aplikace a nastavit nejde. Sloupec
    // v databázi zůstává jen jako záznam, ke kterému serveru uložené
    // přihlášení a kurzor patří: kdo měl dřív nastavený vlastní server, tomu
    // jeho token ani pozice ve frontě změn na tom současném neplatí.
    server_url: SYNC_SERVER_URL,
    current_user_id: row?.current_user_id ?? null,
    last_cursor: sameServer && typeof row?.last_cursor === 'number' ? row.last_cursor : 0,
    last_synced_at: sameServer ? row?.last_synced_at ?? null : null,
    auth_token: sameServer ? row?.auth_token ?? null : null,
    auth_expires_at: row?.auth_expires_at ?? null,
  };
}

function mapUserProfile(row: any): UserProfile {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    verification_status: row.verification_status === 'verified' ? 'verified' : 'unverified',
    verified_at: row.verified_at ?? null,
    verified_by_admin_id: row.verified_by_admin_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
    synced: row.synced === 1,
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUnauthorizedMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return normalized.includes('401') || normalized.includes('přihlášení je povinné') || normalized.includes('chybí bearer token');
}

function assertCompatibleLocalAccount(account: SyncAccount, userId: string): void {
  if (account.profile && account.profile.id !== userId) {
    throw new Error('Změna sync účtu zatím není podporovaná. Pro jiný účet bude potřeba samostatný reset flow.');
  }
}

async function persistAuthenticatedAccountState(
  existingAccount: SyncAccount,
  response: RemoteAuthSessionResponse
): Promise<SyncAccount> {
  const sessionUser = response.session?.user;
  const authToken = response.session?.token?.trim() || existingAccount.config.auth_token;
  const serverUrl = normalizeServerUrl(existingAccount.config.server_url);
  if (!sessionUser || !authToken) {
    throw new Error('Sync server nevrátil platnou session.');
  }

  const userId = buildSyncUserId(sessionUser.userId || sessionUser.email);
  assertCompatibleLocalAccount(existingAccount, userId);

  const db = await getDatabase();
  const existingProfile = await db.getFirstAsync<any>('SELECT * FROM user_profile WHERE id = ?', [userId]);
  const now = new Date().toISOString();
  const createdAt = existingProfile?.created_at ?? sessionUser.createdAt ?? now;
  const lastCursor = existingAccount.config.current_user_id === userId ? existingAccount.config.last_cursor : 0;
  const lastSyncedAt = existingAccount.config.current_user_id === userId ? existingAccount.config.last_synced_at : null;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO user_profile (
         id,
         username,
         email,
         verification_status,
         verified_at,
         verified_by_admin_id,
         created_at,
         updated_at,
         synced
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         email = excluded.email,
         verification_status = excluded.verification_status,
         verified_at = excluded.verified_at,
         verified_by_admin_id = excluded.verified_by_admin_id,
         updated_at = excluded.updated_at,
         synced = 0`,
      [
        userId,
        sessionUser.username,
        sessionUser.email,
        sessionUser.verificationStatus === 'verified' ? 'verified' : 'unverified',
        sessionUser.verifiedAt ?? null,
        sessionUser.verifiedByAdminId ?? null,
        createdAt,
        sessionUser.updatedAt ?? now,
      ]
    );

    await db.runAsync(
      `INSERT INTO sync_config (id, server_url, current_user_id, last_cursor, last_synced_at, auth_token, auth_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         server_url = excluded.server_url,
         current_user_id = excluded.current_user_id,
         last_cursor = excluded.last_cursor,
         last_synced_at = excluded.last_synced_at,
         auth_token = excluded.auth_token,
         auth_expires_at = excluded.auth_expires_at`,
      [SYNC_CONFIG_ID, serverUrl, userId, lastCursor, lastSyncedAt, authToken, response.session?.expiresAt ?? null]
    );
  });

  return getSyncAccount();
}

async function clearStoredSession(account: SyncAccount): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO sync_config (id, server_url, current_user_id, last_cursor, last_synced_at, auth_token, auth_expires_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL)
     ON CONFLICT(id) DO UPDATE SET
       server_url = excluded.server_url,
       current_user_id = excluded.current_user_id,
       last_cursor = excluded.last_cursor,
       last_synced_at = excluded.last_synced_at,
       auth_token = NULL,
       auth_expires_at = NULL`,
    [
      SYNC_CONFIG_ID,
      normalizeServerUrl(account.config.server_url),
      account.config.current_user_id,
      account.config.last_cursor,
      account.config.last_synced_at,
    ]
  );
}

async function fetchRemoteJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...appVersionHeaders(),
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch (error) {
    throw new Error(`Nepodařilo se spojit se sync serverem na ${url}: ${String(error)}`);
  }

  const text = await response.text();
  let payload: any = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch (error) {
      throw new Error(`Sync server vrátil neplatný JSON: ${String(error)}`);
    }
  }

  if (!response.ok) {
    if (response.status === 426) {
      reportUnsupportedAppVersion({
        minVersion: typeof payload?.minVersion === 'string' ? payload.minVersion : null,
        updateUrl: typeof payload?.updateUrl === 'string' ? payload.updateUrl : null,
      });
    }
    throw new Error(typeof payload?.message === 'string' ? payload.message : `HTTP ${response.status}`);
  }

  return payload as T;
}

function normalizeRecordForSync(entity: SyncEntityName, record: Record<string, unknown>, forceSyncedBoolean: boolean): Record<string, unknown> {
  const spec = TABLE_SPECS[entity];
  return Object.fromEntries(
    spec.columns.map((column) => {
      let value = record[column];
      if (column === 'synced' && forceSyncedBoolean) {
        value = false;
      } else if (spec.booleanColumns.includes(column)) {
        value = value === 1 || value === true;
      }
      return [column, value ?? null];
    })
  );
}

/**
 * Oblast z katalogu připravená k zápisu do telefonu.
 *
 * Katalog nenese věci, které patří jen uživateli: oblíbenost vůbec a ikonu
 * jen někdy. Když oblast v telefonu už je, zápis z katalogu je nesmí smazat.
 * Dřív stažení jediné cesty z katalogu přepsalo vlastní ikonu oblasti
 * prázdnou hodnotou a ta se pak rozsynchronizovala i do zálohy.
 */
async function mergeCatalogArea(
  db: Awaited<ReturnType<typeof getDatabase>>,
  area: NonNullable<PublicRouteBundle['area']>,
  now: string
): Promise<Record<string, unknown>> {
  const existing = await db.getFirstAsync<{ preview_uri: string | null; favorite: number }>(
    'SELECT preview_uri, favorite FROM areas WHERE id = ?',
    [area.id]
  );

  return {
    ...area,
    preview_uri: area.preview_uri || existing?.preview_uri || null,
    favorite: existing ? existing.favorite === 1 : false,
    created_at: area.created_at || now,
    updated_at: area.updated_at || area.created_at || now,
    synced: 0,
  };
}

async function upsertEntityRecord(
  db: Awaited<ReturnType<typeof getDatabase>>,
  entity: SyncEntityName,
  record: Record<string, unknown>
): Promise<void> {
  const spec = TABLE_SPECS[entity];
  const columns = spec.columns;
  const values = columns.map((column) => normalizeSqlValue(entity, column, record[column]));

  const recordId = String(record.id ?? '');
  const existingRecord = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM ${entity} WHERE id = ?`,
    [recordId]
  );

  if (existingRecord) {
    const updateColumns = columns.filter((column) => column !== 'id');
    const updateAssignments = updateColumns.map((column) => `${column} = ?`).join(', ');
    const updateValues = updateColumns.map((column) => normalizeSqlValue(entity, column, record[column]));
    updateValues.push(recordId);

    await db.runAsync(
      `UPDATE ${entity} SET ${updateAssignments} WHERE id = ?`,
      updateValues
    );
  } else {
    const placeholders = columns.map(() => '?').join(', ');

    try {
      await db.runAsync(
        `INSERT INTO ${entity} (${columns.join(', ')}) VALUES (${placeholders})`,
        values
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint')) {
        // Skip duplicates during sync - they already exist with different ID
        return;
      }
      throw error;
    }
  }
}

function normalizeSqlValue(entity: SyncEntityName, column: string, value: unknown): string | number | null {
  if (TABLE_SPECS[entity].booleanColumns.includes(column)) {
    return value === true || value === 1 ? 1 : 0;
  }
  if (
    entity === 'routes' &&
    (column === 'author_name' || column === 'uploaded_by_name') &&
    (value === undefined || value === null)
  ) {
    return '';
  }
  // Session ze starší verze aplikace pole nemá a sloupec je NOT NULL.
  if (entity === 'sessions' && column === 'partners' && (value === undefined || value === null)) {
    return '';
  }
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'number' || typeof value === 'string' || value === null) {
    return value;
  }
  return JSON.stringify(value);
}

async function maybeCreateRouteModerationNotification(
  db: Awaited<ReturnType<typeof getDatabase>>,
  previousRecord: Record<string, unknown> | null,
  nextRecord: Record<string, unknown>
): Promise<void> {
  const nextStatus = readTextValue(nextRecord.publish_submission_status);
  if (!nextStatus || nextStatus === 'pending') {
    return;
  }

  const previousStatus = readTextValue(previousRecord?.publish_submission_status);
  const previousReviewUpdatedAt = readTextValue(previousRecord?.publish_submission_updated_at);
  const nextReviewUpdatedAt = readTextValue(nextRecord.publish_submission_updated_at);
  const shouldNotify =
    nextStatus !== previousStatus ||
    (nextReviewUpdatedAt && nextReviewUpdatedAt !== previousReviewUpdatedAt);

  if (!shouldNotify) {
    return;
  }

  const routeName = readTextValue(nextRecord.name) || readTextValue(previousRecord?.name) || 'Cesta';
  const submissionId = readTextValue(nextRecord.publish_submission_id);
  const reviewComment =
    readTextValue(nextRecord.publish_review_comment) || readTextValue(nextRecord.publish_rejected_reason);

  if (nextStatus === 'approved') {
    await insertModerationNotification(db, {
      id: `submission-approved:${submissionId || readTextValue(nextRecord.id) || 'route'}:${nextReviewUpdatedAt || 'now'}`,
      kind: 'submission_approved',
      routeId: readTextValue(nextRecord.id),
      routeName,
      submissionId,
      title: 'Cesta byla schválená',
      message: reviewComment
        ? `${routeName}: moderátor ji schválil. Poznámka: ${reviewComment}`
        : `${routeName}: moderátor ji schválil a propsal do otevřené databáze.`,
      createdAt: nextReviewUpdatedAt || new Date().toISOString(),
    });
    return;
  }

  if (nextStatus === 'changes_requested') {
    await insertModerationNotification(db, {
      id: `submission-changes:${submissionId || readTextValue(nextRecord.id) || 'route'}:${nextReviewUpdatedAt || 'now'}`,
      kind: 'changes_requested',
      routeId: readTextValue(nextRecord.id),
      routeName,
      submissionId,
      title: 'Cesta potřebuje úpravu',
      message: reviewComment
        ? `${routeName}: ${reviewComment}`
        : `${routeName}: moderátor vrátil submission k úpravě.`,
      createdAt: nextReviewUpdatedAt || new Date().toISOString(),
    });
    return;
  }

  await insertModerationNotification(db, {
    id: `submission-rejected:${submissionId || readTextValue(nextRecord.id) || 'route'}:${nextReviewUpdatedAt || 'now'}`,
    kind: 'submission_rejected',
    routeId: readTextValue(nextRecord.id),
    routeName,
    submissionId,
    title: 'Cesta byla zamítnutá',
    message: reviewComment
      ? `${routeName}: ${reviewComment}`
      : `${routeName}: moderátor submission definitivně zamítl.`,
    createdAt: nextReviewUpdatedAt || new Date().toISOString(),
  });
}

async function maybeCreateVerificationNotification(
  db: Awaited<ReturnType<typeof getDatabase>>,
  previousRecord: Record<string, unknown> | null,
  nextRecord: Record<string, unknown>
): Promise<void> {
  const previousStatus = readTextValue(previousRecord?.verification_status) || 'unverified';
  const nextStatus = readTextValue(nextRecord.verification_status) || 'unverified';
  if (previousStatus === 'verified' || nextStatus !== 'verified') {
    return;
  }

  const createdAt =
    readTextValue(nextRecord.verified_at) || readTextValue(nextRecord.updated_at) || new Date().toISOString();
  await insertModerationNotification(db, {
    id: `account-verified:${readTextValue(nextRecord.id) || 'profile'}:${createdAt}`,
    kind: 'account_verified',
    routeId: null,
    routeName: null,
    submissionId: null,
    title: 'Účet je ověřený',
    message: 'Moderátor vám odemkl přímé publikování do otevřené databáze.',
    createdAt,
  });
}

async function insertModerationNotification(
  db: Awaited<ReturnType<typeof getDatabase>>,
  input: {
    id: string;
    kind: string;
    routeId: string | null;
    routeName: string | null;
    submissionId: string | null;
    title: string;
    message: string;
    createdAt: string;
  }
): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO moderation_notifications (
       id,
       kind,
       route_id,
       route_name,
       submission_id,
       title,
       message,
       created_at,
       read_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      input.id,
      input.kind,
      input.routeId,
      input.routeName,
      input.submissionId,
      input.title,
      input.message,
      input.createdAt,
    ]
  );
}

function readTextValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function generateLocalRouteId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

async function findLocalRouteByCatalogReference(
  db: Awaited<ReturnType<typeof getDatabase>>,
  catalogId: string
): Promise<{ id: string } | null> {
  return db.getFirstAsync<{ id: string }>(
    'SELECT id FROM routes WHERE catalog_route_id = ? OR published_catalog_id = ? LIMIT 1',
    [catalogId, catalogId]
  );
}

async function findRouteByNameAndPlace(
  db: Awaited<ReturnType<typeof getDatabase>>,
  bundle: PublicRouteBundle
): Promise<{
  id: string;
  catalog_route_id: string | null;
  published_catalog_id: string | null;
} | null> {
  const params = buildRouteNameUniquenessParams({
    name: bundle.route.name,
    area_id: bundle.area?.id ?? bundle.route.area_id ?? null,
    crag_id: bundle.crag?.id ?? bundle.route.crag_id ?? null,
    sector_id: bundle.sector?.id ?? bundle.route.sector_id ?? null,
    latitude: bundle.route.latitude,
    longitude: bundle.route.longitude,
  });

  return db.getFirstAsync<{
    id: string;
    catalog_route_id: string | null;
    published_catalog_id: string | null;
  }>(
    `SELECT id, catalog_route_id, published_catalog_id
       FROM routes
      WHERE ${getRouteNameUniquenessWhereSql()}
      LIMIT 1`,
    params
  );
}

async function linkExistingRouteToCatalog(
  db: Awaited<ReturnType<typeof getDatabase>>,
  routeId: string,
  bundle: PublicRouteBundle,
  now: string
): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = OFF');

  try {
    await db.withTransactionAsync(async () => {
      if (bundle.area) {
        await upsertEntityRecord(db, 'areas', await mergeCatalogArea(db, bundle.area, now));
      }

      if (bundle.crag) {
        await upsertEntityRecord(db, 'crags', {
          ...bundle.crag,
          created_at: bundle.crag.created_at || now,
          updated_at: bundle.crag.updated_at || bundle.crag.created_at || now,
          synced: 0,
        });
      }

      if (bundle.sector) {
        await upsertEntityRecord(db, 'sectors', {
          ...bundle.sector,
          created_at: bundle.sector.created_at || now,
          updated_at: bundle.sector.updated_at || bundle.sector.created_at || now,
          synced: 0,
        });
      }

      await db.runAsync(
        `UPDATE routes
            SET catalog_route_id = ?,
                catalog_source = ?,
                catalog_route_updated_at = ?,
                updated_at = ?,
                synced = 0
          WHERE id = ?`,
        [
          bundle.id,
          bundle.source ?? null,
          bundle.route.updated_at || now,
          now,
          routeId,
        ]
      );
    });
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON');
  }
}
