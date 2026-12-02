import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || payload.role !== 'student' || !payload.instructorId) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const instructorId = payload.instructorId;
        const courseId = payload.courseId;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        const { rows } = await run(() => query<{ photo: Buffer | string | null; photoType: string | null }>(
            `SELECT photo, photo_type as "photoType" FROM roster
              WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
              LIMIT 1`,
            [payload.sub]
        ));
        const photo = rows[0]?.photo;
        const bytes = Buffer.isBuffer(photo) ? photo : (typeof photo === 'string' && photo.startsWith('\\x') ? Buffer.from(photo.slice(2), 'hex') : null);
        if (!bytes?.length) return NextResponse.json({ error: 'not found' }, { status: 404 });
        const body = new Uint8Array(bytes);
        return new NextResponse(body, {
            headers: {
                'Content-Type': rows[0].photoType || 'image/jpeg',
                'Cache-Control': 'private, max-age=60',
            },
        });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
