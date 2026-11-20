import { getDatabase } from './database';
import { Ascent, AscentCategory } from '../types';
import { getActiveSession, refreshSessionAutoName } from './sessionRepository';
import { getTodayStoredDate, parseStoredDate, toStoredDate } from '../utils/date';

export interface ActivityDay {
  date: string;
  ascentCount: number;
}

export interface ActivityAnalytics {
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  ascentsLast7Days: number;
  ascentsLast30Days: number;
  heatmap: ActivityDay[];
}

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function getAllAscents(): Promise<Ascent[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM ascents ORDER BY date DESC, created_at DESC');
  return rows.map(mapRow);
}

export async function getAscentsByRoute(routeId: string): Promise<Ascent[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM ascents WHERE route_id = ? ORDER BY date DESC',
    [routeId]
  );
  return rows.map(mapRow);
}

export async function getAscentById(id: string): Promise<Ascent | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>('SELECT * FROM ascents WHERE id = ?', [id]);
  return row ? mapRow(row) : null;
}

export async function insertAscent(ascent: {
  route_id: string;
  date: string;
  style: string;
  category: AscentCategory;
  session_id?: string | null;
  success: boolean;
  notes: string;
}): Promise<string> {
  const db = await getDatabase();
  const id = generateId();
  const now = new Date().toISOString();
  const activeSession = ascent.session_id === undefined ? await getActiveSession() : null;
  const sessionId = ascent.session_id === undefined ? activeSession?.id ?? null : ascent.session_id;
  await db.runAsync(
    `INSERT INTO ascents (id, route_id, session_id, date, style, category, success, notes, created_at, updated_at, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [id, ascent.route_id, sessionId, ascent.date, ascent.style, ascent.category, ascent.success ? 1 : 0, ascent.notes, now, now]
  );
  if (sessionId) {
    await refreshSessionAutoName(sessionId);
  }
  return id;
}

export async function updateAscent(id: string, ascent: {
  date?: string;
  style?: string;
  category?: AscentCategory;
  session_id?: string | null;
  success?: boolean;
  notes?: string;
}): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const current = await getAscentById(id);
  const fields: string[] = ['updated_at = ?', 'synced = 0'];
  const values: any[] = [now];

  if (ascent.date !== undefined) { fields.push('date = ?'); values.push(ascent.date); }
  if (ascent.style !== undefined) { fields.push('style = ?'); values.push(ascent.style); }
  if (ascent.category !== undefined) { fields.push('category = ?'); values.push(ascent.category); }
  if (ascent.session_id !== undefined) { fields.push('session_id = ?'); values.push(ascent.session_id); }
  if (ascent.success !== undefined) { fields.push('success = ?'); values.push(ascent.success ? 1 : 0); }
  if (ascent.notes !== undefined) { fields.push('notes = ?'); values.push(ascent.notes); }

  values.push(id);
  await db.runAsync(`UPDATE ascents SET ${fields.join(', ')} WHERE id = ?`, values);

  const nextSessionId = ascent.session_id !== undefined ? ascent.session_id : current?.session_id ?? null;
  const sessionsToRefresh = new Set<string>();
  if (current?.session_id) {
    sessionsToRefresh.add(current.session_id);
  }
  if (nextSessionId) {
    sessionsToRefresh.add(nextSessionId);
  }

  for (const sessionId of sessionsToRefresh) {
    await refreshSessionAutoName(sessionId);
  }
}

export async function deleteAscent(id: string): Promise<void> {
  const db = await getDatabase();
  const current = await getAscentById(id);
  await db.runAsync('DELETE FROM ascents WHERE id = ?', [id]);
  if (current?.session_id) {
    await refreshSessionAutoName(current.session_id);
  }
}

export async function getAscentCountForRoute(routeId: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<any>(
    'SELECT COUNT(*) as count FROM ascents WHERE route_id = ?',
    [routeId]
  );
  return row?.count ?? 0;
}

/** Počet výstupů zapsaných k danému dni (`YYYY-MM-DD`). */
export async function getAscentCountForDate(date: string): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM ascents WHERE date = ?',
    [date]
  );
  return row?.count ?? 0;
}

export async function getActivityAnalytics(windowDays = 84): Promise<ActivityAnalytics> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ date: string; ascent_count: number }>(
    `SELECT date, COUNT(*) as ascent_count
       FROM ascents
      GROUP BY date
      ORDER BY date ASC`
  );

  const ascentCountByDate = new Map(rows.map((row) => [row.date, row.ascent_count]));
  const activeDates = rows.map((row) => row.date);
  const today = parseStoredDate(getTodayStoredDate());
  const heatmapStart = new Date(today);
  heatmapStart.setDate(heatmapStart.getDate() - (windowDays - 1));

  let activeDays = 0;
  let ascentsLast7Days = 0;
  let ascentsLast30Days = 0;
  const heatmap: ActivityDay[] = [];

  for (let offset = 0; offset < windowDays; offset += 1) {
    const date = new Date(heatmapStart);
    date.setDate(heatmapStart.getDate() + offset);
    const dateKey = toStoredDate(date);
    const ascentCount = ascentCountByDate.get(dateKey) ?? 0;
    heatmap.push({ date: dateKey, ascentCount });
    if (ascentCount > 0) {
      activeDays += 1;
    }
    if (offset >= windowDays - 7) {
      ascentsLast7Days += ascentCount;
    }
    if (offset >= windowDays - 30) {
      ascentsLast30Days += ascentCount;
    }
  }

  let currentStreak = 0;
  if (activeDates.length > 0) {
    const lastActiveDate = parseStoredDate(activeDates[activeDates.length - 1]);
    if (dayDifference(today, lastActiveDate) <= 1) {
      currentStreak = 1;
      for (let index = activeDates.length - 2; index >= 0; index -= 1) {
        const previousDate = parseStoredDate(activeDates[index]);
        const nextDate = parseStoredDate(activeDates[index + 1]);
        if (dayDifference(nextDate, previousDate) !== 1) {
          break;
        }
        currentStreak += 1;
      }
    }
  }

  let longestStreak = 0;
  let runningStreak = 0;
  let previousDateValue: Date | null = null;
  activeDates.forEach((dateKey) => {
    const currentDateValue = parseStoredDate(dateKey);
    if (!previousDateValue || dayDifference(currentDateValue, previousDateValue) !== 1) {
      runningStreak = 1;
    } else {
      runningStreak += 1;
    }
    longestStreak = Math.max(longestStreak, runningStreak);
    previousDateValue = currentDateValue;
  });

  return {
    currentStreak,
    longestStreak,
    activeDays,
    ascentsLast7Days,
    ascentsLast30Days,
    heatmap,
  };
}

function mapRow(row: any): Ascent {
  return {
    id: row.id,
    route_id: row.route_id,
    session_id: row.session_id ?? null,
    date: row.date,
    style: row.style,
    category: row.category ?? '',
    success: row.success === 1,
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
    synced: row.synced === 1,
  };
}

function dayDifference(left: Date, right: Date): number {
  return Math.round((left.getTime() - right.getTime()) / 86400000);
}
