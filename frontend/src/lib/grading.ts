import type { QuestionRubric } from './types';

/**
 * Reference SQL used to grade one question.
 * model_queries wins when it has a non-blank statement; otherwise model_sql.
 * Blank entries are dropped, but the remaining text is not rewritten.
 */
export function referenceQueries(modelQueries: unknown, modelSql: unknown): string[] {
    if (Array.isArray(modelQueries)) {
        const kept = modelQueries
            .map((item) => String(item ?? ''))
            .filter((item) => item.trim().length > 0);
        if (kept.length) return kept;
    }
    const sql = String(modelSql ?? '');
    return sql.trim() ? [sql] : [];
}

export interface ServerQuestionRef {
    modelSql?: string | null;
    modelQueries?: string[] | null;
    initSql?: string | null;
    useDefaultGrading?: boolean | null;
    gradingOptions?: Record<string, unknown> | null;
}

/** Numeric grader fields. Defaults match /api/grade-submission. */
export interface GraderOptionFields {
    syntax: number;
    semantics: number;
    results: number;
    prop_order: number;
    edit_dist: number;
    tree_dist: number;
    check_order: number;
    auto_db: number;
    num_db: number;
    dbname: string;
    use_postgresql: boolean;
}

function toInt(value: unknown, fallback: number): number {
    const n = parseInt(String(value ?? '').trim(), 10);
    return Number.isFinite(n) ? n : fallback;
}

export function gradingFieldsForQuestion(question: ServerQuestionRef): GraderOptionFields {
    const useDefault = question.useDefaultGrading !== false;
    const raw = (!useDefault && question.gradingOptions && typeof question.gradingOptions === 'object')
        ? question.gradingOptions
        : {};
    const merged: Record<string, unknown> = {
        syntaxSensitivity: '3',
        semanticsSensitivity: '8',
        resultsSensitivity: '3',
        evaluationPriority: '5',
        textEditDistance: '4',
        treeEditDistance: '4',
        checkOrder: false,
        autoDB: false,
        numberOfDBs: '0',
        dbName: '',
        use_postgresql: true,
        ...raw,
    };
    return {
        syntax: toInt(merged.syntaxSensitivity, 3),
        semantics: toInt(merged.semanticsSensitivity, 8),
        results: toInt(merged.resultsSensitivity, 3),
        prop_order: toInt(merged.evaluationPriority, 5),
        edit_dist: toInt(merged.textEditDistance, 4),
        tree_dist: toInt(merged.treeEditDistance, 4),
        check_order: merged.checkOrder ? 1 : 0,
        auto_db: merged.autoDB ? 1 : 0,
        num_db: toInt(merged.numberOfDBs, 0),
        dbname: merged.dbName != null && String(merged.dbName).length ? String(merged.dbName) : '',
        use_postgresql: !!merged.use_postgresql,
    };
}

/**
 * Body a student is allowed to send for a mid-test grade.
 * Reference SQL, init SQL, and grading options are ignored even if present.
 */
export function studentGradeInput(body: Record<string, unknown> | null | undefined): { questionId: string; sql: string; attempt: number } {
    const src = body || {};
    const questionId = typeof src.questionId === 'string' ? src.questionId : '';
    const sql = typeof src.sql === 'string' ? src.sql : '';
    const n = Number(src.attempt);
    const attempt = Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
    return { questionId, sql, attempt };
}

/** Grader payload built only from the database row. Client reference fields are not an input. */
export function studentGraderPayload(args: {
    studentLabel: string;
    attempt: number;
    sql: string;
    question: ServerQuestionRef;
}): Record<string, unknown> {
    const initSql = args.question.initSql == null ? '' : String(args.question.initSql);
    const attempt = Number.isFinite(args.attempt) && args.attempt > 0 ? Math.floor(args.attempt) : 1;
    return {
        sql_data: initSql,
        sql_create_data: initSql,
        queries: [[encodeURIComponent(args.studentLabel || 'student'), attempt, '1', args.sql]],
        model_queries: referenceQueries(args.question.modelQueries, args.question.modelSql),
        ...gradingFieldsForQuestion(args.question),
    };
}

export const STUDENT_HIDDEN_QUESTION_FIELDS = ['modelSql', 'modelQueries', 'initSql', 'gradingOptions'] as const;

function asMatrix(value: unknown): ResultMatrix {
    if (!Array.isArray(value)) return [];
    return value
        .filter((row) => Array.isArray(row))
        .slice(0, 40)
        .map((row) => (row as unknown[]).slice(0, 12).map((cell) => String(cell ?? '')));
}

/** Student question GET must not include the reference solution or init SQL. */
export function redactQuestionForStudent<T extends Record<string, unknown>>(row: T): T {
    const copy = { ...row };
    for (const key of STUDENT_HIDDEN_QUESTION_FIELDS) delete copy[key];
    return copy;
}

export function graderErrorMessage(status: number, body: string): string {
    const text = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!text) return `Grader error (${status})`;
    return `Grader error (${status}): ${text}`;
}

/** Needs-review rows should keep a message the review screen can show. */
export function feedbackForFailedGrade(existing: string[], errorMessage: string): string[] {
    if (existing.some((line) => String(line).trim())) return existing;
    const msg = String(errorMessage || '').trim() || 'Auto-grading failed';
    return [msg];
}

