import { db } from '../../../drizzle/db';
import { schedulesTable, eventsTable } from '../../../drizzle/db/schema';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getTenant, unauthorized } from '../../../lib/tenant';

export async function GET(req: Request) {
    const tenant = await getTenant(req);
    if (!tenant) return unauthorized();

    try {
        const { searchParams } = new URL(req.url);
        const raw = searchParams.get('raw') === 'true';

        if (raw) {
            // Raw rows for the mobile offline mirror/backup. Schedules have no
            // brand column of their own — they are scoped through their event.
            const joined = await db
                .select({ schedule: schedulesTable })
                .from(schedulesTable)
                .innerJoin(eventsTable, eq(eventsTable.id, schedulesTable.activityId))
                .where(eq(eventsTable.brandId, tenant.brandId));
            return NextResponse.json({ success: true, schedules: joined.map((row) => row.schedule) });
        }

        const schedules = await db
            .select({
                scheduleId: schedulesTable.id,
                scheduledDate: schedulesTable.scheduledDate,
                activityDescription: eventsTable.description,
            })
            .from(schedulesTable)
            .innerJoin(eventsTable, eq(eventsTable.id, schedulesTable.activityId))
            .where(eq(eventsTable.brandId, tenant.brandId));

        const events = schedules.map((schedule) => ({
            id: schedule.scheduleId?.toString() ?? '',
            title: schedule.activityDescription ?? 'Untitled Activity',
            start: schedule.scheduledDate ? new Date(schedule.scheduledDate).toISOString() : '',
        }));

        return NextResponse.json({ 
            success: true, 
            events,
            total: events.length 
        });
    } catch (error) {
        console.error('Error fetching schedules:', error);
        
        return NextResponse.json(
            { 
                success: false, 
                message: error instanceof Error ? error.message : 'Unknown server error',
                events: [] 
            },
            { status: 500 }
        );
    }
}
