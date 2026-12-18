import { openDatabaseAsync, defaultDatabaseDirectory, type SQLiteDatabase } from 'expo-sqlite';
import { File } from 'expo-file-system';
import { SCHEMA_SQL, SCHEMA_VERSION, TABLE_COLUMNS } from './schema';
import type { OfflineDb } from './db';

// White-label build: the database file must not carry the old brand name.
const OFFLINE_DB_NAME = 'retail_pos.db';
// Pre-rebrand installs stored their mirror + outbox under this name. The outbox
// holds offline changes that have not reached the server yet, so it must be
// carried over rather than silently dropped.
const LEGACY_DB_NAME = 'sneaker_lounge.db';

// Every table the mirror owns, in FK-safe order for a fresh (empty) target.
const MIGRATABLE_TABLES = [
  'branches',
  'users',
  'categories',
  'items',
  'events',
  'event_items',
  'schedules',
  'performance',
  'notifications',
  'staff_checkins',
  'outbox',
  'id_map',
  'api_cache',
  'sync_meta',
] as const;

let dbPromise: Promise<OfflineDb> | null = null;

function wrap(db: SQLiteDatabase): OfflineDb {
  return {
    execAsync: (sql: string) => db.execAsync(sql),
    runAsync: async (sql: string, params?: unknown[]) => {
      const result = await db.runAsync(sql, (params ?? []) as never);
      return { lastInsertRowId: result.lastInsertRowId, changes: result.changes };
    },
    getAllAsync: <T = unknown>(sql: string, params?: unknown[]) =>
      db.getAllAsync<T>(sql, (params ?? []) as never),
    getFirstAsync: <T = unknown>(sql: string, params?: unknown[]) =>
      db.getFirstAsync<T>(sql, (params ?? []) as never),
    withTransactionAsync: (fn: () => Promise<void>) => db.withTransactionAsync(fn),
  };
}

// Absolute file:// URI for the pre-rebrand database. expo-file-system's File
// rejects bare paths ("URI is not absolute"), while both platforms report
// defaultDatabaseDirectory as a plain filesystem path (Android:
// /data/user/0/<pkg>/files/SQLite, iOS: /var/.../Documents/SQLite).
function legacyDbUri(): string {
  const dir = String(defaultDatabaseDirectory ?? '').replace(/[\\/]+$/, '');
  const path = `${dir}/${LEGACY_DB_NAME}`;
  return path.includes('://') ? path : `file://${path}`;
}

function legacyDbFile(): File {
  return new File(legacyDbUri());
}

// v3 migration: branches gained the NFC tag ID column. SCHEMA_SQL's
// CREATE TABLE IF NOT EXISTS won't alter an existing v2 table, so add
// the column when it's missing (idempotent: checked every open).
async function ensureTagIdColumn(db: SQLiteDatabase): Promise<void> {
  const branchColumns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(branches)'
  );
  if (!branchColumns.some((column) => column.name === 'tagId')) {
    await db.execAsync('ALTER TABLE branches ADD COLUMN tagId TEXT');
  }
}

// Copies every row of every mirror table from the pre-rebrand database into
// the freshly created one. Returns true when the legacy file existed and was
// processed — even when it held no rows — so the caller can retire it.
async function migrateFromLegacy(target: SQLiteDatabase): Promise<boolean> {
  if (!legacyDbFile().exists) return false;

  const legacy = await openDatabaseAsync(LEGACY_DB_NAME);
  try {
    // Older installs may predate some tables; a missing one must not abort
    // the carry-over of everything else.
    const legacyTables = new Set(
      (
        await legacy.getAllAsync<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'table'"
        )
      ).map((row) => row.name)
    );

    await target.withTransactionAsync(async () => {
      for (const table of MIGRATABLE_TABLES) {
        const columns = TABLE_COLUMNS[table];
        if (!columns || columns.length === 0) continue;
        if (!legacyTables.has(table)) continue;

        const rows = await legacy.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
        if (rows.length === 0) continue;

        // INSERT OR IGNORE on the primary keys makes the copy idempotent: a
        // retry after a partial failure never duplicates rows.
        const placeholders = columns.map(() => '?').join(', ');
        for (const row of rows) {
          await target.runAsync(
            `INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
            columns.map((column) => (row[column] === undefined ? null : row[column])) as never[]
          );
        }
      }

      // outbox.id is AUTOINCREMENT: explicit copied ids do not advance
      // sqlite_sequence, so the next queued change would collide with a
      // migrated row. Realign the counter to the highest copied id.
      await target.runAsync(`DELETE FROM sqlite_sequence WHERE name = 'outbox'`);
      await target.runAsync(
        `INSERT INTO sqlite_sequence (name, seq) SELECT 'outbox', COALESCE(MAX(id), 0) FROM outbox`
      );
    });
    return true;
  } finally {
    await legacy.closeAsync();
  }
}

// Best-effort retire of the pre-rebrand file once its rows are safely copied.
// Deleting it guarantees a stale snapshot (e.g. an already-drained outbox) can
// never be re-copied on a later launch. A leftover file is harmless anyway —
// the copy is idempotent on primary keys.
function removeLegacyDb(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const file = new File(`${legacyDbUri()}${suffix}`);
      if (file.exists) file.delete();
    } catch {
      /* best-effort */
    }
  }
}

export function isOfflineDbAvailable(): boolean {
  return true;
}

export async function initOfflineDb(): Promise<OfflineDb> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const native = await openDatabaseAsync(OFFLINE_DB_NAME);
      await native.execAsync('PRAGMA journal_mode = WAL;');
      await native.execAsync(SCHEMA_SQL);
      await ensureTagIdColumn(native);

      // One-time carry-over from the pre-rebrand file. If the copy fails for
      // any reason, fall back to the legacy file so queued offline changes are
      // never lost — a fresh mirror is rebuildable, an unsent outbox is not.
      try {
        if (await migrateFromLegacy(native)) {
          removeLegacyDb();
        }
      } catch (error) {
        console.warn('Offline DB migration failed, keeping legacy database', error);
        await native.closeAsync();
        const legacy = await openDatabaseAsync(LEGACY_DB_NAME);
        await legacy.execAsync('PRAGMA journal_mode = WAL;');
        await legacy.execAsync(SCHEMA_SQL);
        await ensureTagIdColumn(legacy);
        await legacy.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
        return wrap(legacy);
      }

      await native.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      return wrap(native);
    })();
  }

  return dbPromise;
}

export async function getOfflineDb(): Promise<OfflineDb> {
  return initOfflineDb();
}
