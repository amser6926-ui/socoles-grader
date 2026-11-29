import { NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import type { RosterEntry, NewRosterEntry } from '@/lib/types';
import { displayName, normalizePersonalNumber } from '@/lib/rosterImport';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

export async function GET(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        if (payload.role === 'student') {
            // Only allow Teaching Assistants to list roster
            const meId = payload.sub; // roster id
            const { rows: me } = await run(() => query<{ evaluator: boolean }>(`SELECT evaluator FROM roster WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`, [meId]));
            if (!me.length || !me[0].evaluator) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        }
        const { rows } = await run(() => query<RosterEntry>(
            `SELECT id, name, email, status, evaluator,
                    last_name as "lastName", first_name as "firstName", patronymic,
                    personal_number as "personalNumber", group_number as "groupNumber"
               FROM roster
              WHERE owner_id = current_setting('app.current_instructor')::uuid
                AND course_id = current_setting('app.current_course', true)::uuid
              ORDER BY group_number NULLS LAST, last_name NULLS LAST, first_name NULLS LAST, name
              LIMIT 1000`
        ));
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

        // Instructors can add; TAs (evaluator students) can also add but not delete/update.
        let contextInstructorId: string | null = null;
        if (payload.role === 'instructor') {
            contextInstructorId = payload.sub;
        } else if (payload.role === 'student' && payload.instructorId) {
            // verify TA privilege for this instructor
            const meId = payload.sub as string;
            const instructorId = payload.instructorId as string;
            const courseId = payload.courseId as string | undefined;
            const run = <T>(fn: () => Promise<T>) => courseId
                ? withCourseContext(instructorId, courseId, fn)
                : withInstructorContext(instructorId, fn);
            const { rows: me } = await run(() => query<{ evaluator: boolean }>(
                `SELECT evaluator FROM roster WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`,
                [meId]
            ));
            if (!me.length || !me[0].evaluator) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
            contextInstructorId = instructorId;
        } else {
            return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        }

        const body = await req.json() as unknown;
        const entries = (() => {
            if (typeof body === 'object' && body && 'entries' in body) {
                const maybeEntries = (body as { entries?: unknown }).entries;
                if (Array.isArray(maybeEntries)) return maybeEntries as NewRosterEntry[];
            }
            return [body as NewRosterEntry];
        })();
        if (!entries.length) return NextResponse.json({ error: 'no entries' }, { status: 400 });

        const inserted: RosterEntry[] = [];
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(contextInstructorId!, courseId, fn)
            : withInstructorContext(contextInstructorId!, fn);
        const returning = `id, name, email, status, evaluator, last_name as "lastName", first_name as "firstName", patronymic, personal_number as "personalNumber", group_number as "groupNumber"`;
        await run(async () => {
            for (const e of entries) {
                const personalNumber = normalizePersonalNumber(e.personalNumber || '');
                const lastName = (e.lastName || '').trim();
                const firstName = (e.firstName || '').trim();
                const patronymic = (e.patronymic || '').trim();
                const groupNumber = (e.groupNumber || '').trim();
                if (personalNumber && lastName && firstName && groupNumber) {
                    const name = displayName({ lastName, firstName, patronymic });
                    const existing = await query<{ id: string; status: string }>(
                        `SELECT id, status FROM roster
                          WHERE personal_number=$1
                            AND owner_id = current_setting('app.current_instructor')::uuid
                            AND course_id = current_setting('app.current_course', true)::uuid
                          LIMIT 1`,
                        [personalNumber]
                    );
                    if (existing.rows[0]) {
                        const nextStatus = existing.rows[0].status === 'Removed' ? 'Pending' : existing.rows[0].status;
                        const { rows } = await query<RosterEntry>(
                            `UPDATE roster SET last_name=$2, first_name=$3, patronymic=$4, group_number=$5, name=$6, status=$7
                              WHERE id=$1 RETURNING ${returning}`,
                            [existing.rows[0].id, lastName, firstName, patronymic, groupNumber, name, nextStatus]
                        );
                        if (rows[0]) inserted.push(rows[0]);
                    } else {
                        const { rows } = await query<RosterEntry>(
                            `INSERT INTO roster (name, email, status, last_name, first_name, patronymic, personal_number, group_number, owner_id, course_id)
                             VALUES ($1, NULL, 'Pending', $2, $3, $4, $5, $6, current_setting('app.current_instructor')::uuid, current_setting('app.current_course', true)::uuid)
                             RETURNING ${returning}`,
                            [name, lastName, firstName, patronymic, personalNumber, groupNumber]
                        );
                        if (rows[0]) inserted.push(rows[0]);
                    }
                    continue;
                }
                const name = (e.name || '').trim();
                const email = (e.email || '').trim().toLowerCase();
                if (!name || !email) continue;
                const { rows } = await query<RosterEntry>(
                    `INSERT INTO roster (name, email, status, owner_id, course_id)
                     VALUES ($1,$2,'Pending',current_setting('app.current_instructor')::uuid, current_setting('app.current_course', true)::uuid)
                     ON CONFLICT (owner_id, course_id, lower(email)) DO UPDATE SET name=EXCLUDED.name
                     RETURNING ${returning}`,
                    [name, email]
                );
                if (rows[0]) inserted.push(rows[0]);
            }
        });

        return NextResponse.json(inserted);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

export async function DELETE(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        if (payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

        const url = new URL(req.url);
        let id = url.searchParams.get('id');
        if (!id) { try { const b = await req.json(); id = b?.id; } catch { /* ignore */ } }
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

        // Soft delete: mark status Removed so existing student tokens can be invalidated by membership checks
        const { rows: removedRows } = await withInstructorContext(payload.sub, () => query<{ id: string }>(`UPDATE roster SET status='Removed' WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid RETURNING id`, [id]));
        if (!removedRows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json({ ok: true, status: 'Removed' });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

export async function PATCH(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        if (payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

        const body = await req.json();
        const { id, status, evaluator, lastName, firstName, patronymic, personalNumber, groupNumber } = body || {};
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        if (typeof status !== 'undefined') {
            return NextResponse.json({ error: 'status is read-only' }, { status: 400 });
        }
        const nextPersonal = personalNumber == null ? null : normalizePersonalNumber(String(personalNumber));
        if (personalNumber != null && !nextPersonal) return NextResponse.json({ error: 'personal number required' }, { status: 400 });
        const { rows } = await withInstructorContext(payload.sub, () => query(
            `UPDATE roster SET
                             last_name=COALESCE($2, last_name),
                             first_name=COALESCE($3, first_name),
                             patronymic=COALESCE($4, patronymic),
                             personal_number=COALESCE($5, personal_number),
                             group_number=COALESCE($6, group_number),
                             name=CASE
                               WHEN $2 IS NULL AND $3 IS NULL AND $4 IS NULL THEN name
                               ELSE trim(both ' ' FROM concat_ws(' ', COALESCE($2, last_name), COALESCE($3, first_name), COALESCE($4, patronymic)))
                             END,
                             evaluator=COALESCE($7, evaluator)
                         WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid
                         RETURNING id, name, email, status, evaluator,
                                   last_name as "lastName", first_name as "firstName", patronymic,
                                   personal_number as "personalNumber", group_number as "groupNumber"`,
            [id, lastName ?? null, firstName ?? null, patronymic ?? null, nextPersonal, groupNumber ?? null, typeof evaluator === 'boolean' ? evaluator : null]
        ));
        if (!rows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json(rows[0]);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}
