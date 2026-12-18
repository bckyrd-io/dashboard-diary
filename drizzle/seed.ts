// pg is loaded at runtime by the seed script.
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { config } from 'dotenv';
import bcrypt from 'bcryptjs';
import * as schema from './db/schema';

// Load environment variables
config({ path: '.env.development.local' });
config({ path: '.env.local' });
config({ path: '.env' });

const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  'postgresql://postgres:postgres@localhost:5432/dashboard_diary';

// ---------------------------------------------------------------------------
// White-label demo data.
//
// Every row is scoped to one brand so the multi-tenant model is visible from
// the very first seed. Real client brands are created by
// scripts/provision-brand.js — this seed only builds the local demo tenant.
// ---------------------------------------------------------------------------
const DEMO_BRAND = {
  code: 'DEFAULT',
  name: 'Demo Store',
};

async function seed() {
  console.log('🌱 Connecting to PostgreSQL database...');
  const pool = new Pool({
    connectionString,
    ssl:
      connectionString.includes('sslmode=require') ||
      connectionString.includes('neon.tech') ||
      connectionString.includes('supabase.co')
        ? { rejectUnauthorized: false }
        : undefined,
  });

  const db = drizzle(pool, { schema });

  console.log('🧹 Cleaning existing data...');
  // Truncate tables in cascade order
  await pool.query(`
    TRUNCATE 
      notifications,
      payments,
      schedules,
      performance,
      event_items,
      events,
      items,
      users,
      branches,
      categories,
      brands
    RESTART IDENTITY CASCADE
  `);

  // 1. Brand (tenant) — everything else hangs off this row.
  console.log('🏷️  Creating demo brand...');
  const brandResult = await pool.query(
    'INSERT INTO brands (code, name, accent) VALUES ($1, $2, $3) RETURNING id',
    [DEMO_BRAND.code, DEMO_BRAND.name, 'green']
  );
  const brandId = brandResult.rows[0].id as number;

  // 2. Branches (scoped to the brand)
  console.log('🏢 Creating branches...');
  await pool.query(
    `INSERT INTO branches (name, location, brand_id) VALUES
      ('Main Warehouse', 'Central district', $1),
      ('Downtown Shop', 'City center', $1)`,
    [brandId]
  );

  // 3. Users (scoped to the brand)
  console.log('👤 Creating users...');
  const demoPasswordHash = await bcrypt.hash('admin123', 10);
  // admin is the brand owner login for the demo tenant (see scripts/provision-brand.js
  // for how real client brands are created).
  await pool.query(
    `INSERT INTO users (username, password_hash, email, role, branch_id, brand_id) VALUES
      ('admin', $2, 'admin@demo.local', 'admin', 1, $1),
      ('tim', $2, 'tim@demo.local', 'Cashier', 1, $1),
      ('max', $2, 'max@demo.local', 'cashier', 2, $1)`,
    [brandId, demoPasswordHash]
  );

  // 4. Categories (scoped to the brand, generic retail)
  console.log('📂 Creating categories...');
  await pool.query(
    `INSERT INTO categories (name, brand_id) VALUES
      ('General', $1),
      ('Food & Beverage', $1),
      ('Hardware', $1),
      ('Electronics', $1),
      ('Apparel', $1),
      ('Farm Supplies', $1)`,
    [brandId]
  );

  // 5. Products/Items (scoped to the brand + branch)
  console.log('📦 Creating products...');
  const categoryRows = await pool.query('SELECT id, name FROM categories WHERE brand_id = $1', [
    brandId,
  ]);
  const categoryId = (name: string) =>
    categoryRows.rows.find((row) => row.name === name)?.id as number;

  const products = [
    { name: 'Rice 5kg', category: 'Food & Beverage', price: 12000, quantity: 120, unit: 'bag' },
    { name: 'Cooking Oil 1L', category: 'Food & Beverage', price: 3500, quantity: 80, unit: 'bottle' },
    { name: 'Roofing Nails 1kg', category: 'Hardware', price: 2500, quantity: 60, unit: 'packet' },
    { name: 'USB-C Cable 1m', category: 'Electronics', price: 4500, quantity: 45, unit: 'piece' },
    { name: 'Cotton T-Shirt', category: 'Apparel', price: 7000, quantity: 50, unit: 'piece' },
    { name: 'Maize Seed 2kg', category: 'Farm Supplies', price: 9500, quantity: 35, unit: 'packet' },
  ];

  for (const [index, product] of products.entries()) {
    const sku = `SKU-${String(index + 1).padStart(3, '0')}`;
    await pool.query(
      `INSERT INTO items (name, category, sub_category, barcode, sku, price, cost_price, quantity, unit, reorder_threshold, brand_id, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        product.name,
        product.category,
        'Standard',
        `${sku}-BC`,
        sku,
        product.price,
        Math.round(product.price * 0.7),
        product.quantity,
        product.unit,
        10,
        brandId,
        1,
      ]
    );
  }

  console.log('✅ Seed completed!');
  console.log(`🏷️  Brand: ${DEMO_BRAND.name} (${DEMO_BRAND.code}) — id ${brandId}`);
  console.log('👤 Logins: admin / admin123 (brand owner), tim (Cashier), max (Cashier)');
  console.log(`📦 ${products.length} products across 6 categories`);
  console.log('🏢 2 branches: Main Warehouse, Downtown Shop');
  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
