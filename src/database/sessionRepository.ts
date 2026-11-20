import { getDatabase } from './database';
import { ClimbingSession, AscentStyle, GradeSystem, getGradesForSystem } from '../types';
import { formatStoredDate, formatTimeOfDay, getTodayStoredDate } from '../utils/date';

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export interface SessionSummary extends ClimbingSession {
  ascentCount: number;
}

export interface SessionAnalytics {
  session: SessionSummary;
  successfulAscents: number;
  uniqueRoutes: number;
  averageGradeLabel: string | null;
  averageGradeSystem: GradeSystem | null;
  styleCounts: Record<AscentStyle, number>;
}

export function getSuggestedSessionName(date = getTodayStoredDate()): string {
  return buildAutoSessionName(date, null, new Date().toISOString());
}

export async function getActiveSession(): Promise<ClimbingSession | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>('SELECT * FROM sessions WHERE active = 1 ORDER BY started_at DESC LIMIT 1');
  return row ? mapRow(row) : null;
}

export async function startSession(config?: {
  name?: string;
  notes?: string;
  autoName?: boolean;
  /** Oblast, ve které se leze. Slouží jako kontext pro seznam cest. */
  areaId?: string | null;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateId();
  const now = new Date().toISOString();
  const date = getTodayStoredDate();
  const areaId = config?.areaId?.trim() ? config.areaId.trim() : null;
  const areaName = areaId ? await getAreaName(db, areaId) : null;
  const autoName = config?.autoName ?? !config?.name?.trim();
  // Automatický název zná oblast hned při startu, nemusí čekat na první
  // výstup jako `refreshSessionAutoName`.
  const label = autoName
    ? buildAutoSessionName(date, areaName, now)
    : config?.name?.trim() || buildAutoSessionName(date, areaName, now);
  const notes = config?.notes?.trim() ?? '';

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE sessions
       SET active = 0, ended_at = COALESCE(ended_at, ?), updated_at = ?, synced = 0
       WHERE active = 1`,
      [now, now]
    );

    await db.runAsync(
      `INSERT INTO sessions (id, name, notes, date, area_id, auto_name, started_at, ended_at, active, created_at, updated_at, synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?, 0)`,
      [id, label, notes, date, areaId, autoName ? 1 : 0, now, now, now]
    );
  });

  return id;
}

/**
 * Ukončí běžící session.
 *
 * `endedAt` se dá předat explicitně - automatické ukončení po nečinnosti ho
 * nastavuje na poslední aktivitu, ne na okamžik ukončení. Jinak by session
 * zapomenutá na dva dny vykázala nesmyslnou délku.
 */
export async function endActiveSession(options?: { endedAt?: string }): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const endedAt = options?.endedAt ?? now;
  await db.runAsync(
    `UPDATE sessions
     SET active = 0, ended_at = ?, updated_at = ?, synced = 0
     WHERE active = 1`,
    [endedAt, now]
  );
}

/**
 * Poslední aktivita v session: nejnovější zapsaný výstup, a když žádný není,
 * tak začátek session.
 */
export async function getSessionLastActivityAt(sessionId: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `SELECT
       s.started_at AS started_at,
       MAX(a.created_at) AS last_ascent_at
     FROM sessions s
     LEFT JOIN ascents a ON a.session_id = s.id
     WHERE s.id = ?
     GROUP BY s.id`,
    [sessionId]
  );

  if (!row) {
    return null;
  }

  return row.last_ascent_at || row.started_at || null;
}

/** Sektor rozlezený v session, s počtem zapsaných výstupů. */
export interface SessionSectorProgress {
  sectorId: string | null;
  sectorName: string;
  ascentCount: number;
}

/**
 * Rozlezené sektory v session, od nejvíc rozlezeného.
 *
 * Cesty bez sektoru se slučují do jedné položky - pod skalami je důležité, co
 * už je zapsané, ne jak je to zařazené v hierarchii.
 */
export async function getSessionSectorProgress(
  sessionId: string
): Promise<SessionSectorProgress[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT
       sectors.id AS sector_id,
       COALESCE(sectors.name, crags.name, 'Bez sektoru') AS sector_name,
       COUNT(*) AS ascent_count
     FROM ascents
     JOIN routes ON routes.id = ascents.route_id
     LEFT JOIN sectors ON sectors.id = routes.sector_id
     LEFT JOIN crags ON crags.id = routes.crag_id
     WHERE ascents.session_id = ?
     GROUP BY sectors.id, sector_name
     ORDER BY ascent_count DESC, sector_name COLLATE NOCASE ASC`,
    [sessionId]
  );

  return rows.map((row) => ({
    sectorId: row.sector_id ?? null,
    sectorName: row.sector_name,
    ascentCount: row.ascent_count ?? 0,
  }));
}

