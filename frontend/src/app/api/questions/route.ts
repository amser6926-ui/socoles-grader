import { NextRequest, NextResponse } from 'next/server';
import { query, initSchema, withCourseContext, withInstructorContext } from '@/lib/db';
import type { Question, QuestionDetail, NewQuestionPayload } from '@/lib/types';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { activeStudentIdentity } from '@/lib/rosterAccess';
import { isKnownTopic, normalizeTopic } from '@/lib/questionTopics';
import { cleanColumnSpec } from '@/lib/columnSpec';

// Ensure schema exists on first access
let initialized = false;
async function ensureInit() {
    if (!initialized) {
        await initSchema();
        initialized = true;
    }
}

export async function GET(req: NextRequest) {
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
            const identity = await run(() => activeStudentIdentity(payload));
            if (!identity) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
            const { rows } = await run(() => query<Question>(`
            SELECT q.id, q.title, q.difficulty, q.status, q.topic,
                   COALESCE(stats.solved, 0)::int AS attempts,
                   q.max_points as "maxPoints"
              FROM questions q
              LEFT JOIN LATERAL (
                    SELECT COUNT(DISTINCT qs.student) AS solved
                      FROM question_submissions qs
                     WHERE qs.question_id = q.id
                       AND qs.owner_id = current_setting('app.current_instructor')::uuid
                       AND qs.course_id = current_setting('app.current_course', true)::uuid
                       AND qs.grade IS NOT NULL
                       AND ((q.max_points > 0 AND qs.grade >= q.max_points * 0.999) OR qs.status = 'Auto-graded')
              ) stats ON true
             WHERE q.owner_id = current_setting('app.current_instructor')::uuid
               AND q.course_id = current_setting('app.current_course', true)::uuid
               AND (
                    EXISTS (
                        SELECT 1 FROM assignment_questions aq
                        JOIN assignments a ON a.id = aq.assignment_id
                        WHERE aq.question_id = q.id AND a.draw_count IS NULL
                          AND a.owner_id = current_setting('app.current_instructor')::uuid
                          AND a.course_id = current_setting('app.current_course', true)::uuid
                    )
                    OR EXISTS (
                        SELECT 1 FROM assignment_draws d
                        WHERE d.student = ANY($1::text[]) AND q.id = ANY(d.question_ids)
                          AND d.owner_id = current_setting('app.current_instructor')::uuid
                          AND d.course_id = current_setting('app.current_course', true)::uuid
                    )
               )
             ORDER BY q.created_at DESC
             LIMIT 500`, [identity.keys]));
            return NextResponse.json(rows);
        }
        // Attempts derived metric restricted to this instructor's data.
        const { rows } = await run(() => query<Question>(`
            SELECT q.id,
                         q.title,
                         q.difficulty,
                         q.status,
                         q.topic,
                         COALESCE(stats.solved, 0)::int AS attempts,
                         q.max_points as "maxPoints",
                         q.model_queries as "modelQueries",
                         q.init_sql as "initSql",
                         q.use_default_grading as "useDefaultGrading",
                         q.grading_options as "gradingOptions"
                                FROM questions q
                LEFT JOIN LATERAL (
                        SELECT COUNT(DISTINCT qs.student) AS solved
                        FROM question_submissions qs
                        WHERE qs.question_id = q.id
                            AND qs.owner_id = current_setting('app.current_instructor')::uuid
                                                        AND qs.course_id = current_setting('app.current_course', true)::uuid
                            AND qs.grade IS NOT NULL
                            AND ((q.max_points > 0 AND qs.grade >= q.max_points * 0.999) OR qs.status = 'Auto-graded')
                ) stats ON true
                         WHERE q.owner_id = current_setting('app.current_instructor')::uuid
                             AND q.course_id = current_setting('app.current_course', true)::uuid
             ORDER BY q.created_at DESC
             LIMIT 500`));
        return NextResponse.json(rows);
    } catch (e) {
        console.error('[questions.GET] error', e);
        return NextResponse.json({ error: (e as Error).message || 'failed', stack: process.env.NODE_ENV !== 'production' ? String((e as Error).stack || '') : undefined }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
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
        const body: NewQuestionPayload & { publish?: boolean; modelQueries?: string[]; id?: string; initSql?: string; useDefaultGrading?: boolean; gradingOptions?: unknown; topic?: string | null } = await req.json();
        const { title, difficulty, maxPoints, dataset, prompt, modelSql, hints, publish, modelQueries, initSql, useDefaultGrading, gradingOptions, topic } = body;
        const columnSpec = cleanColumnSpec((body as { columnSpec?: unknown }).columnSpec);
        if (!title) return NextResponse.json({ error: 'Title required' }, { status: 400 });
        if (!isKnownTopic(topic)) return NextResponse.json({ error: 'invalid topic' }, { status: 400 });
        const status = publish ? 'Published' : 'Draft';
        const { rows } = await run(() => query<QuestionDetail>(
            `INSERT INTO questions (title, difficulty, status, max_points, dataset, prompt, model_sql, hints, model_queries, init_sql, use_default_grading, grading_options, topic, column_spec, owner_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,current_setting('app.current_instructor')::uuid)
             RETURNING id, title, difficulty, status, topic, 0 as attempts, max_points as "maxPoints", init_sql as "initSql"`,
            [title, difficulty || 'Beginner', status, maxPoints || 0, dataset || 'Default', prompt || '', modelSql || '', hints || '', Array.isArray(modelQueries) ? modelQueries : [], initSql || '', useDefaultGrading !== false, gradingOptions ? JSON.stringify(gradingOptions) : null, normalizeTopic(topic), columnSpec ? JSON.stringify(columnSpec) : null]
        ));
        return NextResponse.json(rows[0]);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

// update an existing question
export async function PATCH(req: NextRequest) {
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
        const body: Partial<NewQuestionPayload> & { id?: string; publish?: boolean; modelQueries?: string[]; initSql?: string; useDefaultGrading?: boolean; gradingOptions?: unknown; topic?: string | null } = await req.json();
        const { id, title, difficulty, maxPoints, dataset, prompt, modelSql, hints, publish, modelQueries, initSql, useDefaultGrading, gradingOptions, topic } = body || {};
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        if (!title) return NextResponse.json({ error: 'title required' }, { status: 400 });
        const hasTopic = !!body && Object.prototype.hasOwnProperty.call(body, 'topic');
        const hasSpec = !!body && Object.prototype.hasOwnProperty.call(body, 'columnSpec');
        const columnSpec = cleanColumnSpec((body as { columnSpec?: unknown }).columnSpec);
        if (hasTopic && !isKnownTopic(topic)) return NextResponse.json({ error: 'invalid topic' }, { status: 400 });
        const status = publish ? 'Published' : 'Draft';
        const { rows } = await run(() => query<QuestionDetail>(`UPDATE questions SET title=$2, difficulty=$3, status=$4, max_points=$5, dataset=$6, prompt=$7, model_sql=$8, hints=$9, model_queries=$10, init_sql=$11, use_default_grading=$12, grading_options=$13, topic=CASE WHEN $15::boolean THEN $14 ELSE topic END, column_spec=CASE WHEN $17::boolean THEN $16::jsonb ELSE column_spec END, updated_at=now()
                        WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid RETURNING id, title, difficulty, status, topic,
                            (SELECT COUNT(DISTINCT qs.student)::int FROM question_submissions qs WHERE qs.question_id = $1 AND qs.owner_id = current_setting('app.current_instructor')::uuid AND qs.course_id = current_setting('app.current_course', true)::uuid AND qs.grade IS NOT NULL AND ((questions.max_points > 0 AND qs.grade >= questions.max_points * 0.999) OR qs.status='Auto-graded')) as attempts,
                                                max_points as "maxPoints", init_sql as "initSql"`, [id, title, difficulty || 'Beginner', status, maxPoints || 0, dataset || 'Default', prompt || '', modelSql || '', hints || '', Array.isArray(modelQueries) ? modelQueries : [], initSql || '', useDefaultGrading !== false, gradingOptions ? JSON.stringify(gradingOptions) : null, normalizeTopic(topic), hasTopic, columnSpec ? JSON.stringify(columnSpec) : null, hasSpec]));
        if (!rows.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json(rows[0]);
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}

// DELETE a question by id (querystring or body), scoped to current instructor
export async function DELETE(req: NextRequest) {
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
        const url = new URL(req.url);
        let id = url.searchParams.get('id');
        if (!id) {
            try {
                const body = await req.json() as unknown;
                if (typeof body === 'object' && body && 'id' in body) id = String((body as { id?: unknown }).id);
            } catch { /* ignore */ }
        }
        if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
        await run(() => query(`DELETE FROM questions WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid AND course_id = current_setting('app.current_course', true)::uuid`, [id]));
        return NextResponse.json({ ok: true });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}
