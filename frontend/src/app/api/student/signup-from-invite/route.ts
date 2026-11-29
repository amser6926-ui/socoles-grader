import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import bcrypt from 'bcryptjs';
import { signStudentJwt } from '@/lib/auth';
import { displayName } from '@/lib/rosterImport';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

// POST { token, password, confirm }
export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const body = await req.json().catch(() => ({}));
        const { token, password, confirm } = body || {};
        if (!token || !password || !confirm) return NextResponse.json({ error: 'token & password required' }, { status: 400 });
        if (String(password) !== String(confirm)) return NextResponse.json({ error: 'password mismatch' }, { status: 400 });
        if (String(password).length < 6) return NextResponse.json({ error: 'password too short' }, { status: 400 });
        const { rows } = await query<any>(
            `SELECT i.id, i.owner_id as "ownerId", i.roster_id as "rosterId", i.course_id as "courseId",
                    i.expires_at, i.used_at,
                    r.name, r.email, r.personal_number as "personalNumber",
                    r.last_name as "lastName", r.first_name as "firstName", r.patronymic, r.group_number as "groupNumber",
                    r.status
               FROM invites i
               JOIN roster r ON r.id = i.roster_id
              WHERE i.token=$1
              LIMIT 1`,
            [String(token)]
        );
        if (!rows.length) return NextResponse.json({ error: 'invalid token' }, { status: 404 });
        const inv = rows[0];
        if (inv.used_at) return NextResponse.json({ error: 'invite already used' }, { status: 400 });
        if (inv.expires_at && new Date(inv.expires_at) < new Date()) return NextResponse.json({ error: 'invite expired' }, { status: 400 });
        if (inv.status === 'Removed') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const hash = await bcrypt.hash(String(password), 10);
        const run = <T>(fn: () => Promise<T>) => inv.courseId
            ? withCourseContext(inv.ownerId, inv.courseId, fn)
            : withInstructorContext(inv.ownerId, fn);
        await run(async () => {
            await query(`INSERT INTO student_secrets (roster_id, password) VALUES ($1,$2)
                   ON CONFLICT (roster_id) DO UPDATE SET password=EXCLUDED.password`, [inv.rosterId, hash]);
            await query(`UPDATE roster SET status='Active' WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid`, [inv.rosterId]);
            await query(`UPDATE invites SET used_at=now() WHERE id=$1`, [inv.id]);
        });
        const name = displayName(inv) || inv.name;
        const loginKey = inv.personalNumber || inv.email || name;
        const jwt = signStudentJwt({
            rosterId: inv.rosterId,
            instructorId: inv.ownerId,
            courseId: inv.courseId || undefined,
            email: loginKey,
            personalNumber: inv.personalNumber || undefined,
            name,
        }, { expiresInSec: 60 * 60 * 24 * 7 });
        return NextResponse.json({
            token: jwt,
            student: {
                id: inv.rosterId,
                instructorId: inv.ownerId,
                name,
                personalNumber: inv.personalNumber,
                lastName: inv.lastName,
                firstName: inv.firstName,
                patronymic: inv.patronymic,
                groupNumber: inv.groupNumber,
            },
        }, { status: 201 });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
