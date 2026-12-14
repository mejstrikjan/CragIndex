import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Fronta smazání, která ještě neví server.
 *
 * Záznamy se lokálně mažou natvrdo, takže po smazání už v tabulce není řádek,
 * na kterém by šlo držet příznak `synced = 0`. Bez téhle fronty se server
 * o smazání nikdy nedozvěděl: záznam na něm zůstal a po reinstalaci nebo na
 * druhém zařízení se vrátil.
 *
 * Volá se uvnitř stejné transakce jako samotný DELETE a vždycky PŘED ním -
 * výběr mazaných řádků se dělá dotazem nad ještě existujícími daty.
 */
export type DeletableSyncEntity = 'areas' | 'crags' | 'sectors' | 'routes' | 'ascents' | 'sessions';

export interface PendingSyncDeletion {
  entity: DeletableSyncEntity;
  record_id: string;
  deleted_at: string;
}

export const SYNC_DELETIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS sync_deletions (
    entity TEXT NOT NULL,
    record_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    PRIMARY KEY (entity, record_id)
  );
`;

/** Zapíše do fronty všechny řádky tabulky, které vyhovují podmínce. */
export async function queueDeletions(
  db: SQLiteDatabase,
  entity: DeletableSyncEntity,
  where: string,
  params: (string | number | null)[]
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_deletions (entity, record_id, deleted_at)
     SELECT ?, id, ? FROM ${entity} WHERE ${where}`,
    [entity, new Date().toISOString(), ...params]
  );
}

/**
 * Označí k odeslání řádky, kterým smazání nadřazeného záznamu vynuluje cizí
 * klíč (ON DELETE SET NULL).
 *
 * Databáze odkaz vynuluje sama, ale `synced` ani `updated_at` nezmění, takže
 * by server dál držel odkaz na smazanou oblast nebo sektor. `updated_at` se
 * posouvá schválně: je součástí identifikátoru změny a beze změny by server
 * odeslání vyhodnotil jako opakované.
 */
export async function touchForSync(
  db: SQLiteDatabase,
  entity: Exclude<DeletableSyncEntity, 'ascents' | 'areas'>,
  where: string,
  params: (string | number | null)[]
): Promise<void> {
  await db.runAsync(`UPDATE ${entity} SET synced = 0, updated_at = ? WHERE ${where}`, [
    new Date().toISOString(),
    ...params,
  ]);
}

export async function getPendingDeletions(db: SQLiteDatabase): Promise<PendingSyncDeletion[]> {
  return db.getAllAsync<PendingSyncDeletion>(
    'SELECT entity, record_id, deleted_at FROM sync_deletions ORDER BY deleted_at'
  );
}