export type ResultMatrix = string[][];

export interface ParsedGrade {
    grade: number | null;
    feedback: string[];
    rubric: QuestionRubric | null;
    studentOutput: ResultMatrix;
    modelOutput: ResultMatrix;
    studentType: string;
    modelType: string;
}

function parseNum(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
        const match = value.match(/-?\d+(?:\.\d+)?/);
        return match ? Number(match[0]) : NaN;
    }
    return NaN;
}

function rubricFrom(obj: Record<string, unknown>): QuestionRubric | null {
    const raw = (obj.Rubric ?? obj.rubric) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const rr = raw as Record<string, unknown>;
    const syntax = typeof rr.syntax === 'number' ? rr.syntax : null;
    const semantics = typeof rr.semantics === 'number' ? rr.semantics : null;
    const results = typeof rr.results === 'number' ? rr.results : null;
    const absent: { syntax?: boolean; semantics?: boolean; results?: boolean } = {};
    if (syntax === null) absent.syntax = true;
    if (semantics === null) absent.semantics = true;
    if (results === null) absent.results = true;
    return { syntax, semantics, results, absent };
}

function feedbackFrom(value: unknown): string[] {
    if (Array.isArray(value)) return value.map((item) => String(item)).filter((item) => item.trim());
    return String(value ?? '').split(/;|\n/).filter((item) => item.trim());
}

/** Read the C++ grader's JSON (an array of result objects, or one object). */
export function parseGraderPayload(data: unknown): ParsedGrade {
    const source = Array.isArray(data) ? (data[0] as unknown) : data;
    if (!source || typeof source !== 'object') return { grade: null, feedback: [], rubric: null, studentOutput: [], modelOutput: [], studentType: '', modelType: '' };
    const row = source as Record<string, unknown>;
    const candidates = [row.Score, row.score, row.Grade, row.grade, row.finalScore, row.final_score];
    const grade = candidates.map(parseNum).find((n) => Number.isFinite(n));
    const raw = row.Feedback ?? row.feedback ?? '';
    return {
        grade: typeof grade === 'number' ? grade : null,
        feedback: feedbackFrom(raw),
        rubric: rubricFrom(row),
        studentOutput: asMatrix(row.StudentOutput ?? row.studentOutput),
        modelOutput: asMatrix(row.ModelOutput ?? row.modelOutput),
        studentType: String(row.StudentType ?? row.studentType ?? ''),
        modelType: String(row.ModelType ?? row.modelType ?? ''),
    };
}

export interface SavedQuestionAnswer {
    id: string;
    sql?: string | null;
    grade?: number | null;
    feedback?: unknown;
    rubric?: QuestionRubric | null;
    status?: string | null;
    attempt?: number | null;
    createdAt?: string | null;
    manual?: boolean;
    submissionId?: string;
    assignmentId?: string;
    questionId?: string;
    student?: string;
}

interface ReviewAttemptLike {
    id: string;
    sql?: string | null;
    grade?: number | null;
    feedback?: unknown;
    rubric?: QuestionRubric | null;
    attempt?: number | null;
}

function asFeedback(value: unknown): string[] {
    if (Array.isArray(value)) return value.map((item) => String(item));
    if (typeof value === 'string' && value.trim()) return [value];
    return [];
}

function sameFeedback(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((item, index) => item === b[index]);
}

function finiteGrade(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

/**
 * Review screens list attempt history. Final submit and instructor autograde
 * store the answer on question_submissions and do not create a mid-test attempt.
 * Show that saved answer so SQL, score, and feedback are visible anyway.
 */
export function attemptsForReview<T extends ReviewAttemptLike>(history: T[], saved: SavedQuestionAnswer | null | undefined): T[] {
    const ordered = [...history].sort((a, b) => (Number(a.attempt) || 0) - (Number(b.attempt) || 0));
    if (!saved) return ordered;
    const sql = String(saved.sql ?? '');
    const feedback = asFeedback(saved.feedback);
    const grade = finiteGrade(saved.grade);
    const hasAnswer = sql.trim().length > 0 || grade !== null || feedback.some((line) => line.trim());
    if (!hasAnswer) return ordered;
    const latest = ordered[ordered.length - 1];
    if (latest) {
        const latestSql = String(latest.sql ?? '');
        const latestGrade = finiteGrade(latest.grade);
        if (latestSql === sql && latestGrade === grade && sameFeedback(asFeedback(latest.feedback), feedback)) {
            return ordered;
        }
    }
    const previousAttempt = ordered.reduce((max, row) => Math.max(max, Number(row.attempt) || 0), 0);
    const savedAttempt = Number(saved.attempt) || 0;
    const snapshot = {
        id: `saved-${saved.id}`,
        questionSubmissionId: saved.id,
        submissionId: saved.submissionId || '',
        assignmentId: saved.assignmentId || '',
        questionId: saved.questionId || '',
        student: saved.student || '',
        sql,
        grade,
        status: saved.status || 'Auto-graded',
        rubric: saved.rubric ?? null,
        feedback,
        attempt: previousAttempt > 0 ? previousAttempt + 1 : Math.max(savedAttempt, 1),
        manual: !!saved.manual,
        createdAt: saved.createdAt || '',
    };
    return [...ordered, snapshot as unknown as T];
}
