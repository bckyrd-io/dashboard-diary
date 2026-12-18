import { db } from '../../../../drizzle/db';
import { usersTable, performanceTable } from '../../../../drizzle/db/schema';
import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { getTenant, unauthorized } from '../../../../lib/tenant';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const tenant = await getTenant(req);
  if (!tenant) return unauthorized();

  try {
    const { id } = await params;
    const rows = await db
      .select()
      .from(usersTable)
      .where(and(eq(usersTable.id, Number(id)), eq(usersTable.brandId, tenant.brandId)))
      .limit(1);
    if (rows.length === 0) {
      return NextResponse.json({ success: false, message: 'Staff not found' }, { status: 404 });
    }

    const latest = await db
      .select({ workstationId: performanceTable.workstationId })
      .from(performanceTable)
      .where(
        and(
          eq(performanceTable.type, 'checkin'),
          eq(performanceTable.userId, Number(id)),
          eq(performanceTable.brandId, tenant.brandId)
        )
      )
      .orderBy(desc(performanceTable.timestamp))
      .limit(1);

    const u = rows[0];
    return NextResponse.json({
      success: true,
      staff: {
        id: u.id,
        username: u.username,
        fullName: u.username,
        workstationId: latest[0]?.workstationId ?? undefined,
      },
    });
  } catch (error) {
    console.error('Error fetching staff member:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
