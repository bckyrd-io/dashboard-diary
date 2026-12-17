import { db } from "../../../drizzle/db";
import { performanceTable, eventsTable, usersTable, branchesTable } from "../../../drizzle/db/schema";
import { eq, and, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getSessionUserId } from "../../../lib/auth";

export async function GET(req: Request) {
    try {
        const requesterId = getSessionUserId(req);
        if (!requesterId) return NextResponse.json({ success: false, message: "Authentication required" }, { status: 401 });
        const requester = await db.select({ role: usersTable.role }).from(usersTable).where(eq(usersTable.id, requesterId)).limit(1);
        if (!requester.length) return NextResponse.json({ success: false, message: "User not found" }, { status: 401 });
        const isAdmin = requester[0].role.trim().toLowerCase() === "admin";
        const url = new URL(req.url);
        const requestedUserId = url.searchParams.get("userId");
        const targetUserId = requestedUserId
            ? (isAdmin ? Number(requestedUserId) : requesterId)
            : (isAdmin ? null : requesterId);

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
                .where(ne(usersTable.role, "admin"));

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
        const body = await req.json();

        // Offline replay idempotency: the same assignment may be retried.
        const existing = await db
            .select()
            .from(performanceTable)
            .where(
                and(
                    eq(performanceTable.type, "assignment"),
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
