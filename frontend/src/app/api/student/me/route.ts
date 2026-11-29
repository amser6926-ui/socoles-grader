import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';

let initialized = false; async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

// GET /api/student/me -> returns current student's roster info including evaluator flag
export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload || payload.role !== 'student' || !payload.instructorId) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const rosterId = payload.sub; // student token subject is roster id
        const instructorId = payload.instructorId;
        const courseId = payload.courseId as string | undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        return await run(async () => {
            const { rows } = await query(`SELECT id, name, status, evaluator,
                    last_name as "lastName", first_name as "firstName", patronymic,
                    personal_number as "personalNumber", group_number as "groupNumber"
               FROM roster WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`, [rosterId]);
            if (!rows.length) return NextResponse.json({ error: 'not found' }, { status: 404 });
            return NextResponse.json(rows[0]);
        });
    } catch (e: any) {
        return NextResponse.json({ error: e.message || 'failed' }, { status: 500 });
    }
}
