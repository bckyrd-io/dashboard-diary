import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '../../../drizzle/db';
import { brandsTable } from '../../../drizzle/db/schema';
import { getTenant, unauthorized, forbidden, isBrandAdmin } from '../../../lib/tenant';
import { isBrandAccent, BRAND_ACCENTS } from '../../../lib/brandColors';

// Client logo as an image data URL, with a 512 KB decoded cap. The app
// downscales to 512px/JPEG before upload, so honest payloads are far smaller;
// this only stops a hostile oversized body.
const LOGO_DATA_URL = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const LOGO_MAX_DECODED_BYTES = 512 * 1024;

function isLogoDataUrl(value: string): boolean {
  const match = LOGO_DATA_URL.exec(value);
  if (!match) return false;
  const base64 = match[2];
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length * 3) / 4 - padding <= LOGO_MAX_DECODED_BYTES;
}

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
        logo: brand.logo,
        colors: BRAND_ACCENTS[brand.accent as keyof typeof BRAND_ACCENTS] ?? BRAND_ACCENTS.green,
      },
    });
  } catch (error) {
    console.error('Error fetching brand:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

// Rename the brand / switch its accent color / set the logo. Admin-only: it
// repaints the app for everyone in the tenant.
export async function PATCH(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();
  if (!isBrandAdmin(tenant)) return forbidden();

  try {
    const body = await req.json();
    const updates: Record<string, string | null> = {};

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
          { success: false, message: 'accent must be one of green, red, blue, khaki, slate, pink' },
          { status: 400 }
        );
      }
      updates.accent = body.accent;
    }

    if (body.logo !== undefined) {
      // null clears the logo; otherwise it must be an image data URL. The
      // mobile app downscales to 512px before upload, so the size cap only
      // stops a hostile oversized payload (512 KB decoded).
      if (body.logo === null) {
        updates.logo = null;
      } else if (typeof body.logo === 'string' && isLogoDataUrl(body.logo)) {
        updates.logo = body.logo;
      } else {
        return NextResponse.json(
          { success: false, message: 'logo must be a png/jpeg/webp data URL or null' },
          { status: 400 }
        );
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { success: false, message: 'Nothing to update — send name, accent and/or logo' },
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
        logo: updated.logo,
        colors: BRAND_ACCENTS[updated.accent as keyof typeof BRAND_ACCENTS] ?? BRAND_ACCENTS.green,
      },
    });
  } catch (error) {
    console.error('Error updating brand:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
