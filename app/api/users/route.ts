import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../drizzle/db';
import { usersTable } from '../../../drizzle/db/schema';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs'; // For password hashing
import { getSessionUserId } from '../../../lib/auth';

// Roles a user can be created with (matches schema defaults / seed data).
// Only two roles exist: admin and Cashier — both are staff members.
const ALLOWED_ROLES = ['admin', 'Cashier'];

// Handle POST requests to create a new user
export async function POST(req: NextRequest) {
    const requesterId = getSessionUserId(req);
    if (!requesterId) return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });

    const requester = await db.select({ role: usersTable.role }).from(usersTable).where(eq(usersTable.id, requesterId)).limit(1);
    if (!requester.length || requester[0].role.trim().toLowerCase() !== 'admin') {
        return NextResponse.json({ success: false, message: 'Admin access required' }, { status: 403 });
    }

    const { username, email, password, branchId, profilePicture, role } = await req.json();

    // Validate required fields
    if (!username || !email || !password || !branchId) {
        return NextResponse.json({ message: 'Missing required fields' }, { status: 400 });
    }
    if (typeof password !== 'string' || password.length < 4) {
        return NextResponse.json({ success: false, message: 'Password must be at least 4 characters' }, { status: 400 });
    }
    const parsedBranchId = Number(branchId);
    if (!Number.isInteger(parsedBranchId) || parsedBranchId <= 0) {
        return NextResponse.json({ success: false, message: 'Invalid branch id' }, { status: 400 });
    }

    // Resolve the requested role case-insensitively; default to Cashier
    const requestedRole = typeof role === 'string' ? role.trim().toLowerCase() : '';
    const resolvedRole = ALLOWED_ROLES.find((r) => r.toLowerCase() === requestedRole) ?? 'Cashier';
    try {
        // Hash the password before saving it
        const passwordHash = await bcrypt.hash(password, 10);

        // Insert the new user into the database
        const [user] = await db.insert(usersTable).values({
            username,
            email,
            passwordHash, // Store hashed password
            role: resolvedRole,
            branchId: parsedBranchId,
            image: profilePicture || null, // Save the image URL (or null if no image)
        }).returning({ id: usersTable.id });

        // Send the inserted user as response
        return NextResponse.json(user, { status: 200 });
    } catch (error: unknown) {
        if (error instanceof Error) {
            console.error("Error creating user:", error);
            return NextResponse.json({ message: 'Error creating user', error: error.message }, { status: 500 });
        } else {
            console.error("Unknown error occurred during user creation");
            return NextResponse.json({ message: 'Error creating user', error: 'Unknown error' }, { status: 500 });
        }
    }
}

// Admins receive the full list; Cashiers receive only their own row.
// Identity is derived from the signed session, never from query parameters.
export async function GET(req: NextRequest) {
    try {
        const requesterId = getSessionUserId(req);
        if (!requesterId) return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });

        const requester = await db.select({ role: usersTable.role }).from(usersTable).where(eq(usersTable.id, requesterId)).limit(1);
        if (!requester.length) return NextResponse.json({ success: false, message: 'User not found' }, { status: 401 });
        const isAdmin = requester[0].role.trim().toLowerCase() === 'admin';

        // Never expose password hashes to clients
        const safeColumns = {
            id: usersTable.id,
            username: usersTable.username,
            email: usersTable.email,
            role: usersTable.role,
            branchId: usersTable.branchId,
            createdAt: usersTable.createdAt,
        };

        if (!isAdmin) {
            const self = await db.select(safeColumns).from(usersTable).where(eq(usersTable.id, requesterId)).limit(1);
            return NextResponse.json({ success: true, users: self });
        }

        const users = await db.select(safeColumns).from(usersTable);
        return NextResponse.json({ success: true, users });
    } catch (error: unknown) {
        if (error instanceof Error) {
            console.error('Error fetching users:', error);
            return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
        } else {
            console.error('Unknown error occurred while fetching users');
            return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
        }
    }
}
