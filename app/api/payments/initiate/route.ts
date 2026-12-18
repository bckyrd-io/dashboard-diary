import { NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import {
  generateChargeId,
  initiateMomoCharge,
  isMobileMoneyMethod,
  serverError,
} from '../../../../lib/paychangu';
import { db } from '../../../../drizzle/db';
import { itemsTable, usersTable } from '../../../../drizzle/db/schema';
import { getTenant, unauthorized } from '../../../../lib/tenant';

// Start a PayChangu Direct Charge for mobile money.
// Body: { amount, mobile, paymentMethod, items, description, userId, clientOpId }
export async function POST(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  try {
    const body = await req.json();
    const { amount, mobile, paymentMethod, items, description, userId, clientOpId } = body;

    if (!isMobileMoneyMethod(paymentMethod)) {
      return serverError('Only mobile money payments can be initiated online', 400);
    }
    if (!mobile || !String(mobile).trim()) {
      return serverError('A customer phone number is required', 400);
    }
    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return serverError('A valid amount is required', 400);
    }
    if (!Array.isArray(items) || items.length === 0) {
      return serverError('The cart is empty', 400);
    }

    // The cart and the attributed seller must belong to this brand, otherwise a
    // crafted request could charge stock (and record a sale) for another tenant.
    const requestedIds = [...new Set<number>(items.map((item: { itemId: unknown }) => Number(item.itemId)))];
    const owned = await db
      .select({ id: itemsTable.id })
      .from(itemsTable)
      .where(and(inArray(itemsTable.id, requestedIds), eq(itemsTable.brandId, tenant.brandId)));
    if (owned.length !== requestedIds.length) {
      return serverError('Item not found', 400);
    }

    if (userId) {
      const seller = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(and(eq(usersTable.id, Number(userId)), eq(usersTable.brandId, tenant.brandId)))
        .limit(1);
      if (seller.length === 0) {
        return serverError('User not found', 400);
      }
    }

    const chargeId = generateChargeId();
    const result = await initiateMomoCharge({
      chargeId,
      brandId: tenant.brandId,
      amount: numericAmount,
      mobile: String(mobile),
      paymentMethod,
      items,
      description,
      userId: userId ? Number(userId) : undefined,
      clientOpId: clientOpId ? String(clientOpId) : undefined,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Payment initiate error:', error);
    return serverError(error?.message || 'Could not start the payment', error?.status || 500);
  }
}
