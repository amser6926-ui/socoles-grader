import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { activeStudentIdentity } from '@/lib/rosterAccess';
import { identityMatchKeys } from '@/lib/studentIdentity';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const instructorId = payload.role === 'student' ? String(payload.instructorId || '') : payload.sub;
        const courseId = payload.role === 'student' ? payload.courseId : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);
        if (payload.role === 'student') {
            const stats = await run(async () => {
                const identity = await activeStudentIdentity(payload);
                if (!identity) return null;
                const topics = await query(
                    `SELECT COALESCE(NULLIF(q.topic, ''), 'Без темы') as topic,
                            COUNT(*)::int as answers,
                            COUNT(*) FILTER (WHERE qs.grade >= 0.999)::int as full
                       FROM question_submissions qs
                       JOIN questions q ON q.id = qs.question_id
                      WHERE lower(btrim(qs.student)) = ANY($1::text[])
                        AND qs.owner_id = current_setting('app.current_instructor')::uuid
                        AND qs.course_id = current_setting('app.current_course', true)::uuid
                      GROUP BY 1
                      ORDER BY 1`,
                    [identityMatchKeys(identity.keys)]
                );
                const attempts = await query<{ count: string }>(
                    `SELECT COUNT(*)::text as count FROM question_submission_attempts
                      WHERE lower(btrim(student)) = ANY($1::text[])
                        AND owner_id = current_setting('app.current_instructor')::uuid
                        AND course_id = current_setting('app.current_course', true)::uuid`,
                    [identityMatchKeys(identity.keys)]
                );
                return { attempts: Number(attempts.rows[0]?.count || 0), topics: topics.rows };
            });
            if (!stats) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
            return NextResponse.json(stats);
        }
        const groups = await run(() => query(
            `SELECT COALESCE(NULLIF(btrim(r.group_number), ''), '—') as "group",
                    COUNT(DISTINCT r.id)::int as students,
                    COUNT(DISTINCT s.id) FILTER (WHERE s.status IS NOT NULL AND s.status <> 'In Progress')::int as finished
               FROM roster r
               LEFT JOIN submissions s
                 ON s.owner_id = r.owner_id
                AND s.course_id = r.course_id
                AND lower(btrim(s.student)) = ANY(ARRAY[lower(btrim(coalesce(r.personal_number, ''))), lower(btrim(coalesce(r.name, ''))), r.id::text])
              WHERE r.owner_id = current_setting('app.current_instructor')::uuid
                AND r.course_id = current_setting('app.current_course', true)::uuid
                AND r.status <> 'Removed'
              GROUP BY 1
              ORDER BY 1`
        ));
        return NextResponse.json({ groups: groups.rows });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
