import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../../drizzle/db';
import { branchesTable, usersTable } from '../../../../drizzle/db/schema';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { getSessionUserId } from '../../../../lib/auth';

// Only two roles exist: admin and Cashier (both are staff members).
const ALLOWED_ROLES = ['admin', 'Cashier'];

type Params = { params: Promise<{ id: string }> };

/**
 * PUT /api/users/[id] (authenticated with a server-issued bearer token)
 *
 * Authorization:
 *  - admin   -> may edit any user (username, email, password, role, branchId)
 *  - cashier -> may edit ONLY their own row, and only username/email/password
 *               (role and branch are locked for non-admins)
 *
 * Password is optional: omit or send an empty string to keep the current hash.
 */
export async function PUT(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const targetId = Number(id);

  if (!Number.isInteger(targetId) || targetId <= 0) {
    return NextResponse.json({ success: false, message: 'Invalid user id' }, { status: 400 });
  }

  const requesterId = getSessionUserId(req);
  if (!requesterId) return NextResponse.json({ success: false, message: 'Authentication required' }, { status: 401 });

  try {
    const requester = await db.select({ role: usersTable.role }).from(usersTable).where(eq(usersTable.id, requesterId)).limit(1);
    if (!requester.length) {
      return NextResponse.json({ success: false, message: 'Requester not found' }, { status: 401 });
    }

    const isAdmin = requester[0].role.trim().toLowerCase() === 'admin';

    // Non-admins may only touch their own credentials.
    if (!isAdmin && requesterId !== targetId) {
      return NextResponse.json(
        { success: false, message: 'You can only edit your own account' },
        { status: 403 }
      );
    }

    const target = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, targetId))
      .limit(1);

    if (target.length === 0) {
      return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });
    }

    const body = await req.json();
    const { username, email, password, role, branchId } = body ?? {};

    const updates: Partial<typeof usersTable.$inferInsert> = {};

    if (typeof username === 'string' && username.trim()) {
      updates.username = username.trim();
    }
    if (typeof email === 'string' && email.trim()) {
      updates.email = email.trim().toLowerCase();
    }

    // Password: only update when a non-empty value is supplied.
    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 4) {
        return NextResponse.json(
          { success: false, message: 'Password must be at least 4 characters' },
          { status: 400 }
        );
      }
      updates.passwordHash = await bcrypt.hash(password, 10);
    }

    // Role / branch changes are admin-only.
    if (role !== undefined || branchId !== undefined) {
      if (!isAdmin) {
        return NextResponse.json(
          { success: false, message: 'Only admins can change role or branch' },
          { status: 403 }
        );
      }

      if (role !== undefined) {
        const requested = typeof role === 'string' ? role.trim().toLowerCase() : '';
        const resolved = ALLOWED_ROLES.find((r) => r.toLowerCase() === requested);
        if (!resolved) {
          return NextResponse.json(
            { success: false, message: `Invalid role. Allowed: ${ALLOWED_ROLES.join(', ')}` },
            { status: 400 }
          );
        }
        updates.role = resolved;
      }

      if (branchId !== undefined && branchId !== null && branchId !== '') {
        const parsedBranchId = Number(branchId);
        if (!Number.isInteger(parsedBranchId) || parsedBranchId <= 0) {
          return NextResponse.json({ success: false, message: 'Invalid branch id' }, { status: 400 });
        }
        const branch = await db.select({ id: branchesTable.id }).from(branchesTable).where(eq(branchesTable.id, parsedBranchId)).limit(1);
        if (!branch.length) return NextResponse.json({ success: false, message: 'Branch not found' }, { status: 400 });
        updates.branchId = parsedBranchId;
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ success: false, message: 'No changes supplied' }, { status: 400 });
    }

    const [updated] = await db
      .update(usersTable)
      .set(updates)
      .where(eq(usersTable.id, targetId))
      .returning({
        id: usersTable.id,
        username: usersTable.username,
        email: usersTable.email,
        role: usersTable.role,
        branchId: usersTable.branchId,
      });

    return NextResponse.json({ success: true, user: updated });
  } catch (error: unknown) {
    // Unique-constraint violations (username / email already taken)
    const message = error instanceof Error ? error.message : '';
    if (/unique|duplicate/i.test(message)) {
      return NextResponse.json(
        { success: false, message: 'Username or email already exists' },
        { status: 409 }
      );
    }

    console.error('Error updating user:', error);
    return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
  }
}