/**
 * Poslední dokončená session.
 *
 * `getLatestSessionSummary` vrací i tu běžící, což se pro „neběží nic" nedá
 * použít - tohle bere jen ukončené.
 */
export async function getLastFinishedSessionSummary(): Promise<SessionSummary | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `SELECT s.*, COUNT(a.id) as ascent_count
     FROM sessions s
     LEFT JOIN ascents a ON a.session_id = s.id
     WHERE s.active = 0
     GROUP BY s.id
     ORDER BY COALESCE(s.ended_at, s.started_at) DESC
     LIMIT 1`
  );
  return row ? mapSummaryRow(row) : null;
}

export async function getActiveSessionSummary(): Promise<SessionSummary | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `SELECT s.*, COUNT(a.id) as ascent_count
     FROM sessions s
     LEFT JOIN ascents a ON a.session_id = s.id
     WHERE s.active = 1
     GROUP BY s.id
     ORDER BY s.started_at DESC
     LIMIT 1`
  );
  return row ? mapSummaryRow(row) : null;
}

export async function getLatestSessionSummary(): Promise<SessionSummary | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    `SELECT s.*, COUNT(a.id) as ascent_count
     FROM sessions s
     LEFT JOIN ascents a ON a.session_id = s.id
     GROUP BY s.id
     ORDER BY s.started_at DESC
     LIMIT 1`
  );
  return row ? mapSummaryRow(row) : null;
}

export async function getSessionCount(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>('SELECT COUNT(*) as count FROM sessions');
  return row?.count ?? 0;
}

