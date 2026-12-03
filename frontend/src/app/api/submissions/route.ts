import { NextResponse, NextRequest } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import type { Submission } from '@/lib/types';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { ensureDraw, readDrawAny } from '@/lib/drawAccess';
import { canStartAssignmentAttempt, finishedAttemptCount, isFinishedAssignmentStatus } from '@/lib/attempts';
import { activeStudentIdentity } from '@/lib/rosterAccess';
import { chooseStudentKey, identityMatchKeys } from '@/lib/studentIdentity';
import { closeExpiredTests } from '@/lib/closeExpired';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const { searchParams } = new URL(req.url);
        const scope = (searchParams.get('scope') || '').toLowerCase();
        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        // Students see their own history, including rows stored under an older email or name.
        // A teaching assistant may list the class unless they asked for scope=mine.
        let studentParams: string[] | undefined = undefined;
        if (payload.role === 'student') {
            const identity = await run(() => activeStudentIdentity(payload));
            if (!identity) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
            if (scope === 'mine' || !identity.evaluator) {
                const keys = identityMatchKeys([
                    ...identity.keys,
                    identity.canonical,
                    identity.name,
                    payload.name,
                    payload.email,
                    payload.personalNumber,
                    payload.sub,
                ]);
                studentParams = keys.length ? keys : ['__none__'];
            }
        }
        const filterClause = studentParams
            ? 'AND lower(btrim(student)) = ANY($1::text[])'
            : '';
        await run(async () => {
            await query('SAVEPOINT close_expired');
            try {
                await closeExpiredTests();
            } catch {
                await query('ROLLBACK TO SAVEPOINT close_expired');
            }
        });
        const { rows } = await run(() => query(
            `SELECT id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status, started_at as "startedAt"
             FROM submissions
             WHERE owner_id = current_setting('app.current_instructor')::uuid
               AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
               ${filterClause}
             ORDER BY created_at DESC
             LIMIT 1000`,
            studentParams ? [studentParams] : undefined
        ));
        //console.log("Returned rows:", rows);
        return NextResponse.json(rows);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const body: Partial<Submission> & { date?: string; assignment?: string; variantId?: string } = await req.json();
        const student = body.student;
        const assignmentTitle = body.assignment;
        const date = body.date;
        const grade = body.grade;
        const status = body.status;
        if (!assignmentTitle) return NextResponse.json({ error: 'assignment required' }, { status: 400 });
        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        // Resolve assignment_id by title for this owner; insert both assignment (title) and assignment_id
        const { rows: aRows } = await run(() => query<{ id: string }>(
            `SELECT id FROM assignments WHERE title=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid ORDER BY created_at DESC LIMIT 1`, [assignmentTitle]
        ));
        const assignmentId = aRows[0]?.id || null;
        let effectiveStudent = payload.role === 'student' ? '' : (student || '');
        if (payload.role === 'student') {
            const created = await run(async () => {
                const identity = await activeStudentIdentity(payload);
                if (!identity) return { error: 'forbidden', status: 403 as const };
                const { rows: usedRows } = assignmentId ? await query<{ student: string }>(
                    `SELECT student FROM assignment_draws WHERE assignment_id=$1 AND lower(btrim(student)) = ANY($2::text[])
                       AND owner_id = current_setting('app.current_instructor')::uuid
                       AND course_id = current_setting('app.current_course', true)::uuid
                     UNION
                     SELECT student FROM submissions WHERE assignment_id=$1 AND lower(btrim(student)) = ANY($2::text[])
                       AND owner_id = current_setting('app.current_instructor')::uuid
                       AND course_id = current_setting('app.current_course', true)::uuid`,
                    [assignmentId, identityMatchKeys([...identity.keys, identity.canonical, identity.name])]
                ) : { rows: [] as { student: string }[] };
                effectiveStudent = chooseStudentKey(identity, usedRows.map((r) => r.student));
                if (!effectiveStudent) return { error: 'student required', status: 400 as const };
                if (!assignmentId) return { error: 'assignment required', status: 400 as const };
                const { rows: existing } = await query<Submission>(
                    `SELECT id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status, started_at as "startedAt"
                       FROM submissions
                      WHERE assignment_id=$1 AND lower(btrim(student)) = ANY($2::text[]) AND status='In Progress'
                        AND owner_id = current_setting('app.current_instructor')::uuid
                        AND course_id = current_setting('app.current_course', true)::uuid
                      ORDER BY created_at DESC LIMIT 1`,
                    [assignmentId, identityMatchKeys([...identity.keys, identity.canonical, identity.name])]
                );
                if (existing[0]) return { row: existing[0] };
                const { rows: finishedRows } = await query<{ status: string }>(
                    `SELECT status FROM submissions
                      WHERE assignment_id=$1 AND lower(btrim(student)) = ANY($2::text[])
                        AND owner_id = current_setting('app.current_instructor')::uuid
                        AND course_id = current_setting('app.current_course', true)::uuid`,
                    [assignmentId, identityMatchKeys(identity.keys)]
                );
                const { rows: limitRows } = await query<{ attemptsAllowed: number }>(
                    `SELECT attempts_allowed as "attemptsAllowed" FROM assignments WHERE id=$1
                       AND owner_id = current_setting('app.current_instructor')::uuid
                       AND course_id = current_setting('app.current_course', true)::uuid`,
                    [assignmentId]
                );
                const allowed = limitRows[0]?.attemptsAllowed ?? 1;
                if (!canStartAssignmentAttempt(allowed, finishedAttemptCount(finishedRows), false)) {
                    return { error: 'attempts exhausted', status: 403 as const };
                }
                const { rows: meta } = await query<{ drawCount: number | null }>(
                    `SELECT draw_count as "drawCount" FROM assignments WHERE id=$1
                       AND owner_id = current_setting('app.current_instructor')::uuid
                       AND course_id = current_setting('app.current_course', true)::uuid`, [assignmentId]);
                if (meta[0]?.drawCount != null) {
                    const existingDraw = await readDrawAny(assignmentId, identity.keys);
                    if (!existingDraw && !body.variantId) return { error: 'variant required', status: 400 as const };
                    if (!existingDraw && body.variantId) {
                        try { await ensureDraw(assignmentId, effectiveStudent, body.variantId); }
                        catch (err) { return { error: err instanceof Error ? err.message : 'invalid variant', status: 400 as const }; }
                    }
                }
                try {
                    const { rows } = await query<Submission>(
                        `INSERT INTO submissions (student, assignment, assignment_id, date, grade, status, started_at, owner_id)
                         VALUES ($1,$2,$3,$4,$5,$6,now(),current_setting('app.current_instructor')::uuid)
                         RETURNING id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status, started_at as "startedAt"`,
                        [effectiveStudent, assignmentTitle, assignmentId, date || new Date().toISOString(), grade ?? 0, status || 'Pending']
                    );
                    return { row: rows[0] };
                } catch (err) {
                    const code = (err as { code?: string }).code;
                    if (code !== '23505') throw err;
                    const again = await query<Submission>(
                        `SELECT id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status
                           FROM submissions
                          WHERE assignment_id=$1 AND student=$2 AND status='In Progress'
                            AND owner_id = current_setting('app.current_instructor')::uuid
                          ORDER BY created_at DESC LIMIT 1`,
                        [assignmentId, effectiveStudent]
                    );
                    if (again.rows[0]) return { row: again.rows[0] };
                    throw err;
                }
            });
            if ('error' in created && created.error) return NextResponse.json({ error: created.error }, { status: created.status });
            return NextResponse.json(created.row);
        }
        if (!effectiveStudent) return NextResponse.json({ error: 'student required' }, { status: 400 });
        const { rows } = await run(() => query<Submission>(
            `INSERT INTO submissions (student, assignment, assignment_id, date, grade, status, started_at, owner_id)
             VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $6 = 'In Progress' THEN now() ELSE NULL END,current_setting('app.current_instructor')::uuid)
             RETURNING id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status, started_at as "startedAt"`,
            [effectiveStudent, assignmentTitle, assignmentId, date || new Date().toISOString(), grade ?? 0, status || 'Pending']
        ));
        return NextResponse.json(rows[0]);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

// PATCH /api/submissions  body: { id, grade?, status? }
export async function PATCH(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const body: Partial<Submission> & { id?: string } = await req.json();
        const { id, grade, status } = body || {};
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        if (payload.role === 'student') {
            const current = await run(() => query<{ status: string }>(`SELECT status FROM submissions WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid`, [id]));
            if (!current.rows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
            if (isFinishedAssignmentStatus(current.rows[0].status)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        }
        const { rows } = await run(() => query<Submission>(`UPDATE submissions SET grade=COALESCE($2, grade), status=COALESCE($3,status) WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid RETURNING id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status`, [id, grade, status]));
        if (!rows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json(rows[0]);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

// DELETE /api/submissions?id=SUBMISSION_ID  (allowed only when status is In Progress)
export async function DELETE(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        const { rows: existing } = await run(() => query<{ id: string; status: string }>(`SELECT id, status FROM submissions WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid`, [id]));
        if (!existing.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        if (existing[0].status !== 'In Progress') return NextResponse.json({ error: 'Only in-progress submissions can be deleted.' }, { status: 400 });
        await run(() => query(`DELETE FROM submissions WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid`, [id]));
        return NextResponse.json({ ok: true });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}
