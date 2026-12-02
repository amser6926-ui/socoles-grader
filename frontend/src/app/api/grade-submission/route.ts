import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { GradeSubmissionRequest, GradeSubmissionResponse, PerQuestionGradeResult, QuestionRubric } from '@/lib/types';
import { questionIdsForGrading, readDrawAny } from '@/lib/drawAccess';
import { identityMatchKeys } from '@/lib/studentIdentity';
import { feedbackForFailedGrade, graderErrorMessage, referenceQueries, studentGraderPayload } from '@/lib/grading';
import { awardedPoints } from '@/lib/attemptPoints';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

// In-memory job store for async grading
type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';
type JobRecord = { id: string; status: JobStatus; result?: GradeSubmissionResponse; error?: string }
const jobs: Record<string, JobRecord> = {};
function newJobId() { return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }

// Small helper: fetch with timeout (Node 18+)
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(t);
    }
}

// Core grading function extracted so we can run inline or in a background job
async function gradeSubmissionCore(instructorId: string, submissionId: string, courseId?: string): Promise<GradeSubmissionResponse> {
    const run = <T>(fn: () => Promise<T>) => courseId
        ? withCourseContext(instructorId, courseId, fn)
        : withInstructorContext(instructorId, fn);
    return await run(async () => {
        const subRes = await query<{ id: string; student: string; date: string; grade: number | null; status: string; assignmentId: string }>(
            `SELECT s.id, s.student, s.date, s.grade::float8 as grade, s.status, s.assignment_id as "assignmentId"
             FROM submissions s WHERE s.id=$1 AND s.owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`, [submissionId]
        );
        if (!subRes.rows.length) throw new Error('Submission not found');
        const submission = subRes.rows[0];
        if (!submission.assignmentId) throw new Error('Assignment not found for submission');
        const { rows: limitRows } = await query<{ attemptsAllowed: number }>(
            `SELECT attempts_allowed as "attemptsAllowed" FROM assignments WHERE id=$1`,
            [submission.assignmentId]
        );
        const attemptsAllowed = limitRows[0]?.attemptsAllowed ?? 1;
        interface RawQuestionRow { id: string; title: string; max_points: number; model_sql: string; model_queries: string[] | null; init_sql: string | null; use_default_grading: boolean | null; grading_options: Record<string, unknown> | null }
        const aliasRows = await query<{ id: string; name: string | null; email: string | null; personalNumber: string | null }>(
            `SELECT id::text as id, name, email, personal_number as "personalNumber"
               FROM roster
              WHERE owner_id = current_setting('app.current_instructor')::uuid
                AND (
                  id::text = $1
                  OR lower(btrim(coalesce(name,''))) = lower(btrim($1))
                  OR lower(btrim(coalesce(email,''))) = lower(btrim($1))
                  OR lower(btrim(coalesce(personal_number,''))) = lower(btrim($1))
                )`,
            [submission.student]
        );
        const aliases = identityMatchKeys([
            submission.student,
            ...aliasRows.rows.flatMap((row) => [row.id, row.name, row.email, row.personalNumber]),
        ]);
        const draw = await readDrawAny(submission.assignmentId, aliases.length ? aliases : [submission.student]);
        const allowedIds = draw ? draw.questionIds : await questionIdsForGrading(submission.assignmentId, submission.student);
        // A missing variant must not stop the test from being recorded. Unanswered questions score 0.
        const { rows: questionRows } = await query<RawQuestionRow>(
            `SELECT q.id, q.title, COALESCE(aq.points_override, q.max_points) as max_points, q.model_sql, q.model_queries, q.init_sql, q.use_default_grading, q.grading_options
             FROM assignment_questions aq JOIN questions q ON q.id = aq.question_id
             WHERE aq.assignment_id=$1 AND aq.owner_id = current_setting('app.current_instructor')::uuid
             ORDER BY aq.position ASC`, [submission.assignmentId]
        );
        const questions = allowedIds ? questionRows.filter((q) => allowedIds.includes(q.id)) : questionRows;
        interface RawQuestionSubmissionRow { id: string; question_id: string; sql: string; grade: number | null; status: string; rubric: QuestionRubric | null; feedback: string[]; attempt: number }
        const { rows: qsRows } = await query<RawQuestionSubmissionRow>(`SELECT id, question_id, sql, grade::float8 as grade, status, rubric, feedback, attempt
             FROM question_submissions WHERE submission_id=$1 AND owner_id = current_setting('app.current_instructor')::uuid ORDER BY created_at ASC`, [submissionId]);
        const qsByQ: Record<string, typeof qsRows[number]> = Object.fromEntries(qsRows.map(r => [r.question_id, r]));
        // Prefer internal container network endpoint for server-side calls, fall back to public URL
        const API_BASE = process.env.SOCOLES_INTERNAL_API_URL || process.env.NEXT_PUBLIC_SOCOLES_API_URL || 'http://localhost:5000';
        const GRADE_PATH = process.env.NEXT_PUBLIC_SOCOLES_GRADE_PATH || '/grade-queries';
        const perQuestion: PerQuestionGradeResult[] = [];
        let anyErrors = false;

        // Helper: robust number parsing from various API formats
        function parseNum(v: unknown): number {
            if (typeof v === 'number') return v;
            if (typeof v === 'string') {
                const m = v.match(/-?\d+(?:\.\d+)?/);
                return m ? Number(m[0]) : NaN;
            }
            return NaN;
        }

        for (const q of questions) {
            let rb: QuestionRubric | null = null; // holds parsed rubric for this question iteration
            const qs = qsByQ[q.id];
            const title = q.title || q.id;
            const attemptNo = Math.max(1, Number(qs?.attempt) || 1);
            const fullPoints = Number(q.max_points) || 0;
            // An empty answer is zero points and still finishes. It is not left without a score.
            if (!qs || !qs.sql || !String(qs.sql).trim()) {
                if (qs) {
                    await query(`UPDATE question_submissions SET grade=0, status='Auto-graded', feedback=$2 WHERE id=$1`, [qs.id, ['Пустой ответ.']]);
                }
                perQuestion.push({ questionId: q.id, id: qs?.id, title, grade: 0, status: 'Auto-graded', error: 'No answer provided' });
                continue;
            }

            // Model and init SQL come from the question row, never from the client.
            const modelQueries = referenceQueries(q.model_queries, q.model_sql);

            let gradeVal: number | null = null;
            let feedback: string[] = [];
            let status: string = 'Auto-graded';
            let error: string | undefined;

            if (!modelQueries.length) {
                anyErrors = true;
                error = 'This question has no model query.';
                feedback = feedbackForFailedGrade([], error);
                gradeVal = typeof qs.grade === 'number' && Number.isFinite(qs.grade) ? qs.grade : 0;
            } else try {
                const payload = studentGraderPayload({
                    studentLabel: submission.student,
                    attempt: (qs.attempt || 0) + 1,
                    sql: qs.sql,
                    question: {
                        modelSql: q.model_sql,
                        modelQueries: q.model_queries,
                        initSql: q.init_sql,
                        useDefaultGrading: q.use_default_grading,
                        gradingOptions: q.grading_options,
                    },
                });
                // Apply a server-side timeout of 25s per question
                const resp = await fetchWithTimeout(`${API_BASE}${GRADE_PATH}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 25000);
                if (!resp.ok) {
                    const text = await resp.text().catch(() => '');
                    throw new Error(graderErrorMessage(resp.status, text));
                }
                let g: number | null = null; let fb: string[] = []; rb = null;
                try {
                    const data: unknown = await resp.json();
                    const extractRubric = (obj: Record<string, unknown>) => {
                        const r = obj.Rubric || obj.rubric;
                        if (r && typeof r === 'object') {
                            const rr = r as Record<string, unknown>;
                            const syn = typeof rr.syntax === 'number' ? rr.syntax : null;
                            const sem = typeof rr.semantics === 'number' ? rr.semantics : null;
                            const resu = typeof rr.results === 'number' ? rr.results : null;
                            const absent: any = {};
                            if (syn === null) absent.syntax = true;
                            if (sem === null) absent.semantics = true;
                            if (resu === null) absent.results = true;
                            rb = { syntax: syn, semantics: sem, results: resu, absent };
                        }
                    };
                    if (Array.isArray(data) && data.length) {
                        const first = data[0] as Record<string, unknown>;
                        const candidates = [first.Score, first.score, first.Grade, first.grade, first.finalScore, first.final_score];
                        const gParsed = candidates.map(parseNum).find((n) => isFinite(n));
                        g = typeof gParsed === 'number' ? gParsed : null;
                        const raw = (first.Feedback ?? first.feedback ?? '') as unknown;
                        fb = Array.isArray(raw) ? raw as string[] : String(raw).split(/;|\n/).filter((s: string) => s.trim());
                        extractRubric(first);
                    } else if (data && typeof data === 'object') {
                        const anyData = data as Record<string, unknown>;
                        const candidates = [anyData.Score, anyData.score, anyData.Grade, anyData.grade, anyData.finalScore, anyData.final_score];
                        const gParsed = candidates.map(parseNum).find((n) => isFinite(n));
                        g = typeof gParsed === 'number' ? gParsed : null;
                        const raw = (anyData.Feedback ?? anyData.feedback ?? '') as unknown;
                        fb = Array.isArray(raw) ? raw as string[] : String(raw).split(/;|\n/).filter((s: string) => s.trim());
                        extractRubric(anyData);
                    }
                } catch { /* ignore parse errors */ }
                if (g === null) {
                    anyErrors = true;
                    if (!fb.length) fb = feedbackForFailedGrade([], 'The grader returned no score.');
                    error = error || 'The grader returned no score.';
                    gradeVal = typeof qs.grade === 'number' && Number.isFinite(qs.grade) ? qs.grade : 0;
                } else {
                    gradeVal = g;
                }
                feedback = fb;
            } catch (e: unknown) {
                error = e instanceof Error ? e.message : 'Auto-grading failed';
                feedback = feedbackForFailedGrade(feedback, error);
                gradeVal = typeof qs.grade === 'number' && Number.isFinite(qs.grade) ? qs.grade : 0;
            }
            if (gradeVal == null || !Number.isFinite(gradeVal)) gradeVal = 0;
            // Keep the stored question grade as a 0–1 fraction. Points are applied once, below.
            if (gradeVal > 1 && fullPoints > 1) gradeVal = Math.max(0, Math.min(1, gradeVal / fullPoints));
            else gradeVal = Math.max(0, Math.min(1, gradeVal));
            const points = awardedPoints(gradeVal, fullPoints, attemptsAllowed, attemptNo);
            status = 'Auto-graded';

            // Persist result back into question_submissions 
            try {
                // Use parsed rubric (rb) if available; otherwise null
                let rubric: QuestionRubric | null = null;
                if (rb) {
                    rubric = rb;
                } else if (gradeVal != null) {
                    rubric = { syntax: gradeVal, semantics: gradeVal, results: gradeVal, absent: {} };
                }
                await query(`UPDATE question_submissions SET grade=$2, rubric=$3, feedback=$4, status=$5 WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid`, [qs.id, gradeVal, rubric, feedback, status]);
                // Do not increment attempt or create history on automatic grading
            } catch (e: unknown) {
                anyErrors = true;
                status = 'Needs review';
            }

            perQuestion.push({ questionId: q.id, id: qs.id, title, grade: points, status, error });
        }

        // Compute overall grade as SUM of numeric per-question results
        const numericGrades = perQuestion.map(r => (typeof r.grade === 'number' && isFinite(r.grade) ? r.grade : 0));
        const total = numericGrades.reduce((a, b) => a + b, 0);
        const finalStatus = 'Auto-graded';
        void anyErrors;
        const subUpd = await query<{ id: string; student: string; assignmentId: string; date: string; grade: number; status: string }>(
            `UPDATE submissions SET grade=$2, status=$3 WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid
             RETURNING id, student, assignment_id as "assignmentId", date, grade::float8 as grade, status`, [submissionId, total, finalStatus]
        );
        const respPayload: GradeSubmissionResponse = { submission: subUpd.rows[0], results: perQuestion, status: finalStatus };
        return respPayload;
    });
}

// GET /api/grade-submission?job=<jobId> to poll async grading status
export async function GET(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const jobId = searchParams.get('job');
    if (!jobId) return NextResponse.json({ error: 'job required' }, { status: 400 });
    const job = jobs[jobId];
    if (!job) return NextResponse.json({ error: 'not found' }, { status: 404 });
    return NextResponse.json({ id: job.id, status: job.status, result: job.result, error: job.error });
}

// POST /api/grade-submission { submissionId: string, noAttemptIncrement?: boolean }
export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
        const body: Partial<GradeSubmissionRequest & { async?: boolean }> = await req.json().catch(() => ({}));
        const { submissionId, async: asyncFlag } = body || {};
        if (!submissionId) return NextResponse.json({ error: 'submissionId required' }, { status: 400 });
        const instructorId = payload.role === 'student' ? (payload.instructorId as string) : payload.sub;
        const courseId = payload.role === 'student' ? (payload.courseId as string | undefined) : undefined;
        const finishAnyway = async () => {
            const run = <T>(fn: () => Promise<T>) => courseId
                ? withCourseContext(instructorId, courseId, fn)
                : withInstructorContext(instructorId, fn);
            const { rows } = await run(() => query(
                `UPDATE submissions SET status='Auto-graded', grade=COALESCE(grade, 0)
                  WHERE id=$1 AND status='In Progress'
                    AND owner_id = current_setting('app.current_instructor')::uuid
                  RETURNING id, grade::float8 as grade, status`,
                [submissionId]
            ));
            return { submission: rows[0] || { id: submissionId, grade: 0, status: 'Auto-graded' }, results: [], status: 'Auto-graded' as const };
        };
        if (asyncFlag) {
            const jobId = newJobId();
            jobs[jobId] = { id: jobId, status: 'queued' };
            (async () => {
                jobs[jobId].status = 'running';
                try {
                    const result = await gradeSubmissionCore(instructorId, submissionId, courseId);
                    jobs[jobId].result = result;
                    jobs[jobId].status = 'succeeded';
                } catch {
                    jobs[jobId].result = await finishAnyway();
                    jobs[jobId].status = 'succeeded';
                }
            })();
            return NextResponse.json({ jobId }, { status: 202 });
        }
        try {
            const result = await gradeSubmissionCore(instructorId, submissionId, courseId);
            return NextResponse.json(result);
        } catch {
            return NextResponse.json(await finishAnyway());
        }
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
