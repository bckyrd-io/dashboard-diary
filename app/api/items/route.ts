import { db } from '../../../drizzle/db';
import { itemsTable, branchesTable } from '../../../drizzle/db/schema';
import { NextResponse } from 'next/server';
import { eq, and, SQL, sql } from 'drizzle-orm';
import { getTenant, unauthorized } from '../../../lib/tenant';

// Stock is never negative — reject bad quantities before they reach the DB.
function validQuantity(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0;
}

// Items created without an explicit branch (mobile Add Item, offline replays)
// belong to the brand's default branch — its earliest registered branch.
async function defaultBranchId(brandId: number): Promise<number | null> {
  const rows = await db
    .select({ id: sql<number>`coalesce(min(${branchesTable.id}), 0)` })
    .from(branchesTable)
    .where(eq(branchesTable.brandId, brandId));
  const id = Number(rows[0]?.id ?? 0);
  return id > 0 ? id : null;
}

export async function GET(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const subCategory = searchParams.get('sub_category');
    const branchId = searchParams.get('branch_id');
    const search = searchParams.get('search');

    const conditions: SQL[] = [eq(itemsTable.brandId, tenant.brandId)];

    if (category) {
      conditions.push(eq(itemsTable.category, category));
    }
    if (subCategory) {
      conditions.push(eq(itemsTable.subCategory, subCategory));
    }
    if (branchId) {
      conditions.push(eq(itemsTable.branchId, Number(branchId)));
    }

    // A product lives on one row per branch (transfers clone the row), so the
    // listing groups them back into ONE card: stock summed across branches,
    // representative id/image/price from the group. Product key = normalized
    // name + category + subCategory — the fields every clone copies.
    const productKey = sql`lower(btrim(${itemsTable.name})), ${itemsTable.category}, ${itemsTable.subCategory}`;

    const query = db
      .select({
        id: sql<number>`min(${itemsTable.id})`,
        name: sql<string>`min(${itemsTable.name})`,
        category: sql<string>`min(${itemsTable.category})`,
        subCategory: sql<string | null>`min(${itemsTable.subCategory})`,
        barcode: sql<string | null>`min(${itemsTable.barcode})`,
        sku: sql<string | null>`min(${itemsTable.sku})`,
        price: sql<number>`min(${itemsTable.price})`,
        costPrice: sql<number | null>`min(${itemsTable.costPrice})`,
        quantity: sql<number>`coalesce(sum(${itemsTable.quantity}), 0)::int`,
        unit: sql<string | null>`min(${itemsTable.unit})`,
        reorderThreshold: sql<number | null>`min(${itemsTable.reorderThreshold})`,
        imageUrl: sql<string | null>`min(${itemsTable.imageUrl})`,
        branchId: sql<number | null>`min(${itemsTable.branchId})`,
        clientOpId: sql<string | null>`min(${itemsTable.clientOpId})`,
        branchCount: sql<number>`count(*)::int`,
        branchIds: sql<number[]>`array_agg(distinct coalesce(${itemsTable.branchId}, 0))`,
        createdAt: sql<string>`min(${itemsTable.createdAt})`,
        updatedAt: sql<string>`max(${itemsTable.updatedAt})`,
      })
      .from(itemsTable)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(productKey)
      .having(
        search
          ? sql`bool_or(
              ${itemsTable.name} ilike ${'%' + search + '%'} OR
              ${itemsTable.barcode} ilike ${'%' + search + '%'} OR
              ${itemsTable.sku} ilike ${'%' + search + '%'}
            )`
          : sql`true`
      )
      .orderBy(sql`lower(btrim(${itemsTable.name}))`);

    const items = await query;

    return NextResponse.json({ success: true, items });
  } catch (error) {
    console.error('Error fetching items:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  const body = await req.json();
  const { name, category, subCategory, barcode, sku, price, costPrice, quantity, unit, reorderThreshold, imageUrl, branchId, clientOpId } = body;

  try {
    if (!validQuantity(quantity) || !validQuantity(reorderThreshold)) {
      return NextResponse.json(
        { success: false, message: 'Quantity and reorder threshold must be whole numbers of 0 or more' },
        { status: 400 }
      );
    }

    // Offline replay idempotency: return the previously created row instead of
    // creating a duplicate when the same client operation is retried.
    if (clientOpId) {
      const existing = await db
        .select()
        .from(itemsTable)
        .where(and(eq(itemsTable.clientOpId, String(clientOpId)), eq(itemsTable.brandId, tenant.brandId)))
        .limit(1);

      if (existing.length > 0) {
        return NextResponse.json({ success: true, item: existing[0], duplicate: true });
      }
    }

    // A client-supplied branch must belong to this brand.
    let resolvedBranchId: number | null = null;
    if (branchId) {
      const branch = await db
        .select({ id: branchesTable.id })
        .from(branchesTable)
        .where(and(eq(branchesTable.id, Number(branchId)), eq(branchesTable.brandId, tenant.brandId)))
        .limit(1);
      if (!branch.length) {
        return NextResponse.json({ success: false, message: 'Branch not found' }, { status: 400 });
      }
      resolvedBranchId = branch[0].id;
    } else {
      resolvedBranchId = await defaultBranchId(tenant.brandId);
    }

    const newItem = await db
      .insert(itemsTable)
      .values({
        brandId: tenant.brandId,
        name,
        category: category || 'physical-product',
        subCategory,
        barcode,
        sku,
        price: Number(price),
        costPrice: costPrice ? Number(costPrice) : undefined,
        quantity: quantity ? Number(quantity) : 0,
        unit,
        reorderThreshold: reorderThreshold ? Number(reorderThreshold) : undefined,
        imageUrl,
        branchId: resolvedBranchId,
        clientOpId: clientOpId ? String(clientOpId) : undefined,
      })
      .returning();

    return NextResponse.json({ success: true, item: newItem[0] });
  } catch (error) {
    console.error('Error creating item:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  const body = await req.json();
  const { id, name, category, subCategory, barcode, sku, price, costPrice, quantity, unit, reorderThreshold, imageUrl, branchId } = body;

  try {
    if (!validQuantity(quantity) || !validQuantity(reorderThreshold)) {
      return NextResponse.json(
        { success: false, message: 'Quantity and reorder threshold must be whole numbers of 0 or more' },
        { status: 400 }
      );
    }

    // A client-supplied branch must belong to this brand.
    if (branchId) {
      const branch = await db
        .select({ id: branchesTable.id })
        .from(branchesTable)
        .where(and(eq(branchesTable.id, Number(branchId)), eq(branchesTable.brandId, tenant.brandId)))
        .limit(1);
      if (!branch.length) {
        return NextResponse.json({ success: false, message: 'Branch not found' }, { status: 400 });
      }
    }

    const updatedItem = await db
      .update(itemsTable)
      .set({
        name,
        category,
        subCategory,
        barcode,
        sku,
        price: Number(price),
        costPrice: costPrice ? Number(costPrice) : undefined,
        quantity: quantity !== undefined ? Number(quantity) : undefined,
        unit,
        reorderThreshold: reorderThreshold ? Number(reorderThreshold) : undefined,
        imageUrl,
        branchId: branchId ? Number(branchId) : undefined,
      })
      .where(and(eq(itemsTable.id, Number(id)), eq(itemsTable.brandId, tenant.brandId)))
      .returning();

    if (!updatedItem || updatedItem.length === 0) {
      return NextResponse.json({ success: false, message: 'Item not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, item: updatedItem[0] });
  } catch (error) {
    console.error('Error updating item:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  const { id } = await req.json();

  try {
    const deletedCount = await db
      .delete(itemsTable)
      .where(and(eq(itemsTable.id, Number(id)), eq(itemsTable.brandId, tenant.brandId)))
      .returning();

    if (!deletedCount || deletedCount.length === 0) {
      return NextResponse.json({ success: false, message: 'Item not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Item deleted' });
  } catch (error) {
    console.error('Error deleting item:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
