import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '../../../drizzle/db';
import { brandsTable } from '../../../drizzle/db/schema';
import { getTenant, unauthorized, forbidden, isBrandAdmin } from '../../../lib/tenant';
import { isBrandAccent, BRAND_ACCENTS } from '../../../lib/brandColors';

// Brand identity for the caller's tenant: the display name and the accent
// color the whole app is painted with. Read by the mobile app on login and
// whenever Settings saves a change.
export async function GET(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  try {
    const brand = await db.query.brandsTable.findFirst({
      where: eq(brandsTable.id, tenant.brandId),
    });
    if (!brand) {
      return NextResponse.json({ success: false, message: 'Brand not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      brand: {
        id: brand.id,
        code: brand.code,
        name: brand.name,
        accent: brand.accent,
        colors: BRAND_ACCENTS[brand.accent as keyof typeof BRAND_ACCENTS] ?? BRAND_ACCENTS.green,
      },
    });
  } catch (error) {
    console.error('Error fetching brand:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

// Rename the brand / switch its accent color. Admin-only: it repaints the app
// for everyone in the tenant.
export async function PATCH(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();
  if (!isBrandAdmin(tenant)) return forbidden();

  try {
    const body = await req.json();
    const updates: Record<string, string> = {};

    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (name.length < 2 || name.length > 255) {
        return NextResponse.json(
          { success: false, message: 'Brand name must be 2-255 characters' },
          { status: 400 }
        );
      }
      updates.name = name;
    }

    if (body.accent !== undefined) {
      if (!isBrandAccent(body.accent)) {
        return NextResponse.json(
          { success: false, message: 'accent must be one of green, blue, purple, orange, red, teal' },
          { status: 400 }
        );
      }
      updates.accent = body.accent;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { success: false, message: 'Nothing to update — send name and/or accent' },
        { status: 400 }
      );
    }

    const [updated] = await db
      .update(brandsTable)
      .set(updates)
      .where(eq(brandsTable.id, tenant.brandId))
      .returning();

    return NextResponse.json({
      success: true,
      brand: {
        id: updated.id,
        code: updated.code,
        name: updated.name,
        accent: updated.accent,
        colors: BRAND_ACCENTS[updated.accent as keyof typeof BRAND_ACCENTS] ?? BRAND_ACCENTS.green,
      },
    });
  } catch (error) {
    console.error('Error updating brand:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
