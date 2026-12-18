import { db } from '../../../drizzle/db';
import { eventsTable, eventItemsTable, itemsTable, notificationsTable, performanceTable, usersTable } from '../../../drizzle/db/schema';
import { NextResponse } from 'next/server';
import { eq, and, inArray } from 'drizzle-orm';
import { assertStockAvailable, deductStock, StockError } from '../../../lib/stock';
import { getTenant, unauthorized } from '../../../lib/tenant';

export async function POST(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  const body = await req.json();
  const { items, paymentMethod, description, paymentReference, userId, clientOpId } = body;

  try {
    // Offline replay idempotency: a crash after the sale was written but before
    // the device removed it from its outbox must not deduct stock twice.
    if (clientOpId) {
      const existingEvent = await db
        .select()
        .from(eventsTable)
        .where(and(eq(eventsTable.clientOpId, String(clientOpId)), eq(eventsTable.brandId, tenant.brandId)))
        .limit(1);

      if (existingEvent.length > 0) {
        return NextResponse.json({
          success: true,
          event: existingEvent[0],
          duplicate: true,
          message: 'Checkout already processed',
        });
      }
    }

    // Every line item must belong to this brand — otherwise a crafted cart
    // could sell (and deduct) another tenant's stock.
    const requestedIds = [...new Set<number>((items ?? []).map((item: { itemId: unknown }) => Number(item.itemId)))];
    if (requestedIds.length > 0) {
      const owned = await db
        .select({ id: itemsTable.id })
        .from(itemsTable)
        .where(and(inArray(itemsTable.id, requestedIds), eq(itemsTable.brandId, tenant.brandId)));
      if (owned.length !== requestedIds.length) {
        return NextResponse.json({ success: false, message: 'Item not found' }, { status: 400 });
      }
    }

    // Calculate total amount
    let totalAmount = 0;
    for (const item of items) {
      totalAmount += Number(item.quantity) * Number(item.unitPriceAtSale);
    }

    const newEvent = await db.transaction(async (tx) => {
      // Reject the whole sale before writing anything if stock can't cover it.
      await assertStockAvailable(items, {}, tx);

      // Create the sale event
      const inserted = await tx
        .insert(eventsTable)
        .values({
          brandId: tenant.brandId,
          eventType: 'sale',
          financialType: 'Revenue',
          description: description || `Sale - ${items.length} item(s)`,
          amount: totalAmount,
          date: new Date().toISOString().split('T')[0],
          paymentMethod,
          paymentReference: paymentReference || null,
          paymentStatus: 'success',
          clientOpId: clientOpId ? String(clientOpId) : undefined,
        })
        .returning();

      // Attribute the sale to the logged-in user so it shows up in their
      // scoped dashboard ("data generated about them" for staff users).
      if (userId) {
        const sellingUser = await tx
          .select({ id: usersTable.id })
          .from(usersTable)
          .where(and(eq(usersTable.id, Number(userId)), eq(usersTable.brandId, tenant.brandId)))
          .limit(1);

        if (sellingUser.length > 0) {
          await tx.insert(performanceTable).values({
            brandId: tenant.brandId,
            userId: sellingUser[0].id,
            activityId: inserted[0].id,
            status: 'Completed',
          });
        }
      }

      // Create event items and deduct stock (guarded: never goes negative)
      for (const item of items) {
        await tx.insert(eventItemsTable).values({
          eventId: inserted[0].id,
          itemId: Number(item.itemId),
          quantity: Number(item.quantity),
          unitPriceAtSale: Number(item.unitPriceAtSale),
        });

        await deductStock(tx, Number(item.itemId), Number(item.quantity));
      }

      // Preserve the existing admin-facing database alert behavior.
      for (const item of items) {
        const itemData = await tx
          .select()
          .from(itemsTable)
          .where(and(eq(itemsTable.id, Number(item.itemId)), eq(itemsTable.brandId, tenant.brandId)))
          .limit(1);
        if (itemData[0] && itemData[0].reorderThreshold && itemData[0].quantity <= itemData[0].reorderThreshold) {
          const admins = await tx
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(and(eq(usersTable.role, 'admin'), eq(usersTable.brandId, tenant.brandId)));
          for (const admin of admins) {
            await tx.insert(notificationsTable).values({
              brandId: tenant.brandId,
              userId: admin.id,
              type: 'low_stock',
              title: 'Low Stock Alert',
              body: `${itemData[0].name} is running low (${itemData[0].quantity} remaining)`,
              relatedItemId: Number(item.itemId),
            });
          }
        }
      }

      return inserted[0];
    });

    return NextResponse.json({
      success: true,
      event: newEvent,
      message: 'Payment processed successfully',
    });
  } catch (error) {
    if (error instanceof StockError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    }
    console.error('Checkout error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to process checkout' },
      { status: 500 }
    );
  }
}
