import { db } from '../../../drizzle/db';
import { categoriesTable } from '../../../drizzle/db/schema';
import { NextResponse } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { getTenant, unauthorized } from '../../../lib/tenant';

export async function GET(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  try {
    const categories = await db
      .select()
      .from(categoriesTable)
      .where(eq(categoriesTable.brandId, tenant.brandId))
      .orderBy(asc(categoriesTable.name));

    return NextResponse.json({ success: true, categories });
  } catch (error) {
    console.error('Error fetching categories:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  let trimmed = '';
  try {
    const { name } = await req.json();

    trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) {
      return NextResponse.json({ success: false, message: 'Category name is required' }, { status: 400 });
    }

    // Idempotent: return the existing row when this brand already has the name
    // (the unique index is per-brand — another tenant may share it).
    const existing = await db
      .select()
      .from(categoriesTable)
      .where(and(eq(categoriesTable.name, trimmed), eq(categoriesTable.brandId, tenant.brandId)));

    if (existing.length > 0) {
      return NextResponse.json({ success: true, category: existing[0] });
    }

    const inserted = await db
      .insert(categoriesTable)
      .values({ name: trimmed, brandId: tenant.brandId })
      .returning();

    return NextResponse.json({ success: true, category: inserted[0] });
  } catch (error) {
    // Unique-per-brand race: a concurrent request created the same name between
    // our check and the insert — hand back that row instead of an error.
    const message = error instanceof Error ? error.message : '';
    if (trimmed && /unique|duplicate/i.test(message)) {
      const raced = await db
        .select()
        .from(categoriesTable)
        .where(and(eq(categoriesTable.name, trimmed), eq(categoriesTable.brandId, tenant.brandId)));
      if (raced.length > 0) {
        return NextResponse.json({ success: true, category: raced[0] });
      }
      return NextResponse.json({ success: false, message: 'Category already exists' }, { status: 409 });
    }
    console.error('Error creating category:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
