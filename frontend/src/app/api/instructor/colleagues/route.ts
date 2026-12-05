import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

async function ownerCourse(actorId: string) {
    const { rows } = await query<{ courseId: string; ownerId: string }>(
        `SELECT c.id::text as "courseId", c.owner_id::text as "ownerId"
           FROM courses c
          WHERE c.id = COALESCE(
            (SELECT default_course_id FROM instructor_settings WHERE instructor_id=$1 LIMIT 1),
            (SELECT id FROM courses WHERE owner_id=$1 ORDER BY created_at ASC LIMIT 1)
          )
            AND c.owner_id = $1
          LIMIT 1`,
        [actorId]
    );
    return rows[0] || null;
}

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const rows = await withInstructorContext(payload.sub, async () => {
            const course = await ownerCourse(payload.sub);
            if (!course) return [];
            const listed = await query<{ id: string; name: string; login: string }>(
                `SELECT i.id::text as id, i.name, i.email as login
                   FROM course_instructors ci
                   JOIN instructors i ON i.id = ci.instructor_id
                  WHERE ci.course_id = $1
                  ORDER BY i.name`,
                [course.courseId]
            );
            return listed.rows;
        });
        return NextResponse.json(rows);
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const body = await req.json().catch(() => ({}));
        const login = String((body as { login?: unknown }).login || '').trim();
        if (!login) return NextResponse.json({ error: 'login required' }, { status: 400 });
        const created = await withInstructorContext(payload.sub, async () => {
            const course = await ownerCourse(payload.sub);
            if (!course) return { error: 'only the course owner can add a colleague', status: 403 as const };
            const found = await query<{ id: string; name: string; login: string }>(
                `SELECT id::text as id, name, email as login FROM instructors WHERE lower(email)=lower($1) LIMIT 1`,
                [login]
            );
            const person = found.rows[0];
            if (!person) return { error: 'instructor not found', status: 404 as const };
            if (person.id === payload.sub) return { error: 'already the owner', status: 400 as const };
            await query(
                `INSERT INTO course_instructors (course_id, instructor_id) VALUES ($1, $2)
                 ON CONFLICT DO NOTHING`,
                [course.courseId, person.id]
            );
            return { row: person };
        });
        if ('error' in created) return NextResponse.json({ error: created.error }, { status: created.status });
        return NextResponse.json(created.row);
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const id = new URL(req.url).searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        await withInstructorContext(payload.sub, async () => {
            const course = await ownerCourse(payload.sub);
            if (!course) return;
            await query(`DELETE FROM course_instructors WHERE course_id=$1 AND instructor_id=$2`, [course.courseId, id]);
        });
        return NextResponse.json({ ok: true });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