export async function getRecentSessions(limit = 5): Promise<ClimbingSession[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM sessions ORDER BY started_at DESC LIMIT ?`,
    [limit]
  );
  return rows.map(mapRow);
}

export async function getRecentSessionSummaries(limit = 8): Promise<SessionSummary[]> {
  const rows = await getSessionSummaryRows(limit);
  return rows.map(mapSummaryRow);
}

export async function getAllSessionSummaries(): Promise<SessionSummary[]> {
  const rows = await getSessionSummaryRows();
  return rows.map(mapSummaryRow);
}

async function getSessionSummaryRows(limit?: number): Promise<any[]> {
  const db = await getDatabase();
  const query = `SELECT s.*, COUNT(a.id) as ascent_count
     FROM sessions s
     LEFT JOIN ascents a ON a.session_id = s.id
     GROUP BY s.id
     ORDER BY s.started_at DESC${typeof limit === 'number' ? '\n     LIMIT ?' : ''}`;
  return typeof limit === 'number'
    ? db.getAllAsync<any>(query, [limit])
    : db.getAllAsync<any>(query);
}

export async function updateSession(
  id: string,
  session: {
    name?: string;
    notes?: string;
    auto_name?: boolean;
    /** `null` oblast odebere. */
    area_id?: string | null;
  }
): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const fields: string[] = ['updated_at = ?', 'synced = 0'];
  const values: Array<string | number | null> = [now];

  if (session.name !== undefined) {
    fields.push('name = ?');
    values.push(session.name.trim());
  }
  if (session.notes !== undefined) {
    fields.push('notes = ?');
    values.push(session.notes.trim());
  }
  if (session.auto_name !== undefined) {
    fields.push('auto_name = ?');
    values.push(session.auto_name ? 1 : 0);
  }
  if (session.area_id !== undefined) {
    fields.push('area_id = ?');
    values.push(session.area_id?.trim() ? session.area_id.trim() : null);
  }

  values.push(id);
  await db.runAsync(`UPDATE sessions SET ${fields.join(', ')} WHERE id = ?`, values);

  if (session.auto_name === true) {
    await refreshSessionAutoName(id);
  }
}

export async function getSessionAnalytics(sessionId: string): Promise<SessionAnalytics | null> {
  const db = await getDatabase();
  const summary = await db.getFirstAsync<any>(
    `SELECT s.*, COUNT(a.id) as ascent_count
     FROM sessions s
     LEFT JOIN ascents a ON a.session_id = s.id
     WHERE s.id = ?
     GROUP BY s.id`,
    [sessionId]
  );

  if (!summary) {
    return null;
  }

  const rows = await db.getAllAsync<any>(
    `SELECT a.route_id, a.style, a.success, r.grade_system, r.grade_index
     FROM ascents a
     LEFT JOIN routes r ON r.id = a.route_id
     WHERE a.session_id = ?`,
    [sessionId]
  );

  const styleCounts: Record<AscentStyle, number> = {
    onsight: 0,
    flash: 0,
    redpoint: 0,
    toprope: 0,
    project: 0,
  };
  const uniqueRoutes = new Set<string>();
  let successfulAscents = 0;
  const gradesBySystem = new Map<GradeSystem, number[]>();

  rows.forEach((row) => {
    if (row.route_id) {
      uniqueRoutes.add(row.route_id);
    }
    if (row.style in styleCounts) {
      styleCounts[row.style as AscentStyle] += 1;
    }
    if (row.success === 1) {
      successfulAscents += 1;
    }
    if (
      typeof row.grade_system === 'string' &&
      typeof row.grade_index === 'number' &&
      row.grade_index >= 0
    ) {
      const system = row.grade_system as GradeSystem;
      gradesBySystem.set(system, [...(gradesBySystem.get(system) ?? []), row.grade_index]);
    }
  });

  let averageGradeSystem: GradeSystem | null = null;
  let averageGradeLabel: string | null = null;
  let bestCount = -1;

  gradesBySystem.forEach((values, system) => {
    if (values.length <= bestCount) {
      return;
    }
    bestCount = values.length;
    averageGradeSystem = system;
    const averageIndex = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
    averageGradeLabel = getGradesForSystem(system)[averageIndex] ?? null;
  });

  return {
    session: mapSummaryRow(summary),
    successfulAscents,
    uniqueRoutes: uniqueRoutes.size,
    averageGradeLabel,
    averageGradeSystem,
    styleCounts,
  };
}

export async function refreshSessionAutoName(sessionId: string): Promise<void> {
  const db = await getDatabase();
  const session = await db.getFirstAsync<any>(
    'SELECT id, date, area_id, auto_name, started_at FROM sessions WHERE id = ?',
    [sessionId]
  );

  if (!session || session.auto_name !== 1) {
    return;
  }

  // Oblast zvolená při startu session je autoritativní. Dopočet z výstupů je
  // záloha pro session, které oblast nemají (starší, nebo spuštěné bez GPS).
  const explicitAreaName = session.area_id ? await getAreaName(db, session.area_id) : null;

  const dominantArea = await db.getFirstAsync<any>(
    `SELECT areas.name, COUNT(*) as route_count
     FROM ascents
     JOIN routes ON routes.id = ascents.route_id
     JOIN areas ON areas.id = routes.area_id
     WHERE ascents.session_id = ?
     GROUP BY areas.id, areas.name
     ORDER BY route_count DESC, areas.name ASC
     LIMIT 1`,
    [sessionId]
  );

  const nextName = buildAutoSessionName(
    session.date,
    explicitAreaName ?? dominantArea?.name ?? null,
    session.started_at
  );
  await db.runAsync(
    `UPDATE sessions
     SET name = ?, updated_at = ?, synced = 0
     WHERE id = ?`,
    [nextName, new Date().toISOString(), sessionId]
  );
}

function mapRow(row: any): ClimbingSession {
  return {
    id: row.id,
    name: row.name,
    notes: row.notes ?? '',
    date: row.date,
    area_id: row.area_id ?? null,
    auto_name: row.auto_name === 1,
    started_at: row.started_at,
    ended_at: row.ended_at ?? null,
    active: row.active === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    synced: row.synced === 1,
  };
}

function mapSummaryRow(row: any): SessionSummary {
  return {
    ...mapRow(row),
    ascentCount: row.ascent_count ?? 0,
  };
}

/**
 * Jméno pro automaticky pojmenovanou session.
 *
 * Čas začátku tu je schválně: bez něj mají dvě session ve stejný den a
 * oblasti úplně stejný popisek a v seznamu je nejde od sebe odlišit.
 */
async function getAreaName(db: Awaited<ReturnType<typeof getDatabase>>, areaId: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ name: string }>('SELECT name FROM areas WHERE id = ?', [
    areaId,
  ]);
  return row?.name ?? null;
}

function buildAutoSessionName(
  date: string,
  areaName?: string | null,
  startedAt?: string | null
): string {
  const parts = [formatStoredDate(date), formatTimeOfDay(startedAt), areaName?.trim() || ''];
  return parts.filter(Boolean).join(' · ');
}
