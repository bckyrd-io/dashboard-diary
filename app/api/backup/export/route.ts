import { NextResponse } from 'next/server';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../../../../drizzle/db';
import {
  branchesTable,
  categoriesTable,
  eventItemsTable,
  eventsTable,
  itemsTable,
  notificationsTable,
  paymentsTable,
  performanceTable,
  schedulesTable,
  usersTable,
} from '../../../../drizzle/db/schema';
import { getTenant, unauthorized, forbidden, isBrandAdmin } from '../../../../lib/tenant';

// Full JSON backup of ONE brand's data. Admin-only: the payload contains
// password hashes so the restore can recreate working logins for that brand.
export async function GET(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();
  if (!isBrandAdmin(tenant)) return forbidden();

  try {
    const brandId = tenant.brandId;

    const [branches, users, categories, items, events, performance, notifications, payments] =
      await Promise.all([
        db.select().from(branchesTable).where(eq(branchesTable.brandId, brandId)),
        db.select().from(usersTable).where(eq(usersTable.brandId, brandId)),
        db.select().from(categoriesTable).where(eq(categoriesTable.brandId, brandId)),
        db.select().from(itemsTable).where(eq(itemsTable.brandId, brandId)),
        db.select().from(eventsTable).where(eq(eventsTable.brandId, brandId)),
        db.select().from(performanceTable).where(eq(performanceTable.brandId, brandId)),
        db.select().from(notificationsTable).where(eq(notificationsTable.brandId, brandId)),
        db.select().from(paymentsTable).where(eq(paymentsTable.brandId, brandId)),
      ]);

    // Children have no brand column of their own — they follow their event.
    const eventIds = events.map((event) => event.id);
    const eventItems = eventIds.length
      ? await db.select().from(eventItemsTable).where(inArray(eventItemsTable.eventId, eventIds))
      : [];
    const schedules = eventIds.length
      ? await db.select().from(schedulesTable).where(inArray(schedulesTable.activityId, eventIds))
      : [];

    return NextResponse.json({
      success: true,
      version: 1,
      scope: 'server',
      exportedAt: new Date().toISOString(),
      tables: {
        branches,
        users,
        categories,
        items,
        events,
        event_items: eventItems,
        schedules,
        performance,
        notifications,
        payments,
      },
    });
  } catch (error) {
    console.error('Error exporting backup:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
