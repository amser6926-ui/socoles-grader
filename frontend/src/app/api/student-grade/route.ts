import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { studentMayUseQuestion } from '@/lib/drawAccess';
import { activeStudentIdentity } from '@/lib/rosterAccess';
import {
    graderErrorMessage,
    parseGraderPayload,
    referenceQueries,
    studentGradeInput,
    studentGraderPayload,
    type ParsedGrade,
    type ServerQuestionRef,
} from '@/lib/grading';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

// POST /api/student-grade { questionId, sql, attempt? }
// Loads model SQL, init SQL, and grading options from the database.
// The client cannot supply them, and the response never includes them.
export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const body = await req.json().catch(() => null);
        const input = studentGradeInput(body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {});
        if (!input.questionId) return NextResponse.json({ error: 'questionId required' }, { status: 400 });
        if (!input.sql.trim()) return NextResponse.json({ error: 'No answer provided' }, { status: 400 });

        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const run = <T>(fn: () => Promise<T>) => courseId
            ? withCourseContext(instructorId, courseId, fn)
            : withInstructorContext(instructorId, fn);

        return await run(async () => {
            let studentLabel = String(payload.email || payload.name || 'student');
            if (payload.role === 'student') {
                const identity = await activeStudentIdentity(payload);
                if (!identity) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
                const allowed = await studentMayUseQuestion(identity.keys, input.questionId);
                if (!allowed) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
                studentLabel = identity.personalNumber || identity.name || studentLabel;
            }
            const { rows } = await query<ServerQuestionRef>(
                `SELECT q.model_sql as "modelSql", q.model_queries as "modelQueries", q.init_sql as "initSql",
                        q.use_default_grading as "useDefaultGrading", q.grading_options as "gradingOptions"
                 FROM questions q
                 WHERE q.id=$1 AND q.owner_id = current_setting('app.current_instructor')::uuid
                 LIMIT 1`,
                [input.questionId]
            );
            if (!rows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
            const question = rows[0];
            if (!referenceQueries(question.modelQueries, question.modelSql).length) {
                return NextResponse.json({ error: 'This question has no model query.' }, { status: 422 });
            }
            const graderBody = studentGraderPayload({
                studentLabel,
                attempt: input.attempt,
                sql: input.sql,
                question,
            });
            const base = process.env.SOCOLES_INTERNAL_API_URL || process.env.NEXT_PUBLIC_SOCOLES_API_URL || 'http://localhost:5000';
            const path = process.env.NEXT_PUBLIC_SOCOLES_GRADE_PATH || '/grade-queries';
            let resp: Response;
            try {
                resp = await fetchWithTimeout(`${base}${path}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(graderBody),
                }, 25000);
            } catch {
                return NextResponse.json({ error: 'Autograder unavailable or timed out.' }, { status: 503 });
            }
            if (!resp.ok) {
                const text = await resp.text().catch(() => '');
                return NextResponse.json({ error: graderErrorMessage(resp.status, text) }, { status: 502 });
            }
            let parsed: ParsedGrade = { grade: null, feedback: [], rubric: null, studentOutput: [], modelOutput: [], studentType: '', modelType: '' };
            try {
                parsed = parseGraderPayload(await resp.json());
            } catch { /* keep the empty result */ }
            if (parsed.grade === null) {
                return NextResponse.json({ error: 'The grader returned no score.' }, { status: 502 });
            }
            return NextResponse.json({
                grade: parsed.grade,
                feedback: parsed.feedback,
                rubric: parsed.rubric,
                resultView: {
                    studentOutput: parsed.studentOutput,
                    modelOutput: parsed.modelOutput,
                    studentType: parsed.studentType,
                    modelType: parsed.modelType,
                },
            });
        });
    } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'failed';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
