import { getDatabase } from './database';
import { ModerationNotification } from '../types';

function mapRow(row: any): ModerationNotification {
  return {
    id: row.id,
    kind: row.kind,
    route_id: row.route_id ?? null,
    route_name: row.route_name ?? null,
    submission_id: row.submission_id ?? null,
    title: row.title,
    message: row.message,
    created_at: row.created_at,
    read_at: row.read_at ?? null,
  };
}

export async function getModerationNotifications(): Promise<ModerationNotification[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM moderation_notifications
      ORDER BY read_at IS NOT NULL ASC, created_at DESC, id DESC`
  );
  return rows.map(mapRow);
}

export async function countUnreadModerationNotifications(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count
       FROM moderation_notifications
      WHERE read_at IS NULL`
  );
  return Number(row?.count || 0);
}

export async function markModerationNotificationRead(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE moderation_notifications
        SET read_at = COALESCE(read_at, ?)
      WHERE id = ?`,
    [new Date().toISOString(), id]
  );
}

export async function markAllModerationNotificationsRead(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE moderation_notifications
        SET read_at = ?
      WHERE read_at IS NULL`,
    [new Date().toISOString()]
  );
}
