import { getDatabase } from './database';

/**
 * Fronta neodeslané zpětné vazby.
 *
 * Aplikace je offline-first a na chybu se narazí klidně na skále bez signálu.
 * Zpráva se proto nejdřív uloží sem a odejde, až bude server dostupný —
 * uživatel ji nemusí psát znovu ani čekat, až se připojí.
 */

export type QueuedFeedbackKind = 'bug' | 'idea' | 'other';

export interface QueuedFeedback {
  id: string;
  kind: QueuedFeedbackKind;
  message: string;
  contact_email: string;
  app_screen: string;
  app_version: string;
  platform: string;
  os_version: string;
  device_model: string;
  created_at: string;
  attempt_count: number;
  last_attempt_at: string | null;
  last_error: string;
}

export type QueuedFeedbackInput = Omit<
  QueuedFeedback,
  'id' | 'created_at' | 'attempt_count' | 'last_attempt_at' | 'last_error'
>;

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function enqueueFeedback(input: QueuedFeedbackInput): Promise<string> {
  const db = await getDatabase();
  const id = generateId();

  await db.runAsync(
    `INSERT INTO feedback_queue (
      id, kind, message, contact_email, app_screen,
      app_version, platform, os_version, device_model, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.kind,
      input.message,
      input.contact_email,
      input.app_screen,
      input.app_version,
      input.platform,
      input.os_version,
      input.device_model,
      new Date().toISOString(),
    ]
  );

  return id;
}

/** Nejstarší první — zprávy mají odejít v tom pořadí, v jakém je uživatel psal. */
export async function getQueuedFeedback(limit = 20): Promise<QueuedFeedback[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM feedback_queue ORDER BY created_at ASC, id ASC LIMIT ?`,
    [limit]
  );
  return rows.map(mapRow);
}

export async function countQueuedFeedback(): Promise<number> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM feedback_queue`
  );
  return Number(row?.count ?? 0);
}

export async function deleteQueuedFeedback(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`DELETE FROM feedback_queue WHERE id = ?`, [id]);
}

/** Zaznamená nepovedený pokus, ať je v UI vidět, na čem to stojí. */
export async function recordFeedbackAttempt(id: string, error: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE feedback_queue
     SET attempt_count = attempt_count + 1,
         last_attempt_at = ?,
         last_error = ?
     WHERE id = ?`,
    [new Date().toISOString(), error.slice(0, 500), id]
  );
}

function mapRow(row: any): QueuedFeedback {
  return {
    id: row.id,
    kind: row.kind === 'idea' || row.kind === 'other' ? row.kind : 'bug',
    message: row.message ?? '',
    contact_email: row.contact_email ?? '',
    app_screen: row.app_screen ?? '',
    app_version: row.app_version ?? '',
    platform: row.platform ?? '',
    os_version: row.os_version ?? '',
    device_model: row.device_model ?? '',
    created_at: row.created_at,
    attempt_count: Number(row.attempt_count ?? 0),
    last_attempt_at: row.last_attempt_at ?? null,
    last_error: row.last_error ?? '',
  };
}
