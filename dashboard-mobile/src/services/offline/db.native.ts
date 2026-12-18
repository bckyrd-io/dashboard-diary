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

function legacyDbFile(): File {
  const dir = String(defaultDatabaseDirectory ?? '').replace(/[\\/]+$/, '');
  return new File(`${dir}/${LEGACY_DB_NAME}`);
}

// Copies every row of every mirror table from the pre-rebrand database into
// the freshly created one. Returns false when there is nothing to migrate.
async function migrateFromLegacy(target: SQLiteDatabase): Promise<boolean> {
  if (!legacyDbFile().exists) return false;

  const legacy = await openDatabaseAsync(LEGACY_DB_NAME);
  try {
    let copied = 0;
    await target.withTransactionAsync(async () => {
      for (const table of MIGRATABLE_TABLES) {
        const columns = TABLE_COLUMNS[table as keyof typeof TABLE_COLUMNS];
        if (!columns || columns.length === 0) continue;

        const rows = await legacy.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
        if (rows.length === 0) continue;

        const placeholders = columns.map(() => '?').join(', ');
        for (const row of rows) {
          await target.runAsync(
            `INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
            columns.map((column) => row[column] ?? null) as never[]
          );
        }
        copied += rows.length;
      }
    });
    return copied > 0;
  } finally {
    await legacy.closeAsync();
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

      // v3 migration: branches gained the NFC tag ID column. SCHEMA_SQL's
      // CREATE TABLE IF NOT EXISTS won't alter an existing v2 table, so add
      // the column when it's missing (idempotent: checked every open).
      const branchColumns = await native.getAllAsync<{ name: string }>(
        'PRAGMA table_info(branches)'
      );
      if (!branchColumns.some((column) => column.name === 'tagId')) {
        await native.execAsync('ALTER TABLE branches ADD COLUMN tagId TEXT');
      }

      // One-time carry-over from the pre-rebrand file. If the copy fails for
      // any reason, fall back to the legacy file so queued offline changes are
      // never lost — a fresh mirror is rebuildable, an unsent outbox is not.
      try {
        await migrateFromLegacy(native);
      } catch (error) {
        console.warn('Offline DB migration failed, keeping legacy database', error);
        await native.closeAsync();
        const legacy = await openDatabaseAsync(LEGACY_DB_NAME);
        await legacy.execAsync('PRAGMA journal_mode = WAL;');
        await legacy.execAsync(SCHEMA_SQL);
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
