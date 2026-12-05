import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { normalizeTopic } from '@/lib/questionTopics';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

function context(payload: { role: string; sub: string; instructorId?: string; courseId?: string }) {
    const instructorId = payload.role === 'student' ? String(payload.instructorId || '') : payload.sub;
    const courseId = payload.role === 'student' ? payload.courseId : undefined;
    const run = <T>(fn: () => Promise<T>) => courseId
        ? withCourseContext(instructorId, courseId, fn)
        : withInstructorContext(instructorId, fn);
    return run;
}

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || payload.role === 'student') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const run = context(payload);
        const { rows } = await run(() => query<{ id: string; name: string; closed: boolean }>(
            `SELECT id, name, COALESCE(closed, false) as closed FROM question_groups
              WHERE owner_id = current_setting('app.current_instructor')::uuid
                AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
              ORDER BY name ASC`
        ));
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
        const name = normalizeTopic((body as { name?: unknown }).name);
        if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });
        const run = context(payload);
        const row = await run(async () => {
            const found = await query<{ id: string; name: string }>(
                `SELECT id, name FROM question_groups
                  WHERE lower(name)=lower($1)
                    AND owner_id = current_setting('app.current_instructor')::uuid
                    AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
                  LIMIT 1`,
                [name]
            );
            if (found.rows[0]) return found.rows[0];
            const inserted = await query<{ id: string; name: string }>(
                `INSERT INTO question_groups (name, owner_id)
                 VALUES ($1, current_setting('app.current_instructor')::uuid)
                 RETURNING id, name`,
                [name]
            );
            return inserted.rows[0];
        });
        return NextResponse.json(row);
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}

export async function PATCH(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const body = await req.json().catch(() => ({}));
        const from = normalizeTopic((body as { from?: unknown }).from);
        const to = normalizeTopic((body as { to?: unknown }).to);
        const named = normalizeTopic((body as { name?: unknown }).name);
        if (typeof (body as { closed?: unknown }).closed === 'boolean' && named) {
            const closed = (body as { closed: boolean }).closed;
            const run = context(payload);
            const row = await run(async () => {
                const updated = await query<{ id: string; name: string; closed: boolean }>(
                    `UPDATE question_groups SET closed=$2
                      WHERE lower(name)=lower($1)
                        AND owner_id = current_setting('app.current_instructor')::uuid
                        AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
                      RETURNING id, name, closed`,
                    [named, closed]
                );
                if (updated.rows[0]) return updated.rows[0];
                const inserted = await query<{ id: string; name: string; closed: boolean }>(
                    `INSERT INTO question_groups (name, closed, owner_id)
                     VALUES ($1, $2, current_setting('app.current_instructor')::uuid)
                     RETURNING id, name, closed`,
                    [named, closed]
                );
                return inserted.rows[0];
            });
            return NextResponse.json(row);
        }
        if (!from || !to) return NextResponse.json({ error: 'name required' }, { status: 400 });
        const run = context(payload);
        const row = await run(async () => {
            await query(
                `UPDATE questions SET topic=$2
                  WHERE topic=$1
                    AND owner_id = current_setting('app.current_instructor')::uuid
                    AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid`,
                [from, to]
            );
            const existing = await query<{ id: string; name: string }>(
                `UPDATE question_groups SET name=$2
                  WHERE lower(name)=lower($1)
                    AND owner_id = current_setting('app.current_instructor')::uuid
                    AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
                  RETURNING id, name`,
                [from, to]
            );
            if (existing.rows[0]) return existing.rows[0];
            const inserted = await query<{ id: string; name: string }>(
                `INSERT INTO question_groups (name, owner_id)
                 VALUES ($1, current_setting('app.current_instructor')::uuid)
                 RETURNING id, name`,
                [to]
            );
            return inserted.rows[0];
        });
        return NextResponse.json(row);
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
