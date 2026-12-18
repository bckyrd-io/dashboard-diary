# Mobile Retail System

A white-label retail operations platform built with **Next.js** (API), **PostgreSQL** + **Drizzle ORM**, and an **Expo / React Native** mobile app (`dashboard-mobile/`). It covers sales, stock control, multi-branch transfers, scheduling, staff accountability (NFC check-ins), reporting, and offline-first POS use.

Each purchasing client is a **brand** (tenant): it gets its own admin login, its own staff accounts, and its own data. Clients set their display name, accent color (green, red, blue, khaki, slate, pink) and an optional logo in Settings, and the whole app repaints with them — including the signed-out landing, login and config screens.

---

## Project Overview

- **API:** Next.js App Router routes under `app/api/**`, every data route authenticated by an HMAC session token and scoped to the caller's brand.
- **Mobile:** Expo + React Native with an offline SQLite mirror and queued write-back.
- **Database:** PostgreSQL via Drizzle ORM (`drizzle/db/schema.ts`).
- **Package manager:** pnpm (`packageManager: pnpm@11.25.0`).

---

## Features

- **Dashboard & reporting**: revenue/expense analytics, search-reactive reports, PDF export.
- **Point of sale**: barcode scanning, cart checkout, payment integration, sale attribution.
- **Inventory**: items with categories, SKUs, barcodes, images, per-branch stock, low-stock notifications.
- **Multi-branch transfers**: move stock between branches with a full audit trail.
- **Scheduling & reminders**: activity calendar plus push notifications.
- **Staff accountability**: NFC tag check-ins and per-employee activity timelines.
- **Offline sync**: SQLite mirror, queued mutations with idempotent replay, sync status controls.
- **White-label multi-tenancy**: brand-scoped data everywhere, client-settable brand name and accent color.

---

## Getting Started

### Prerequisites

- **Node.js** 24.x
- **pnpm**
- **PostgreSQL** (local or hosted: Supabase/Neon)

### 1. Configure environment variables

Create `.env` or `.env.local` in the repository root:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/dashboard_diary"
AUTH_SECRET="change-me-to-a-long-random-string"
```

*(`AUTH_SECRET` signs login sessions; it falls back to `JWT_SECRET`, then `DATABASE_URL`.)*

### 2. Install dependencies

```bash
pnpm install
```

### 3. Apply schema additions

```bash
node scripts/sync-prod-schema.js
```

Runs idempotent, additive DDL against `DATABASE_URL` (including the `brands` table, `brand_id` columns, and the default-tenant backfill). It also runs automatically during the production build.

### 4. Seed sample data

```bash
pnpm db:seed
```

Wipes and recreates the demo tenant: one brand, two branches, three accounts, six generic-retail products.

### 5. Run

```bash
pnpm dev
```

The API is available at [http://localhost:3000](http://localhost:3000).

---

## Default Seeded Credentials

| Role | Username | Password | Brand |
| :--- | :--- | :--- | :--- |
| **Admin** (brand owner) | `admin` | `admin123` | Demo Store |
| **Cashier** | `tim` | `admin123` | Demo Store |
| **Cashier** | `max` | `admin123` | Demo Store |

---

## Provisioning a new client brand

New tenants are created by the vendor on the server (there is no public signup):

```bash
BRAND_ADMIN_PASSWORD='<strong password>' node scripts/provision-brand.js \
  --code ACME --name "Acme Retail" --admin admin001 --accent blue
```

This creates the brand, its first branch, and the brand's admin login in one transaction. The client's staff are then added from the app (Users screen) and land in that brand only.

---

## Database Helper Scripts

- `node scripts/sync-prod-schema.js` - Apply idempotent, additive schema DDL (needs `DATABASE_URL`).
- `pnpm db:seed` - Wipe and reseed the demo tenant.
- `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:studio` - drizzle-kit tooling (needs `drizzle.config.ts`).

---

## Directory Structure

```text
/
├── app/api/              # Next.js API routes (auth, brand, items, checkout, backup, …)
├── drizzle/
│   ├── db/
│   │   ├── index.ts      # PostgreSQL pool & Drizzle instance
│   │   └── schema.ts     # Schema definitions & relations (brands + tenant tables)
│   └── seed.ts           # Demo tenant seed
├── lib/                  # Session auth, tenant resolution, brand color presets
├── scripts/              # Production schema sync, brand provisioning
└── dashboard-mobile/     # Expo + React Native app
```

---

## License

This project is licensed under the MIT License.
