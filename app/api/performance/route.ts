import { db } from "../../../drizzle/db";
import { performanceTable, eventsTable, usersTable, branchesTable } from "../../../drizzle/db/schema";
import { eq, and, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getTenant, unauthorized, isBrandAdmin } from "../../../lib/tenant";

export async function GET(req: Request) {
    try {
        const tenant = await getTenant(req);
        if (!tenant) return unauthorized();
        const isAdmin = isBrandAdmin(tenant);
        const url = new URL(req.url);
        const requestedUserId = url.searchParams.get("userId");
        const targetUserId = requestedUserId
            ? (isAdmin ? Number(requestedUserId) : tenant.userId)
            : (isAdmin ? null : tenant.userId);

        if (targetUserId !== null) {
            const performances = await db
                .select({
                    id: performanceTable.id,
                    userId: performanceTable.userId,
                    username: usersTable.username,
                    branch_name: branchesTable.name,
                    role: usersTable.role,
                    activity: eventsTable.description,
                    status: performanceTable.status,
                    updatedAt: performanceTable.updatedAt,
                })
                .from(usersTable)
                .leftJoin(performanceTable, and(
                    eq(usersTable.id, performanceTable.userId),
                    eq(performanceTable.type, "assignment")
                ))
                .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
                .leftJoin(eventsTable, eq(performanceTable.activityId, eventsTable.id))
                .where(
                    and(
                        eq(usersTable.id, targetUserId),
                        eq(usersTable.brandId, tenant.brandId),
                        ne(usersTable.role, "admin")
                    )
                );

            return NextResponse.json({ success: true, performance: performances }, {
                status: 200,
            });
        } else {
            if (!isAdmin) return NextResponse.json({ success: false, message: "Admin access required" }, { status: 403 });
            const performances = await db
                .select({
                    id: performanceTable.id,
                    userId: usersTable.id,
                    username: usersTable.username,
                    branch_name: branchesTable.name,
                    role: usersTable.role,
                    activity: eventsTable.description,
                    status: performanceTable.status,
                    updatedAt: performanceTable.updatedAt,
                })
                .from(usersTable)
                .leftJoin(performanceTable, and(
                    eq(usersTable.id, performanceTable.userId),
                    eq(performanceTable.type, "assignment")
                ))
                .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
                .leftJoin(eventsTable, eq(performanceTable.activityId, eventsTable.id))
                .where(and(
                    eq(usersTable.brandId, tenant.brandId),
                    ne(usersTable.role, "admin")
                ));

            return NextResponse.json({ success: true, performance: performances }, {
                status: 200,
            });
        }
    } catch (error) {
        console.error("Error fetching performance data:", error);
        return NextResponse.json({ success: false, message: "Server error" }, {
            status: 500,
        });
    }
}

export async function POST(req: Request) {
    try {
        const tenant = await getTenant(req);
        if (!tenant) return unauthorized();

        const body = await req.json();

        // Both ends of an assignment must belong to this brand.
        const assignee = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(and(eq(usersTable.id, Number(body.userId)), eq(usersTable.brandId, tenant.brandId)))
            .limit(1);
        if (!assignee.length) {
            return NextResponse.json({ success: false, message: "User not found" }, { status: 400 });
        }
        const activity = await db
            .select({ id: eventsTable.id })
            .from(eventsTable)
            .where(and(eq(eventsTable.id, Number(body.activityId)), eq(eventsTable.brandId, tenant.brandId)))
            .limit(1);
        if (!activity.length) {
            return NextResponse.json({ success: false, message: "Activity not found" }, { status: 400 });
        }

        // Offline replay idempotency: the same assignment may be retried.
        const existing = await db
            .select()
            .from(performanceTable)
            .where(
                and(
                    eq(performanceTable.type, "assignment"),
                    eq(performanceTable.brandId, tenant.brandId),
                    eq(performanceTable.userId, Number(body.userId)),
                    eq(performanceTable.activityId, Number(body.activityId))
                )
            )
            .limit(1);

        if (existing.length > 0) {
            return NextResponse.json(
                { success: true, performance: existing, duplicate: true },
                { status: 200 }
            );
        }

        const newPerformance = await db.insert(performanceTable).values({
            brandId: tenant.brandId,
            userId: Number(body.userId),
            type: "assignment",
            activityId: Number(body.activityId),
            status: body.status || "Assigned",
            updatedAt: new Date(),
        }).returning();

        return NextResponse.json({ success: true, performance: newPerformance }, {
            status: 201,
        });
    } catch (error) {
        console.error("Error creating performance entry:", error);
        return NextResponse.json({ success: false, message: "Server error" }, {
            status: 500,
        });
    }
}
