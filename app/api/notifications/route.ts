import { db } from '../../../drizzle/db';
import { notificationsTable, usersTable, eventsTable, itemsTable } from '../../../drizzle/db/schema';
import { NextResponse } from 'next/server';
import { eq, and, SQL } from 'drizzle-orm';
import { getTenant, unauthorized, forbidden, isBrandAdmin } from '../../../lib/tenant';

export async function GET(req: Request) {
  try {
    const tenant = await getTenant(req);
    if (!tenant) return unauthorized();
    const { searchParams } = new URL(req.url);
    const unreadOnly = searchParams.get('unread_only');

    const conditions: SQL[] = [
      eq(notificationsTable.userId, tenant.userId),
      eq(notificationsTable.brandId, tenant.brandId),
    ];

    if (unreadOnly === 'true') {
      conditions.push(eq(notificationsTable.isRead, false));
    }

    const notifications = await db
      .select()
      .from(notificationsTable)
      .where(and(...conditions));

    return NextResponse.json({ success: true, notifications });
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const tenant = await getTenant(req);
    if (!tenant) return unauthorized();
    if (!isBrandAdmin(tenant)) return forbidden();

    const body = await req.json();
    const { userId, type, title, body: notificationBody, relatedEventId, relatedItemId } = body;

    // The recipient and any related rows must live in this brand.
    const recipient = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(eq(usersTable.id, Number(userId)), eq(usersTable.brandId, tenant.brandId)))
      .limit(1);
    if (!recipient.length) {
      return NextResponse.json({ success: false, message: 'User not found' }, { status: 400 });
    }
    if (relatedEventId) {
      const event = await db
        .select({ id: eventsTable.id })
        .from(eventsTable)
        .where(and(eq(eventsTable.id, Number(relatedEventId)), eq(eventsTable.brandId, tenant.brandId)))
        .limit(1);
      if (!event.length) {
        return NextResponse.json({ success: false, message: 'Event not found' }, { status: 400 });
      }
    }
    if (relatedItemId) {
      const item = await db
        .select({ id: itemsTable.id })
        .from(itemsTable)
        .where(and(eq(itemsTable.id, Number(relatedItemId)), eq(itemsTable.brandId, tenant.brandId)))
        .limit(1);
      if (!item.length) {
        return NextResponse.json({ success: false, message: 'Item not found' }, { status: 400 });
      }
    }

    const newNotification = await db
      .insert(notificationsTable)
      .values({
        brandId: tenant.brandId,
        userId: Number(userId),
        type,
        title,
        body: notificationBody,
        relatedEventId: relatedEventId ? Number(relatedEventId) : undefined,
        relatedItemId: relatedItemId ? Number(relatedItemId) : undefined,
      })
      .returning();

    return NextResponse.json({ success: true, notification: newNotification[0] });
  } catch (error) {
    console.error('Error creating notification:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
