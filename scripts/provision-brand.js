// Provision a new client (brand + its admin login) for the white-label app.
//
// This is intentionally NOT a public signup endpoint: a purchasing client is
// created by the vendor running this script on the server, where DATABASE_URL
// lives.
//
//   DATABASE_URL=postgresql://... node scripts/provision-brand.js \
//     --code ACME --name "Acme Retail" --admin admin001
//
// Password sources (first match wins):
//   1. --password <pw>        (fine for local/dev; visible in shell history)
//   2. BRAND_ADMIN_PASSWORD   environment variable (preferred)
// Without either, the script refuses to run so a weak default can never be
// created by accident.
//
// Options:
//   --code <CODE>       stable tenant identifier, uppercase, unique (required)
//   --name <NAME>       display name shown across the app (required)
//   --admin <USERNAME>  admin login for the brand (required)
//   --password <PW>     admin password (or set BRAND_ADMIN_PASSWORD)
//   --accent <COLOR>    one of green|blue|purple|orange|red|teal (default green)
//   --branch <NAME>     first branch name (default: "<name> Main")
//   --location <LOC>    first branch location (default: "Main")
//   --email <EMAIL>     admin email (default: <admin>@<code-lowercased>.local)
//
// Idempotency: fails fast if the brand code or the admin username already
// exists, so re-running never silently overwrites a client.
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { config } = require('dotenv');

config({ path: '.env.development.local' });
config({ path: '.env.local' });
config({ path: '.env' });

const ACCENTS = ['green', 'blue', 'purple', 'orange', 'red', 'teal'];

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function fail(message) {
  console.error(`[provision] ${message}`);
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const code = String(args.code ?? '').trim().toUpperCase();
  const name = String(args.name ?? '').trim();
  const admin = String(args.admin ?? '').trim().toLowerCase();
  const accent = String(args.accent ?? 'green').trim().toLowerCase();
  const password = args.password || process.env.BRAND_ADMIN_PASSWORD;

  if (!code || !name || !admin) {
    fail('Missing required flags: --code, --name, --admin (see the header of this file)');
  }
  if (!/^[A-Z0-9_-]{2,50}$/.test(code)) {
    fail('--code must be 2-50 chars of A-Z, 0-9, _ or - (it is the stable tenant id)');
  }
  if (!password || String(password).length < 8) {
    fail('Admin password missing or shorter than 8 chars — pass --password or set BRAND_ADMIN_PASSWORD');
  }
  if (!ACCENTS.includes(accent)) {
    fail(`--accent must be one of: ${ACCENTS.join(', ')}`);
  }

  const connectionString =
    process.env.DATABASE_URL || process.env.POSTGRES_URL || null;
  if (!connectionString) {
    fail('DATABASE_URL is not set in this environment');
  }

  const pool = new Pool({
    connectionString,
    ssl:
      connectionString.includes('sslmode=require') ||
      connectionString.includes('neon.tech') ||
      connectionString.includes('supabase.co')
        ? { rejectUnauthorized: false }
        : undefined,
  });

  try {
    const existingBrand = await pool.query('SELECT id FROM brands WHERE code = $1', [code]);
    if (existingBrand.rows.length > 0) {
      fail(`Brand code "${code}" already exists (brand id ${existingBrand.rows[0].id})`);
    }

    const existingUser = await pool.query('SELECT id FROM users WHERE username = $1', [admin]);
    if (existingUser.rows.length > 0) {
      fail(`Username "${admin}" is already taken`);
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const email = args.email
      ? String(args.email).trim()
      : `${admin}@${code.toLowerCase()}.local`;
    const branchName = String(args.branch ?? `${name} Main`).trim();
    const branchLocation = String(args.location ?? 'Main').trim();

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const brand = await client.query(
        'INSERT INTO brands (code, name, accent) VALUES ($1, $2, $3) RETURNING id',
        [code, name, accent]
      );
      const brandId = brand.rows[0].id;

      // users.branch_id is NOT NULL, so every tenant starts with one branch.
      const branch = await client.query(
        'INSERT INTO branches (brand_id, name, location) VALUES ($1, $2, $3) RETURNING id',
        [brandId, branchName, branchLocation]
      );

      const user = await client.query(
        `INSERT INTO users (brand_id, username, password_hash, email, role, branch_id)
         VALUES ($1, $2, $3, $4, 'admin', $5) RETURNING id`,
        [brandId, admin, passwordHash, email, branch.rows[0].id]
      );

      await client.query('COMMIT');

      console.log('[provision] brand created');
      console.log(`  brand id : ${brandId}`);
      console.log(`  code     : ${code}`);
      console.log(`  name     : ${name}`);
      console.log(`  accent   : ${accent}`);
      console.log(`  branch   : ${branchName} (${branchLocation}) — id ${branch.rows[0].id}`);
      console.log(`  admin    : ${admin} — id ${user.rows[0].id}`);
      console.log(`  email    : ${email}`);
      console.log('');
      console.log('[provision] hand these to the client, then have them change the password.');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[provision] failed:', error.message);
  process.exit(1);
});
