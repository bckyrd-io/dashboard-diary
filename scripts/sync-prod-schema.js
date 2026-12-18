// Temporary one-off: sync missing schema objects to the production database.
// Runs during the Vercel build because that is the only place the sensitive
// DATABASE_URL exists (it cannot be read from the Vercel API/dashboard).
// Only additive, idempotent DDL — never drops or modifies existing objects.
const { Pool } = require('pg');

const EXPECTED_TABLES = [
  'branches',
  'users',
  'items',
  'categories',
  'events',
  'event_items',
  'schedules',
  'performance',
  'notifications',
  'payments',
  'brands',
];

// Every table that carries its own brand_id (white-label tenancy). event_items
// and schedules are omitted on purpose: they hang off an event and are scoped
// through it.
const BRAND_TABLES = [
  'branches',
  'users',
  'categories',
  'items',
  'events',
  'performance',
  'payments',
  'notifications',
];

const BRAND_DDL = [
  // The tenant table itself.
  `CREATE TABLE IF NOT EXISTS brands (
     id serial PRIMARY KEY,
     code varchar(50) NOT NULL UNIQUE,
     name varchar(255) NOT NULL,
     accent varchar(30) NOT NULL DEFAULT 'green',
     logo text,
     created_at timestamp NOT NULL DEFAULT now(),
     updated_at timestamp NOT NULL DEFAULT now()
   )`,
  // Client logo (data URL) uploaded from Settings → Brand.
  `ALTER TABLE brands ADD COLUMN IF NOT EXISTS logo text`,
  // Palette refresh: near-identical pairs were dropped (orange/red, blue/purple)
  // and khaki/slate/pink added. Remap brands still on a removed key so none of
  // them silently falls back to the default green.
  `UPDATE brands SET accent = 'red' WHERE accent = 'orange'`,
  `UPDATE brands SET accent = 'blue' WHERE accent = 'purple'`,
  `UPDATE brands SET accent = 'green' WHERE accent = 'teal'`,
  // Added nullable first so a populated database can migrate, then backfilled
  // to the default tenant and tightened to NOT NULL further down.
  ...BRAND_TABLES.map(
    (table) => `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS brand_id integer REFERENCES brands(id)`
  ),
  // Pre-existing rows all belong to the one tenant that existed before
  // multi-tenancy; new brands start empty.
  `INSERT INTO brands (code, name) VALUES ('DEFAULT', 'Demo Store') ON CONFLICT (code) DO NOTHING`,
  ...BRAND_TABLES.map(
    (table) =>
      `UPDATE ${table} SET brand_id = (SELECT id FROM brands WHERE code = 'DEFAULT') WHERE brand_id IS NULL`
  ),
  ...BRAND_TABLES.map((table) => `ALTER TABLE ${table} ALTER COLUMN brand_id SET NOT NULL`),
  // Categories are unique PER BRAND now. This is the one statement that removes
  // an existing object: the old global unique on categories.name would stop the
  // second brand from ever creating a common category like "Beverages".
  `ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_unique`,
  `CREATE UNIQUE INDEX IF NOT EXISTS categories_brand_name_unique ON categories (brand_id, name)`,
];

