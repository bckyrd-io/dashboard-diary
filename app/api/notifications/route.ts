import { db } from '../../../drizzle/db';
import { notificationsTable, usersTable } from '../../../drizzle/db/schema';
import { NextResponse } from 'next/server';
import { eq, and, SQL } from 'drizzle-orm';
import { getSessionUserId } from '../../../lib/auth';

export async function GET(req: Request) {
  try {
    const userId = getSessionUserId(req);
    if (!userId) return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    const { searchParams } = new URL(req.url);
    const unreadOnly = searchParams.get('unread_only');

    const conditions: SQL[] = [eq(notificationsTable.userId, userId)];

    if (unreadOnly === 'true') {
      conditions.push(eq(notificationsTable.isRead, false));
    }

    const notifications = conditions.length > 0
      ? await db.select().from(notificationsTable).where(and(...conditions))
      : await db.select().from(notificationsTable);

    return NextResponse.json({ success: true, notifications });
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const requesterId = getSessionUserId(req);
    if (!requesterId) return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });
    const requester = await db.select({ role: usersTable.role }).from(usersTable).where(eq(usersTable.id, requesterId)).limit(1);
    if (!requester.length || requester[0].role.trim().toLowerCase() !== 'admin') {
      return NextResponse.json({ success: false, message: 'Admin access required' }, { status: 403 });
    }
    const body = await req.json();
    const { userId, type, title, body: notificationBody, relatedEventId, relatedItemId } = body;
    const newNotification = await db
      .insert(notificationsTable)
      .values({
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
