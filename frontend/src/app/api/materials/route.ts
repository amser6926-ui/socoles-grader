import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

function runFor(payload: { role: string; sub: string; instructorId?: string; courseId?: string }) {
    const instructorId = payload.role === 'student' ? String(payload.instructorId || '') : payload.sub;
    const courseId = payload.role === 'student' ? payload.courseId : undefined;
    return <T>(fn: () => Promise<T>) => courseId
        ? withCourseContext(instructorId, courseId, fn)
        : withInstructorContext(instructorId, fn);
}

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const id = new URL(req.url).searchParams.get('id');
        const run = runFor(payload);
        if (id) {
            const { rows } = await run(() => query<{ title: string; filename: string | null; mime: string | null; content: Buffer | null; body: string }>(
                `SELECT title, filename, mime, content, body FROM topic_materials
                  WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
                    AND course_id = current_setting('app.current_course', true)::uuid
                  LIMIT 1`,
                [id]
            ));
            const row = rows[0];
            if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
            if (row.content) {
                const bytes = Buffer.from(row.content);
                return new NextResponse(bytes, {
                    headers: {
                        'Content-Type': row.mime || 'application/octet-stream',
                        'Content-Disposition': `inline; filename="${encodeURIComponent(row.filename || 'material')}"`,
                    },
                });
            }
            return NextResponse.json({ title: row.title, body: row.body });
        }
        const { rows } = await run(() => query(
            `SELECT id, topic, title, body, filename, mime, (content IS NOT NULL) as "hasFile"
               FROM topic_materials
              WHERE owner_id = current_setting('app.current_instructor')::uuid
                AND course_id = current_setting('app.current_course', true)::uuid
              ORDER BY topic, title`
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
        const title = String((body as { title?: unknown }).title || '').trim();
        const topic = String((body as { topic?: unknown }).topic || '').trim();
        const text = String((body as { body?: unknown }).body || '');
        const filename = String((body as { filename?: unknown }).filename || '').trim();
        const mime = String((body as { mime?: unknown }).mime || '').trim();
        const contentBase64 = String((body as { contentBase64?: unknown }).contentBase64 || '');
        if (!title) return NextResponse.json({ error: 'title required' }, { status: 400 });
        if (contentBase64.length > 2_000_000) return NextResponse.json({ error: 'file too large' }, { status: 400 });
        const bytes = contentBase64 ? Buffer.from(contentBase64, 'base64') : null;
        if (bytes && bytes.length > 1_500_000) return NextResponse.json({ error: 'file too large' }, { status: 400 });
        const run = runFor(payload);
        const { rows } = await run(() => query(
            `INSERT INTO topic_materials (topic, title, body, filename, mime, content, owner_id)
             VALUES ($1,$2,$3,$4,$5,$6,current_setting('app.current_instructor')::uuid)
             RETURNING id, topic, title, filename, (content IS NOT NULL) as "hasFile"`,
            [topic, title, text, filename || null, mime || null, bytes]
        ));
        return NextResponse.json(rows[0]);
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
        const run = runFor(payload);
        await run(() => query(
            `DELETE FROM topic_materials WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
               AND course_id = current_setting('app.current_course', true)::uuid`,
            [id]
        ));
        return NextResponse.json({ ok: true });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
