// Tenant (brand) resolution for API routes.
//
// Every data route derives the brand from the caller's session token — never
// from a query param or body field — so one client's data can never be read or
// written by another client's session.
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '../drizzle/db';
import { usersTable } from '../drizzle/db/schema';
import { getSessionUserId } from './auth';

export type Tenant = {
  userId: number;
  brandId: number;
  role: string;
};

/** Resolves the authenticated caller's brand, or null when the session is missing/invalid. */
export async function getTenant(req: Request): Promise<Tenant | null> {
  const userId = getSessionUserId(req);
  if (!userId) return null;

  const user = await db.query.usersTable.findFirst({
    where: eq(usersTable.id, userId),
    columns: { id: true, brandId: true, role: true },
  });
  if (!user) return null;

  return { userId: user.id, brandId: user.brandId, role: user.role };
}

export function unauthorized() {
  return NextResponse.json(
    { success: false, message: 'Authentication required' },
    { status: 401 }
  );
}

export function forbidden(message = 'Admin access required') {
  return NextResponse.json({ success: false, message }, { status: 403 });
}

/** True when the session holder is a brand admin. */
export function isBrandAdmin(tenant: Tenant): boolean {
  return tenant.role.trim().toLowerCase() === 'admin';
}
