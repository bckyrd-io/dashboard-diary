// import bcrypt from 'bcrypt';
import bcrypt from 'bcryptjs';
import { db } from '../../../../drizzle/db';
import { brandsTable, usersTable } from '../../../../drizzle/db/schema';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { createSessionToken } from '../../../../lib/auth';

export async function POST(req: Request) {
    // Parse the request body
    const { username, password } = await req.json();

    // Validate input fields
    if (!username || !password) {
        return NextResponse.json({ success: false, message: 'Missing username or password' }, { status: 400 });
    }

    try {
        // Fetch user by username from the database
        const user = await db.query.usersTable.findFirst({
            where: eq(usersTable.username, username),
        });

        // If user is not found, return an error
        if (!user) {
            return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });
        }

        // Compare the provided password with the stored hashed password
        const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
        if (isPasswordValid) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { passwordHash, ...userWithoutPassword } = user;
            // The caller's brand travels with the login so the app can paint its
            // white-label theme before the first GET /api/brand round-trip.
            const brand = await db.query.brandsTable.findFirst({
                where: eq(brandsTable.id, user.brandId),
                columns: { id: true, code: true, name: true, accent: true },
            });
            // Respond with success and user data (without the password hash)
            return NextResponse.json({
                success: true,
                user: userWithoutPassword, // includes brandId
                token: createSessionToken(user.id),
                brand: brand ?? null,
            }, { status: 200 });
        }
        else {
            // Respond with invalid credentials message
            return NextResponse.json({ success: false, message: 'Invalid credentials' }, { status: 401 });
        }
    } catch (error) {
        // Handle unexpected server errors
        console.error('Error during login:', error);
        return NextResponse.json({ success: false, message: 'Server error' }, { status: 500 });
    }
}
