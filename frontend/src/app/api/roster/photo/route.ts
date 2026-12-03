import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import type { JwtPayload } from '@/lib/auth';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function canEdit(payload: JwtPayload): Promise<{ instructorId: string; courseId?: string } | null> {
    if (payload.role === 'instructor') return { instructorId: payload.sub };
    if (payload.role === 'student' && payload.instructorId) {
        const courseId = payload.courseId;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(payload.instructorId as string, courseId, fn)
            : withInstructorContext(payload.instructorId as string, fn);
        const { rows } = await run(() => query<{ evaluator: boolean }>(
            `SELECT evaluator FROM roster WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`,
            [payload.sub]
        ));
        if (rows[0]?.evaluator) return { instructorId: payload.instructorId, courseId };
    }
    return null;
}

function runAs<T>(ctx: { instructorId: string; courseId?: string }, fn: () => Promise<T>) {
    return ctx.courseId
        ? withCourseContext(ctx.instructorId, ctx.courseId, fn)
        : withInstructorContext(ctx.instructorId, fn);
}

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const ctx = await canEdit(payload);
        if (!ctx) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const id = new URL(req.url).searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        const { rows } = await runAs(ctx, () => query<{ photo: Buffer | string | null; photoType: string | null }>(
            `SELECT photo, photo_type as "photoType" FROM roster
              WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
              LIMIT 1`,
            [id]
        ));
        const photo = rows[0]?.photo;
        const bytes = Buffer.isBuffer(photo) ? photo : (typeof photo === 'string' && photo.startsWith('\\x') ? Buffer.from(photo.slice(2), 'hex') : null);
        if (!bytes?.length) return NextResponse.json({ error: 'not found' }, { status: 404 });
        return new NextResponse(new Uint8Array(bytes), {
            headers: { 'Content-Type': rows[0].photoType || 'image/jpeg', 'Cache-Control': 'private, max-age=60' },
        });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const ctx = await canEdit(payload);
        if (!ctx) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const body = await req.json().catch(() => null) as { id?: string; image?: string; contentType?: string } | null;
        const id = body?.id;
        const contentType = body?.contentType === 'image/jpg' ? 'image/jpeg' : body?.contentType;
        const raw = String(body?.image || '').replace(/^data:[^;]+;base64,/, '').trim();
        if (!id || !raw || !contentType || !TYPES.has(contentType)) return NextResponse.json({ error: 'photo required' }, { status: 400 });
        const bytes = Buffer.from(raw, 'base64');
        if (!bytes.length || bytes.length > 2_500_000) return NextResponse.json({ error: 'photo too large' }, { status: 400 });
        const saved = await runAs(ctx, async () => {
            const found = await query<{ courseId: string | null }>(
                `SELECT course_id::text as "courseId" FROM roster
                  WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
                  LIMIT 1`,
                [id]
            );
            const courseId = found.rows[0]?.courseId;
            if (!found.rows.length) return null;
            if (courseId) await query(`SELECT set_config('app.current_course', $1, true)`, [courseId]);
            const updated = await query<{ id: string }>(
                `UPDATE roster SET photo=decode($2, 'base64'), photo_type=$3
                  WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
                  RETURNING id`,
                [id, raw, contentType]
            );
            return updated.rows[0] || null;
        });
        if (!saved) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json({ id: saved.id });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const ctx = await canEdit(payload);
        if (!ctx) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const id = new URL(req.url).searchParams.get('id');
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        const { rows } = await runAs(ctx, async () => {
            const found = await query<{ courseId: string | null }>(
                `SELECT course_id::text as "courseId" FROM roster
                  WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`,
                [id]
            );
            if (found.rows[0]?.courseId) await query(`SELECT set_config('app.current_course', $1, true)`, [found.rows[0].courseId]);
            return query<{ id: string }>(
                `UPDATE roster SET photo=NULL, photo_type=NULL
                  WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
                  RETURNING id`,
                [id]
            );
        });
        if (!rows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json({ id: rows[0].id });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
