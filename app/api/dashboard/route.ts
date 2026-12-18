import { NextResponse } from 'next/server';
import { db } from '../../../drizzle/db';
import {
  eventsTable,
  eventItemsTable,
  itemsTable,
  branchesTable,
  performanceTable,
  schedulesTable,
  usersTable,
} from '../../../drizzle/db/schema';
import { sql, eq, and } from 'drizzle-orm';
import { getTenant, unauthorized, isBrandAdmin } from '../../../lib/tenant';

// Determines whether the requesting user may see ALL dashboard data.
// Admins see everything; staff/cashier users only see the activities they are
// assigned to (rows in the performance table linking that user to an event).
// Both the role and the user id come from the session token, so a client
// cannot spoof them with a query parameter.
export async function GET(req: Request) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  try {
    // Everything below is additionally constrained to the caller's brand.
    const brandCondition = eq(eventsTable.brandId, tenant.brandId);
    let eventsCondition = sql`TRUE`;
    const isAdmin = isBrandAdmin(tenant);

    if (!isAdmin) {
      // Only events that have an assignment performance row for this user
      // ("data about them") — check-in rows carry no event.
      eventsCondition = sql`${eventsTable.id} IN (
        SELECT ${performanceTable.activityId}
        FROM ${performanceTable}
        WHERE ${performanceTable.userId} = ${tenant.userId}
          AND ${performanceTable.type} = 'assignment'
          AND ${performanceTable.activityId} IS NOT NULL
      )`;
    }
    // Fetch aggregated activity data grouped by financial_type (Revenue/Expense/Neutral)
    const activitiesByType = await db
      .select({
        activityType: eventsTable.financialType,
        totalAmount: sql<number>`COALESCE(SUM(${eventsTable.amount})::int, 0)`,
        activities: sql<string>`COALESCE(STRING_AGG(${eventsTable.description}, ', '), '')`,
      })
      .from(eventsTable)
      .where(and(brandCondition, eventsCondition, sql`LOWER(${eventsTable.financialType}) != 'neutral'`))
      .groupBy(eventsTable.financialType);

    // Fetch detailed activity list
    const activitiesList = await db
      .select({
        activityId: eventsTable.id,
        activityType: eventsTable.financialType,
        description: eventsTable.description,
        amount: eventsTable.amount,
        createdAt: eventsTable.createdAt,
        resourcesUsed: sql<string>`COALESCE(STRING_AGG(DISTINCT 
            CASE WHEN ${itemsTable.name} IS NOT NULL 
                 THEN CONCAT(${itemsTable.name}, ' (', ${eventItemsTable.quantity}, ' ', COALESCE(${itemsTable.unit}, 'units'), ')') 
            END, 
            ', '), '')`,
        assignedStaff: sql<string>`COALESCE(STRING_AGG(DISTINCT
            CASE WHEN ${usersTable.username} IS NOT NULL 
                 THEN CONCAT(${usersTable.username}, ' [', ${performanceTable.status}, ']') 
            END, 
            ', '), '')`,
        upcomingDates: sql<string>`COALESCE(STRING_AGG(DISTINCT
            CASE WHEN ${schedulesTable.scheduledDate} IS NOT NULL 
                 THEN TO_CHAR(${schedulesTable.scheduledDate}, 'YYYY-MM-DD') 
            END, 
            ', '), '')`,
        involvedBranches: sql<string>`COALESCE(STRING_AGG(DISTINCT 
            CASE WHEN ${branchesTable.location} IS NOT NULL 
                 THEN ${branchesTable.location} 
            END, 
            ', '), '')`,
      })
      .from(eventsTable)
      .leftJoin(eventItemsTable, sql`${eventItemsTable.eventId} = ${eventsTable.id}`)
      .leftJoin(itemsTable, sql`${itemsTable.id} = ${eventItemsTable.itemId}`)
      .leftJoin(performanceTable, sql`${performanceTable.activityId} = ${eventsTable.id} AND ${performanceTable.type} = 'assignment'`)
      .leftJoin(usersTable, sql`${usersTable.id} = ${performanceTable.userId}`)
      .leftJoin(branchesTable, sql`${branchesTable.id} = ${usersTable.branchId}`)
      .leftJoin(schedulesTable, sql`${schedulesTable.activityId} = ${eventsTable.id}`)
      .where(and(brandCondition, eventsCondition))
      .groupBy(
        eventsTable.id,
        eventsTable.financialType,
        eventsTable.description,
        eventsTable.amount,
        eventsTable.createdAt
      );

    // Fetch notifications from the schedules table
    const notifications = await db
      .select({
        notificationMessage: schedulesTable.notificationMessage,
      })
      .from(schedulesTable)
      .innerJoin(eventsTable, eq(eventsTable.id, schedulesTable.activityId))
      .where(eq(eventsTable.brandId, tenant.brandId));

    return NextResponse.json({
      activitiesByType,
      activitiesList,
      notifications,
    });
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