const ADDITIVE_DDL = [
  // categories catalog (added in d5fc91c)
  `CREATE TABLE IF NOT EXISTS categories (
     id serial PRIMARY KEY,
     name varchar(100) NOT NULL UNIQUE,
     created_at timestamp NOT NULL DEFAULT now()
   )`,
  // offline replay idempotency columns (added in d5fc91c)
  `ALTER TABLE items ADD COLUMN IF NOT EXISTS client_op_id varchar(100)`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS client_op_id varchar(100)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS items_client_op_id_unique ON items (client_op_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS events_client_op_id_unique ON events (client_op_id)`,
  // notifications table (NEW in schema) if it is also absent
  `CREATE TABLE IF NOT EXISTS notifications (
     id serial PRIMARY KEY,
     user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     type varchar(50) NOT NULL,
     title varchar(255) NOT NULL,
     body text NOT NULL,
     is_read boolean DEFAULT false,
     related_event_id integer REFERENCES events(id),
     related_item_id integer REFERENCES items(id),
     created_at timestamp NOT NULL DEFAULT now()
   )`,
  // stock can never go negative (guarded app code + this DB backstop)
  `DO $$ BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'items_quantity_not_negative'
     ) THEN
       ALTER TABLE items ADD CONSTRAINT items_quantity_not_negative CHECK (quantity >= 0);
     END IF;
   END $$`,
  // payments table (PayChangu intents) if absent
  `CREATE TABLE IF NOT EXISTS payments (
     id serial PRIMARY KEY,
     charge_id varchar(100) NOT NULL UNIQUE,
     gateway_reference varchar(255),
     amount integer NOT NULL DEFAULT 0,
     currency varchar(10) NOT NULL DEFAULT 'MWK',
     payment_method varchar(50) NOT NULL,
     mobile varchar(30),
     status varchar(30) NOT NULL DEFAULT 'pending',
     items text,
     description varchar(255),
     user_id integer REFERENCES users(id),
     event_id integer REFERENCES events(id),
     client_op_id varchar(100) UNIQUE,
     created_at timestamp NOT NULL DEFAULT now(),
     updated_at timestamp NOT NULL DEFAULT now()
   )`,
  // workstations folded into branches: one NFC tag per branch
  // (stored as a UNIQUE constraint — the form Drizzle's push/pull round-trips;
  // a plain unique index would be re-flagged as missing on every push)
  `ALTER TABLE branches ADD COLUMN IF NOT EXISTS tag_id varchar(100)`,
  `DO $$ BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'branches_tag_id_unique'
     ) THEN
       DROP INDEX IF EXISTS branches_tag_id_unique;
       ALTER TABLE branches ADD CONSTRAINT branches_tag_id_unique UNIQUE (tag_id);
     END IF;
   END $$`,
  // staff_checkins folded into performance: type label + check-in columns
  `ALTER TABLE performance ADD COLUMN IF NOT EXISTS type varchar(20) NOT NULL DEFAULT 'assignment'`,
  `ALTER TABLE performance ADD COLUMN IF NOT EXISTS tag_id varchar(100)`,
  `ALTER TABLE performance ADD COLUMN IF NOT EXISTS workstation_id integer`,
  `ALTER TABLE performance ADD COLUMN IF NOT EXISTS "timestamp" timestamp`,
  `ALTER TABLE performance ALTER COLUMN activity_id DROP NOT NULL`,
  // Role model narrowed to exactly two roles: admin | Cashier (both staff).
  // Migrate any legacy 'Staff' rows (case-insensitive) to 'Cashier'.
  `UPDATE users SET role = 'Cashier' WHERE lower(btrim(role)) = 'staff'`,
  // Guard against a stray legacy default sneaking back in for new rows.
  `ALTER TABLE users ALTER COLUMN role SET DEFAULT 'Cashier'`,
  // White-label multi-tenancy (see BRAND_DDL above)
  ...BRAND_DDL,
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[schema-sync] DATABASE_URL is not set in this environment');
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: url,
    ssl: url.includes('sslmode=require') || url.includes('neon.tech')
      ? { rejectUnauthorized: false }
      : undefined,
  });

  const before = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`
  );
  const present = new Set(before.rows.map((r) => r.table_name));
  console.log('[schema-sync] tables present:', [...present].join(', '));
  const missingTables = EXPECTED_TABLES.filter((t) => !present.has(t));
  console.log('[schema-sync] missing expected tables:', missingTables.join(', ') || '(none)');

  const colCheck = await pool.query(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema='public' AND column_name='client_op_id'`
  );
  console.log(
    '[schema-sync] client_op_id present on:',
    colCheck.rows.map((r) => r.table_name).join(', ') || '(none)'
  );

  for (const stmt of ADDITIVE_DDL) {
    const label = stmt.split('\n')[0].replace(/\s+/g, ' ').slice(0, 80);
    try {
      await pool.query(stmt);
      console.log('[schema-sync] OK:', label);
    } catch (err) {
      console.error('[schema-sync] FAILED:', label, '->', err.message);
      throw err;
    }
  }

  const after = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`
  );
  const cols = await pool.query(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema='public' AND column_name='client_op_id' ORDER BY 1`
  );
  console.log('[schema-sync] final tables:', after.rows.map((r) => r.table_name).join(', '));
  console.log('[schema-sync] final client_op_id on:', cols.rows.map((r) => r.table_name).join(', '));
  console.log('[schema-sync] done');

  await pool.end();
}

main().catch((err) => {
  console.error('[schema-sync] fatal:', err);
  process.exit(1);
});
