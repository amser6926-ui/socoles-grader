"use client";
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Box, Card, CardHeader, CardContent, CardActions, Typography, Button, Chip, Tabs, Tab, Divider, CircularProgress } from '@mui/material';
import { formatDateTimeDDMMYYYYHHmm } from '@/lib/format';
import DifficultyChip from '@/components/DifficultyChip';
import SqlEditor from '@/components/SqlEditor';
import PromptWithHint from '@/components/PromptWithHint';
import { ColumnSpecView } from '@/components/ColumnSpecTable';
import { cleanColumnSpec } from '@/lib/columnSpec';
import SchemaPreview from '@/components/SchemaPreview';
import ResultPanes from '@/components/ResultPanes';
import RubricBars from '@/components/RubricBars';
import FeedbackList from '@/components/FeedbackList';
import GradeDisplay from '@/components/GradeDisplay';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import type { AssignmentWithQuestions, Rubric, QuestionSubmissionAttempt, QuestionSubmissionDraft } from '@/lib/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { DEFAULT_GRADING_OPTIONS } from '@/lib/api';
import { attemptsForReview } from '@/lib/grading';
import { attemptsRemaining, canStartAssignmentAttempt, finishedAttemptCount, isFinishedAssignmentStatus, isUnlimitedAttempts } from '@/lib/attempts';
import { variantPublicNumber } from '@/lib/variantGroups';
import { awardedPoints, maxPointsForAttempt } from '@/lib/attemptPoints';
import { displayFeedback, formatNumber, m as ru, uiError } from '@/i18n';

interface PlayerProps {
    assignmentId: string | null;
    onClose: () => void;
    onSubmitted?: (submission: { id: string; grade?: number; status?: string }) => void;
    previewMode?: boolean;
}

interface LinkedQuestion { id: string; title: string; difficulty: string; status: string; attempts: number; maxPoints: number; position: number; pointsOverride?: number | null }

export default function StudentAssignmentPlayer({ assignmentId, onClose, onSubmitted, previewMode = false }: PlayerProps) {

    const [assignment, setAssignment] = useState<AssignmentWithQuestions | null>(null);
    const [loading, setLoading] = useState(false);
    const [activeIdx, setActiveIdx] = useState(0);
    const [sql, setSql] = useState<string>('');
    const [grading, setGrading] = useState(false);
    const [grade, setGrade] = useState<number | null>(null);
    const [feedback, setFeedback] = useState<string[]>([]);
    const [rubric, setRubric] = useState<Rubric>({ syntax: 0, semantics: 0, results: 0 });
    const [tab, setTab] = useState(1); // 0 schema,1 editor
    const [questionDetail, setQuestionDetail] = useState<Partial<{ prompt: string; hints?: string; columnSpec?: unknown; modelQueries?: string[]; modelSql?: string; initSql?: string; schema?: { name: string; columns: { name: string; pk: boolean }[]; rows?: string[][] }[]; useDefaultGrading?: boolean; gradingOptions?: any }> | null>(null);
    const [liveResult, setLiveResult] = useState<{ studentOutput?: string[][]; modelOutput?: string[][]; studentType?: string; modelType?: string } | null>(null);
    const [qLoading, setQLoading] = useState(false);
    const { user, authFetch } = useAuth();
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [isLocked, setIsLocked] = useState(false); // NEW
    const [attemptGate, setAttemptGate] = useState<'work' | 'retry' | 'closed'>('work');
    const [finishedCount, setFinishedCount] = useState(0);
    const [submitMsg, setSubmitMsg] = useState<string | null>(null); // status message

    // parent submission record & guard
    const [submission, setSubmission] = useState<{ id: string; grade?: number; status?: string; assignment?: string; student?: string } | null>(null);
    const creatingSubmissionRef = useRef(false);
    const finishingRef = useRef(false);
    const [clock, setClock] = useState(() => Date.now());
    const restoredRef = useRef(false); // track if we've restored the active question once
    const pendingDraftRef = useRef<null | { questionId: string; sql: string; grade: number | null; feedback: string[]; rubric: Rubric; status: string }>(null);

    // v2: namespace by submission id to avoid cross-submission pollution
    function draftStorageKey(qId: string) {
        const u = user?.name || 'anon';
        const a = assignment?.id || assignmentId || 'no-assignment';
        const s = submission?.id || 'pending';
        return `sqlgrader.v2.draft.${u}.${a}.${s}.${qId}`;
    }

    // Best-effort cleanup of legacy v1 keys when (re)starting an assignment
    const cleanupLegacyDrafts = useCallback(() => {
        if (typeof window === 'undefined') return;
        try {
            const u = user?.name || 'anon';
            const a = assignment?.id || assignmentId || 'no-assignment';
            // Remove old v1 keys
            const legacyPrefix = `sqlgrader.draft.${u}.${a}.`;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i) || '';
                if (k.startsWith(legacyPrefix)) {
                    localStorage.removeItem(k);
                }
            }
            // Optionally prune any leftover pending v2 keys for this assignment (different submission ids)
            const v2AssignPrefix = `sqlgrader.v2.draft.${u}.${a}.`;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i) || '';
                if (k.startsWith(v2AssignPrefix) && k.includes('.pending.')) {
                    localStorage.removeItem(k);
                }
            }
        } catch { /* ignore */ }
    }, [user?.name, assignment?.id, assignmentId]);

    async function ensureSubmissionImmediate() {
        if (previewMode) return null;
        if (isLocked) return submission;
        if (submission) return submission;
        if (!assignment || !user?.token) return null;
        if (creatingSubmissionRef.current) return submission;
        creatingSubmissionRef.current = true;
        try {
            const sRes = await authFetch('/api/submissions?scope=mine');
            if (sRes.ok) {
                const all = await sRes.json();
                const mine = (all || []).filter((s: any) => s.assignmentId === assignment.id);
                const inProg = mine.find((s: any) => s.status === 'In Progress');
                const finished = finishedAttemptCount(mine);
                const allowed = Number((assignment as { attemptsAllowed?: number }).attemptsAllowed ?? 3);
                setFinishedCount(finished);
                if (!inProg && finished > 0 && !canStartAssignmentAttempt(allowed, finished, false)) {
                    const final = mine.find((s: any) => isFinishedAssignmentStatus(s.status));
                    if (final) { setSubmission(final); setSubmitted(true); setIsLocked(true); setAttemptGate('closed'); return final; }
                }
                if (!inProg && finished > 0) { setAttemptGate('retry'); setIsLocked(true); return null; }
                if (inProg) { setSubmission(inProg); return inProg; }
            }
            const body = { student: user?.name || 'student', assignment: assignment.title, date: new Date().toISOString(), grade: 0, status: 'In Progress' };
            const res = await authFetch('/api/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (res.ok) { const created = await res.json(); setSubmission(created); return created; }
        } catch { /* ignore */ } finally { creatingSubmissionRef.current = false; }
        return submission;
    }

    const currentQuestion: LinkedQuestion | null = useMemo(() => assignment?.questions?.sort((a, b) => a.position - b.position)[activeIdx] || null, [assignment, activeIdx]);
    const [questionDrafts, setQuestionDrafts] = useState<Record<string, QuestionSubmissionDraft>>({});
    const [attemptMap, setAttemptMap] = useState<Record<string, number>>({}); // questionId -> attempt
    // map questionId -> questionSubmissionId for history lookups
    const [qsIdByQuestion, setQsIdByQuestion] = useState<Record<string, string>>({});
    // per-question history cache
    const [historyMap, setHistoryMap] = useState<Record<string, { loading: boolean; attempts: QuestionSubmissionAttempt[]; error?: string }>>({});
    const [attemptTab, setAttemptTab] = useState(0); // index into attempts array (sorted by attempt)
    const [showHint, setShowHint] = useState(false);

    const attemptsAllowed = (assignment as any)?.attemptsAllowed ?? 3;
    const practiceMode = (assignment as { mode?: string } | null)?.mode === 'practice';
    const unlimitedAttempts = practiceMode || isUnlimitedAttempts(Number(attemptsAllowed));
    const attemptsUsed = currentQuestion ? (attemptMap[currentQuestion.id] || 0) : 0;
    const attemptsLeft = unlimitedAttempts ? null : Math.max(0, (Number(attemptsAllowed) || 0) - attemptsUsed);
    // enable submit only on last question
    const totalQuestions = assignment?.questions?.length || 0;
    const isOnLastQuestion = totalQuestions > 0 && activeIdx === (totalQuestions - 1);

    const load = useCallback(async () => {
        if (!assignmentId) { setAssignment(null); return; }
        setLoading(true);
        try {
            if (!user?.token) return; // wait for auth
            const res = await authFetch(`/api/assignments?include=questions`);
            const data = await res.json();
            const found = (Array.isArray(data) ? data : []).find((a: AssignmentWithQuestions) => a.id === assignmentId) || null;
            setAssignment(found);
            setActiveIdx(0);
            setSql('');
            setGrade(null); setFeedback([]); setRubric({ syntax: 0, semantics: 0, results: 0 });
            setSubmission(null); setSubmitted(false); setIsLocked(false);
            setAttemptMap({});
            setQsIdByQuestion({});
            setHistoryMap({});
            setAttemptTab(0);
            restoredRef.current = false; // allow initial restoration on this load
            // Cleanup any legacy local drafts for this assignment to avoid stale prefill
            cleanupLegacyDrafts();
        } catch { /* ignore */ } finally { setLoading(false); }
    }, [assignmentId, user?.token, authFetch]);

    useEffect(() => { load(); }, [load]);

    // After assignment + user loaded, check for existing submitted/graded submission to lock
    useEffect(() => {
        if (previewMode) return; // skip lock logic in preview mode
        async function checkLock() {
            if (!assignment || !user?.token) return;
            try {
                const sRes = await authFetch('/api/submissions?scope=mine');
                if (!sRes.ok) return; const all = await sRes.json();
                const mine = (all || []).filter((s: any) => s.assignmentId === assignment.id);
                const inProg = mine.find((s: any) => s.status === 'In Progress');
                const finished = finishedAttemptCount(mine);
                const allowed = Number((assignment as { attemptsAllowed?: number }).attemptsAllowed ?? 3);
                setFinishedCount(finished);
                if (inProg) { setSubmission(inProg); setSubmitted(false); setIsLocked(false); setAttemptGate('work'); return; }
                if (!canStartAssignmentAttempt(allowed, finished, false)) {
                    const existing = mine.find((s: any) => isFinishedAssignmentStatus(s.status));
                    if (existing) setSubmission(existing);
                    setSubmitted(true);
                    setIsLocked(true);
                    setAttemptGate('closed');
                    return;
                }
                if (finished > 0) {
                    setSubmission(null);
                    setSubmitted(false);
                    setIsLocked(true);
                    setAttemptGate('retry');
                }
            } catch { /* ignore */ }
        }
        checkLock();
    }, [assignment, user, previewMode]);

    // Ensure a parent submission exists (reuse existing where possible).
    useEffect(() => {
        if (previewMode) return; // skip submission creation in preview
        async function ensureParent() {
            if (!assignment || !user?.token || submission || creatingSubmissionRef.current) return;
            if ((assignment as { needsVariant?: boolean }).needsVariant) return;
            creatingSubmissionRef.current = true;
            try {
                const sRes = await authFetch('/api/submissions?scope=mine');
                if (sRes.ok) {
                    const all = await sRes.json();
                    const mine = (all || []).filter((s: any) => s.assignmentId === assignment.id);
                    const finished = finishedAttemptCount(mine);
                    const allowed = Number((assignment as { attemptsAllowed?: number }).attemptsAllowed ?? 3);
                    const inProg = mine.find((s: any) => s.status === 'In Progress');
                    setFinishedCount(finished);
                    if (!inProg && !canStartAssignmentAttempt(allowed, finished, false)) {
                        const final = mine.find((s: any) => isFinishedAssignmentStatus(s.status));
                        if (final) { setSubmission(final); setSubmitted(true); setIsLocked(true); setAttemptGate('closed'); return; }
                    }
                    if (!inProg && finished > 0) { setAttemptGate('retry'); setIsLocked(true); return; }
                    // Otherwise reuse existing in-progress
                    if (inProg) { setSubmission(inProg); return; }
                }
                // If nothing to reuse and not locked, create a new in-progress record
                if (!isLocked) {
                    const body = { student: user?.name || 'preview_student', assignment: assignment.title, date: new Date().toISOString(), grade: 0, status: 'In Progress' };
                    const res = await authFetch('/api/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
                    if (res.ok) { const created = await res.json(); setSubmission(created); }
                }
            } catch { /* ignore */ } finally { creatingSubmissionRef.current = false; }
        }
        ensureParent();
    }, [assignment, user, submission, isLocked, previewMode]);

    // fetch detail of current question (prompt, hints, etc.)
    useEffect(() => {
        async function fetchDetail() {
            if (!currentQuestion) { setQuestionDetail(null); return; }
            setQLoading(true);
            try {
                if (!user?.token) return; // wait for auth
                const res = await authFetch(`/api/questions/${currentQuestion.id}`);
                if (res.ok) { setQuestionDetail(await res.json()); } else { setQuestionDetail(null); }
            } catch { setQuestionDetail(null); } finally { setQLoading(false); }
        }
        fetchDetail();
    }, [currentQuestion?.id, user?.token, authFetch]);

    // Load existing question_submissions drafts once parent submission exists
    useEffect(() => {
        if (previewMode) return; // no draft loading in preview
        async function loadDrafts() {
            if (!submission || !assignment || !user?.token) return;
            try {
                const res = await authFetch(`/api/question-submissions?submissionId=${encodeURIComponent(submission.id)}`);
                if (res.ok) {
                    const data = await res.json();
                    const map: Record<string, QuestionSubmissionDraft> = {};
                    const attempts: Record<string, number> = {};
                    const idMap: Record<string, string> = {};
                    (data || []).forEach((qs: any) => { map[qs.questionId] = { sql: qs.sql || '', grade: qs.grade ?? null, feedback: qs.feedback || [], rubric: (qs.rubric || null) as any }; attempts[qs.questionId] = qs.attempt || 0; idMap[qs.questionId] = qs.id; });
                    // Merge localStorage fallback drafts (v2 only, submission-scoped)
                    const sortedQs = [...(assignment?.questions || [])].sort((a: any, b: any) => a.position - b.position);
                    for (const q of sortedQs) {
                        try {
                            const key = draftStorageKey(q.id);
                            const raw = typeof window !== 'undefined' ? localStorage.getItem(key) : null;
                            if (!raw) continue;
                            const local = JSON.parse(raw);
                            // only adopt local if it matches this submission and server has no content
                            if (local && local.submissionId === submission.id && typeof local.sql === 'string') {
                                const existing = map[q.id];
                                const serverHasContent = !!(existing && typeof existing.sql === 'string' && existing.sql.trim().length > 0);
                                const localHasContent = (local.sql || '').trim().length > 0;
                                if (!serverHasContent && localHasContent) {
                                    map[q.id] = { sql: local.sql || '', grade: local.grade ?? null, feedback: Array.isArray(local.feedback) ? local.feedback : [], rubric: local.rubric || null } as any;
                                }
                            }
                        } catch { /* ignore */ }
                    }
                    setQuestionDrafts(map as Record<string, QuestionSubmissionDraft>);
                    setAttemptMap(attempts);
                    setQsIdByQuestion(idMap);
                    // On first load, pick the first question if locked/submitted, else pick the most recently worked question
                    if (!restoredRef.current && assignment?.questions?.length) {
                        if (isLocked) {
                            setActiveIdx(0);
                        } else {
                            const sorted = [...assignment.questions].sort((a, b) => a.position - b.position);
                            let pickedIdx = 0;
                            for (let i = 0; i < sorted.length; i++) {
                                const q = sorted[i];
                                const att = attempts[q.id] || 0;
                                const d = map[q.id];
                                const hasWork = att > 0 || (d && ((d.sql && d.sql.trim().length > 0) || d.grade != null));
                                if (hasWork) pickedIdx = i; // choose the furthest with work
                            }
                            setActiveIdx(pickedIdx);
                        }
                        restoredRef.current = true;
                    }
                }
            } catch { /* ignore */ }
        }
        loadDrafts();
    }, [submission, assignment, user, previewMode]);

    // When question changes, populate local state from draft map
    useEffect(() => {
        if (!currentQuestion) return;
        const draft = questionDrafts[currentQuestion.id];
        if (draft) {
            setSql(draft.sql);
            setGrade(draft.grade);
            setFeedback(draft.feedback);
            setRubric({
                syntax: typeof draft.rubric?.syntax === 'number' ? draft.rubric.syntax : 0,
                semantics: typeof draft.rubric?.semantics === 'number' ? draft.rubric.semantics : 0,
                results: typeof draft.rubric?.results === 'number' ? draft.rubric.results : 0,
                absent: draft.rubric?.absent
            });
        } else {
            setSql(''); setGrade(null); setFeedback([]); setRubric({ syntax: 0, semantics: 0, results: 0 });
        }
        // Reset attempt selection when switching questions
        setAttemptTab(0);
        setShowHint(false);
    }, [currentQuestion?.id, questionDrafts]);

    // Persist (create/upsert) a question submission
    async function persistQuestionSubmission(opts: { question: LinkedQuestion; sqlText: string; gradeVal: number | null; feedbackVals: string[]; rubricVal: Rubric; status?: string; incrementAttempt?: boolean; resultView?: unknown }) {
        if (previewMode) return; // skip persistence in preview
        if (isLocked) return;
        if (!submission || !assignment || !user) return; // nothing to do yet
        const { question, sqlText, gradeVal, feedbackVals, rubricVal, status, incrementAttempt, resultView } = opts;
        try {
            const resp = await authFetch('/api/question-submissions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    submissionId: submission.id,
                    assignmentId: assignment.id,
                    questionId: question.id,
                    student: user.name,
                    sql: sqlText,
                    grade: gradeVal,
                    status: status || (gradeVal != null ? 'Auto-graded' : 'Draft'),
                    rubric: gradeVal != null ? rubricVal : null,
                    feedback: feedbackVals,
                    incrementAttempt: !!incrementAttempt,
                    resultView: resultView || null
                })
            });
            if (resp.ok) {
                const saved = await resp.json();
                if (saved?.id) setQsIdByQuestion(m => ({ ...m, [question.id]: saved.id }));
            }
            // update local cache
            setQuestionDrafts(d => ({ ...d, [question.id]: { sql: sqlText, grade: gradeVal, feedback: feedbackVals, rubric: gradeVal != null ? (rubricVal as any) : null } }));
        } catch { /* ignore */ }
    }

    // Load attempt history for given question id
    async function loadHistoryFor(questionId: string) {
        const qsId = qsIdByQuestion[questionId];
        if (!qsId) return;
        setHistoryMap(m => ({ ...m, [questionId]: { ...(m[questionId] || { attempts: [] }), loading: true, error: undefined } }));
        try {
            const res = await authFetch(`/api/question-submissions?historyOf=${qsId}`);
            if (!res.ok) throw new Error(uiError('Failed to load attempt history', ru.errors.history));
            const attempts = await res.json();
            setHistoryMap(m => ({ ...m, [questionId]: { loading: false, attempts } }));
            if (Array.isArray(attempts) && attempts.length) {
                setAttemptTab(attempts.length - 1);
            } else {
                setAttemptTab(0);
            }
        } catch (e: any) {
            setHistoryMap(m => ({ ...m, [questionId]: { loading: false, attempts: [], error: uiError(e, ru.errors.history) } }));
            setAttemptTab(0);
        }
    }

    // Load attempts automatically when the active question changes (tabs UI)
    useEffect(() => {
        const qid = currentQuestion?.id;
        if (!qid || previewMode || !user?.token) return;
        const qsId = qsIdByQuestion[qid];
        if (!qsId) return;
        if (historyMap[qid]?.attempts?.length) {
            setAttemptTab(Math.max(0, historyMap[qid].attempts.length - 1));
            return;
        }
        void loadHistoryFor(qid);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentQuestion?.id, qsIdByQuestion, user?.token, previewMode]);

    const { attemptsSorted, selectedAttempt, attemptsLoading, attemptsError } = useMemo(() => {
        const qid = currentQuestion?.id || '';
        const state = historyMap[qid];
        const history = state?.attempts ? [...state.attempts] : [];
        const draft = qid ? questionDrafts[qid] : undefined;
        const saved = (isLocked || submitted) && draft && qid ? {
            id: qsIdByQuestion[qid] || qid,
            sql: draft.sql,
            grade: draft.grade,
            feedback: draft.feedback,
            rubric: draft.rubric,
            attempt: attemptMap[qid] || 0,
            status: draft.grade != null ? 'Auto-graded' : 'Draft',
        } : null;
        const attempts = attemptsForReview(history, saved);
        const idx = Math.min(Math.max(0, attemptTab), Math.max(0, attempts.length - 1));
        return {
            attemptsSorted: attempts,
            selectedAttempt: attempts[idx] || null,
            attemptsLoading: !!state?.loading,
            attemptsError: state?.error,
        };
    }, [historyMap, currentQuestion?.id, attemptTab, questionDrafts, isLocked, submitted, qsIdByQuestion, attemptMap]);

    async function runServerGrade() {
        if (!currentQuestion) return;
        const attempt = (attemptMap[currentQuestion.id] || 0) + 1;
        const absentRubric = { syntax: 0, semantics: 0, results: 0, absent: { syntax: true, semantics: true, results: true } } as Rubric;
        setGrading(true);
        try {
            let gradeResult: { grade: number | null; feedback: string[]; rubric: Rubric } | null = null;
            let succeeded = false;
            let resultView: unknown = null;
            const fetchWithTimeout = async (url: string, options: RequestInit, timeoutMs: number) => {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), timeoutMs);
                try { return await authFetch(url, { ...options, signal: controller.signal }); }
                finally { clearTimeout(timer); }
            };
            try {
                // The server loads model SQL and init SQL. The browser must not send them.
                const resp = await fetchWithTimeout('/api/student-grade', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ questionId: currentQuestion.id, sql, attempt }),
                }, 20000);
                const data = await resp.json().catch(() => null) as { grade?: unknown; feedback?: unknown; rubric?: { syntax?: unknown; semantics?: unknown; results?: unknown }; error?: unknown; resultView?: { studentOutput?: string[][]; modelOutput?: string[][]; studentType?: string; modelType?: string } } | null;
                if (!resp.ok) {
                    const msg = data && typeof data.error === 'string' && data.error.trim() ? data.error.trim() : `Grader error (${resp.status})`;
                    gradeResult = { grade: null, feedback: [msg], rubric: absentRubric };
                } else {
                    const g = Number(data?.grade);
                    const fb = Array.isArray(data?.feedback) ? data.feedback.map((item) => String(item)) : [];
                    const r = data?.rubric;
                    let rb: Rubric = absentRubric;
                    if (r && typeof r === 'object') {
                        rb = {
                            syntax: typeof r.syntax === 'number' ? r.syntax : null,
                            semantics: typeof r.semantics === 'number' ? r.semantics : null,
                            results: typeof r.results === 'number' ? r.results : null,
                            absent: {
                                syntax: typeof r.syntax !== 'number',
                                semantics: typeof r.semantics !== 'number',
                                results: typeof r.results !== 'number',
                            },
                        } as Rubric;
                    }
                    if (Number.isFinite(g)) {
                        gradeResult = { grade: g, feedback: fb, rubric: rb };
                        succeeded = true;
                        if (data?.resultView) { resultView = data.resultView; setLiveResult(data.resultView); }
                    } else {
                        gradeResult = { grade: null, feedback: fb.length ? fb : ['The grader returned no score.'], rubric: absentRubric };
                    }
                }
            } catch {
                gradeResult = { grade: 0, feedback: ['Autograder unavailable or timed out.'], rubric: absentRubric };
            }
            const finalResult = gradeResult as { grade: number | null; feedback: string[]; rubric: Rubric };
            const failedText = String(finalResult.feedback?.[0] || '');
            const timedOut = failedText.includes('unavailable or timed out');
            setGrade(typeof finalResult.grade === 'number' ? finalResult.grade : null);
            setFeedback(finalResult.feedback);
            setRubric(finalResult.rubric);
            if (succeeded) setAttemptMap(m => ({ ...m, [currentQuestion.id]: attempt }));
            // A grader failure is shown in the panel and is not stored as a zero score.
            if (succeeded || timedOut) {
                await persistQuestionSubmission({
                    question: currentQuestion,
                    sqlText: sql,
                    gradeVal: typeof finalResult.grade === 'number' ? finalResult.grade : 0,
                    feedbackVals: finalResult.feedback,
                    rubricVal: finalResult.rubric,
                    status: 'Auto-graded',
                    incrementAttempt: succeeded,
                    resultView,
                });
                if (succeeded) await loadHistoryFor(currentQuestion.id);
            }
        } finally { setGrading(false); }
    }

    async function runGrade() {
        if (!currentQuestion || isLocked) return;
        // Enforce attempts allowed (if 1, grading disabled)
        if (!unlimitedAttempts && (Number(attemptsAllowed) || 0) <= 1) return;
        if (attemptsLeft != null && attemptsLeft <= 0) return;
        if (!previewMode) {
            await runServerGrade();
            return;
        }
        setGrading(true);
        try {
            // Fetch freshest details for modelQueries & assignment initSql
            const qRes = await authFetch(`/api/questions/${currentQuestion.id}`);
            const qDetail = qRes.ok ? await qRes.json() : null;
            const modelQueries: string[] = (Array.isArray(qDetail?.modelQueries) && qDetail.modelQueries.length > 0)
                ? qDetail.modelQueries
                : ((qDetail?.modelSql && String(qDetail.modelSql).trim()) ? [qDetail.modelSql] : []);
            // Per-question init SQL (no global assignment-level initializer)
            const initSql = qDetail?.initSql || '';
            const attempt = (attemptMap[currentQuestion.id] || 0) + 1;

            // Build autograder payload mirroring batch grader fields for a single query
            const options = (qDetail && qDetail.useDefaultGrading === false && qDetail.gradingOptions) ? qDetail.gradingOptions : DEFAULT_GRADING_OPTIONS;
            const payload = {
                sql_data: initSql,
                sql_create_data: initSql,
                queries: [[encodeURIComponent(user?.name || 'student'), attempt, '1', sql]],
                model_queries: modelQueries,
                syntax: parseInt(options.syntaxSensitivity, 10) || 0,
                semantics: parseInt(options.semanticsSensitivity, 10) || 0,
                results: parseInt(options.resultsSensitivity, 10) || 0,
                prop_order: parseInt(options.evaluationPriority, 10) || 0,
                edit_dist: parseInt(options.textEditDistance, 10) || 0,
                tree_dist: parseInt(options.treeEditDistance, 10) || 0,
                check_order: options.checkOrder ? 1 : 0,
                auto_db: options.autoDB ? 1 : 0,
                num_db: parseInt(options.numberOfDBs, 10) || 0,
                dbname: options.dbName || '',
                use_postgresql: !!options.use_postgresql,
            };
            let gradeResult: { grade: number; feedback: string[]; rubric: Rubric } | null = null;
            // Helper: fetch with timeout using AbortController
            const fetchWithTimeout = async (url: string, options: RequestInit, timeoutMs: number) => {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), timeoutMs);
                try {
                    const res = await fetch(url, { ...options, signal: controller.signal });
                    return res;
                } finally {
                    clearTimeout(timer);
                }
            };
            try {
                // Use same-origin API proxy to avoid CORS/mixed-content issues in Docker deployments
                const resp = await fetchWithTimeout(`/api/autograde`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                }, 15000);
                if (resp.ok) {
                    const data = await resp.json();
                    // Assume backend returns array or object; adapt heuristically
                    if (Array.isArray(data) && data.length) {
                        const first = data[0] as any;
                        const g = Number(first.Score || first.grade || first.Grade || 0);
                        const rawFb = (first.Feedback || first.feedback || '') as string;
                        const fb = Array.isArray(rawFb) ? rawFb : String(rawFb).split(/;|\n/).filter((s: string) => s.trim());
                        const r = first.Rubric || first.rubric;
                        let rb: Rubric = { syntax: 0, semantics: 0, results: 0 } as any;
                        if (r && typeof r === 'object') {
                            rb = {
                                syntax: typeof r.syntax === 'number' ? r.syntax : null,
                                semantics: typeof r.semantics === 'number' ? r.semantics : null,
                                results: typeof r.results === 'number' ? r.results : null,
                                absent: {
                                    syntax: typeof r.syntax !== 'number',
                                    semantics: typeof r.semantics !== 'number',
                                    results: typeof r.results !== 'number'
                                }
                            };
                        }
                        gradeResult = { grade: g, feedback: fb, rubric: rb } as any;
                    } else if (data && typeof data === 'object') {
                        const anyData = data as any;
                        const g = Number(anyData.grade || anyData.score || anyData.Grade || anyData.Score || 0);
                        const fb = Array.isArray(anyData.feedback) ? anyData.feedback : [];
                        const r = (anyData as any).Rubric || (anyData as any).rubric;
                        let rb: Rubric = { syntax: 0, semantics: 0, results: 0 } as any;
                        if (r && typeof r === 'object') {
                            rb = {
                                syntax: typeof r.syntax === 'number' ? r.syntax : null,
                                semantics: typeof r.semantics === 'number' ? r.semantics : null,
                                results: typeof r.results === 'number' ? r.results : null,
                                absent: {
                                    syntax: typeof r.syntax !== 'number',
                                    semantics: typeof r.semantics !== 'number',
                                    results: typeof r.results !== 'number'
                                }
                            };
                        }
                        gradeResult = { grade: g, feedback: fb, rubric: rb } as any;
                    }
                }
            } catch { /* network/timeout failure -> fallback placeholder below */ }
            if (!gradeResult) {
                // Fallback placeholder if autograder not reachable
                const newGrade = 0; // 0..1 with 2 decimals
                gradeResult = { grade: newGrade, feedback: ['Autograder unavailable or timed out.'], rubric: { syntax: 0, semantics: 0, results: 0, absent: { syntax: true, semantics: true, results: true } } as any } as any;
            }
            const finalResult = gradeResult as { grade: number; feedback: string[]; rubric: Rubric };
            const { grade: gVal, feedback: fbVal, rubric: rbVal } = finalResult;
            setGrade(gVal);
            setFeedback(fbVal);
            setRubric(rbVal as Rubric);
            // Only increment attempt if grading genuinely succeeded (we got a real response)
            const succeeded = !!gradeResult && !String(gradeResult.feedback?.[0] || '').includes('unavailable or timed out');
            if (succeeded) {
                setAttemptMap(m => ({ ...m, [currentQuestion.id]: attempt }));
            }
            if (!previewMode) {
                await persistQuestionSubmission({ question: currentQuestion, sqlText: sql, gradeVal: gVal, feedbackVals: fbVal, rubricVal: rbVal as Rubric, status: 'Auto-graded', incrementAttempt: succeeded });
                // Refresh attempt history after saving a graded attempt
                if (succeeded) await loadHistoryFor(currentQuestion.id);
            }
        } finally { setGrading(false); }
    }

    // Save draft (no grade) before moving away
    async function saveDraftFor(question: LinkedQuestion | null) {
        if (isLocked) return;
        if (!question) return;
        if (!sql.trim() && grade == null) return; // nothing meaningful
        if (!submission) {
            pendingDraftRef.current = { questionId: question.id, sql, grade, feedback, rubric, status: grade != null ? 'Auto-graded' : 'Draft' };
            // Save pending local draft with metadata to avoid cross-submission reuse
            try {
                if (typeof window !== 'undefined') {
                    const u = user?.name || 'anon';
                    const a = assignment?.id || assignmentId || 'no-assignment';
                    const payload = { ...pendingDraftRef.current, submissionId: null, assignmentId: a, user: u, ts: Date.now() };
                    localStorage.setItem(draftStorageKey(question.id), JSON.stringify(payload));
                }
            } catch { /* ignore */ }
            const sub = await ensureSubmissionImmediate();
            if (sub) {
                await persistQuestionSubmission({ question, sqlText: sql, gradeVal: grade, feedbackVals: feedback, rubricVal: rubric, status: grade != null ? 'Auto-graded' : 'Draft' });
                try { if (typeof window !== 'undefined') localStorage.removeItem(draftStorageKey(question.id)); } catch { /* ignore */ }
                pendingDraftRef.current = null;
            }
            return;
        }
        await persistQuestionSubmission({ question, sqlText: sql, gradeVal: grade, feedbackVals: feedback, rubricVal: rubric, status: grade != null ? 'Auto-graded' : 'Draft' });
    }

    // Debounced autosave when the student edits SQL
    useEffect(() => {
        if (previewMode || isLocked) return; // don't autosave in preview or when locked
        const q = currentQuestion;
        if (!q) return;
        const currentDraft = questionDrafts[q.id];
        // Only autosave meaningful text changes to avoid noisy writes
        const changed = (sql || '').trim() !== (currentDraft?.sql || '').trim();
        if (!changed) return;
        const handle = setTimeout(() => {
            if (!submission) {
                pendingDraftRef.current = { questionId: q.id, sql, grade, feedback, rubric, status: grade != null ? 'Auto-graded' : 'Draft' };
                try {
                    if (typeof window !== 'undefined') {
                        const u = user?.name || 'anon';
                        const a = assignment?.id || assignmentId || 'no-assignment';
                        const payload = { ...pendingDraftRef.current, submissionId: null, assignmentId: a, user: u, ts: Date.now() };
                        localStorage.setItem(draftStorageKey(q.id), JSON.stringify(payload));
                    }
                } catch { /* ignore */ }
                void ensureSubmissionImmediate().then((sub) => {
                    if (sub) {
                        void persistQuestionSubmission({ question: q, sqlText: sql, gradeVal: grade, feedbackVals: feedback, rubricVal: rubric, status: grade != null ? 'Auto-graded' : 'Draft' }).then(() => {
                            try { if (typeof window !== 'undefined') localStorage.removeItem(draftStorageKey(q.id)); } catch { /* ignore */ }
                            pendingDraftRef.current = null;
                        });
                    }
                });
            } else {
                void persistQuestionSubmission({
                    question: q,
                    sqlText: sql,
                    gradeVal: grade,
                    feedbackVals: feedback,
                    rubricVal: rubric,
                    status: grade != null ? 'Auto-graded' : 'Draft'
                });
            }
        }, 1200);
        return () => clearTimeout(handle);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sql, currentQuestion?.id, previewMode, isLocked, questionDrafts, submission]);

    // Flush any queued pending draft once a submission becomes available
    useEffect(() => {
        const pending = pendingDraftRef.current;
        if (!pending || !submission || previewMode || isLocked) return;
        const qid = pending.questionId;
        const q = assignment?.questions?.find((x: any) => x.id === qid) as any;
        if (!q) return;
        void persistQuestionSubmission({ question: q, sqlText: pending.sql, gradeVal: pending.grade, feedbackVals: pending.feedback, rubricVal: pending.rubric, status: pending.status }).then(() => {
            try { if (typeof window !== 'undefined') localStorage.removeItem(draftStorageKey(qid)); } catch { /* ignore */ }
            pendingDraftRef.current = null;
        });
    }, [submission, previewMode, isLocked]);

    async function submitAnswer() {
        if (previewMode) return;
        if (attemptGate !== 'work') return;
        if (!assignment || !user || finishingRef.current) return;
        finishingRef.current = true;
        setSubmitting(true);
        setSubmitMsg(ru.common.submitting);
        let activeSubmission = submission;
        try {
            if (!activeSubmission) {
                const created = await authFetch('/api/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: assignment.title, date: new Date().toISOString(), grade: 0, status: 'In Progress' }) });
                if (created.ok) {
                    activeSubmission = await created.json();
                    setSubmission(activeSubmission);
                }
            }
            if (!activeSubmission?.id) {
                setSubmitMsg(ru.errors.startGrading);
                return;
            }
            if (currentQuestion) {
                await authFetch('/api/question-submissions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        submissionId: activeSubmission.id,
                        assignmentId: assignment.id,
                        questionId: currentQuestion.id,
                        sql: sql || '',
                        grade: null,
                        status: 'Draft',
                        feedback: [],
                        incrementAttempt: false,
                    }),
                });
            }
            let finalGrade = 0;
            let finalStatus = 'Auto-graded';
            if (activeSubmission?.id) {
                const graded = await authFetch('/api/grade-submission', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ submissionId: activeSubmission.id, async: false }) });
                if (graded.ok) {
                    const body = await graded.json().catch(() => null);
                    finalGrade = body?.submission?.grade ?? 0;
                    finalStatus = body?.status || 'Auto-graded';
                } else {
                    await authFetch('/api/submissions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: activeSubmission.id, status: 'Auto-graded', grade: 0 }) });
                }
            }
            setSubmitted(true);
            setIsLocked(true);
            if (onSubmitted && activeSubmission?.id) onSubmitted({ id: activeSubmission.id, grade: finalGrade, status: finalStatus });
            onClose();
        } catch {
            if (activeSubmission?.id) {
                await authFetch('/api/submissions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: activeSubmission.id, status: 'Auto-graded', grade: 0 }) }).catch(() => undefined);
                if (onSubmitted) onSubmitted({ id: activeSubmission.id, grade: 0, status: 'Auto-graded' });
            }
            onClose();
        } finally {
            finishingRef.current = false;
            setSubmitting(false);
        }
    }

    useEffect(() => {
        if (previewMode || isLocked || submitted || (assignment as { mode?: string } | null)?.mode === 'practice') return;
        const startedAt = (submission as { startedAt?: string } | null)?.startedAt;
        if (!startedAt || !assignment) return;
        const limitMs = Math.max(1, Number((assignment as { timeLimitMinutes?: number }).timeLimitMinutes) || 10) * 60_000;
        const end = new Date(startedAt).getTime() + limitMs;
        const tick = () => {
            const current = Date.now();
            setClock(current);
            if (current >= end) void submitAnswer();
        };
        tick();
        const id = window.setInterval(tick, 1000);
        return () => window.clearInterval(id);
        // The clock must follow the server start time, not a pauseable local timer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [submission?.id, (submission as { startedAt?: string } | null)?.startedAt, assignment?.id, previewMode, isLocked, submitted]);

    function next() {
        saveDraftFor(currentQuestion);
        setActiveIdx(i => Math.min(i + 1, (assignment?.questions?.length || 1) - 1));
        setGrade(null); setFeedback([]); setRubric({ syntax: 0, semantics: 0, results: 0 }); setSql('');
    }
    function prev() {
        saveDraftFor(currentQuestion);
        setActiveIdx(i => Math.max(i - 1, 0));
        setGrade(null); setFeedback([]); setRubric({ syntax: 0, semantics: 0, results: 0 }); setSql('');
    }

    async function startNewAttempt() {
        if (previewMode || !assignment || !user?.token) return;
        setSubmitting(true);
        setSubmitMsg('');
        try {
            const res = await authFetch('/api/submissions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ assignment: assignment.title, date: new Date().toISOString(), grade: 0, status: 'In Progress' }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(uiError(data?.error, ru.errors.generic));
            setSubmission(data);
            setSubmitted(false);
            setIsLocked(false);
            setAttemptGate('work');
            setSql('');
            setGrade(null);
            setFeedback([]);
            setRubric({ syntax: 0, semantics: 0, results: 0 });
            setAttemptMap({});
            setQuestionDrafts({});
            setQsIdByQuestion({});
            setHistoryMap({});
        } catch (e: unknown) {
            setSubmitMsg(uiError(e, ru.errors.generic));
        } finally {
            setSubmitting(false);
        }
    }

    async function chooseVariant(variantId: string) {
        if (!assignment || !user?.token) return;
        const res = await authFetch('/api/submissions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assignment: assignment.title, variantId, date: new Date().toISOString(), grade: 0, status: 'In Progress' }),
        });
        if (res.ok) await load();
    }

    if (!assignmentId) return null;
    if (loading) return <Card sx={{ p: 3 }}><Typography>{ru.player.loadingAssignment}</Typography></Card>;
    if (!assignment) return <Card sx={{ p: 3 }}><Typography>{ru.player.notFound}</Typography><Button sx={{ mt: 1 }} onClick={onClose}>{ru.common.cancel}</Button></Card>;
    if ((assignment as { needsVariant?: boolean }).needsVariant) {
        const variants = (assignment as { variants?: { id: string; label: string; title: string }[] }).variants || [];
        return (
            <Card sx={{ p: 3, display: 'grid', gap: 1.5 }}>
                <Typography variant='subtitle1'>{assignment.title}</Typography>
                <Typography variant='body2' color='text.secondary'>{ru.variants.choose}</Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {variants.map((variant) => (
                        <Button key={variant.id} variant='contained' onClick={() => void chooseVariant(variant.id)} sx={{ whiteSpace: 'normal' }}>
                            {(() => { const number = variantPublicNumber(variant.label); return number ? ru.variants.numberTitle(number) : (variant.title || ru.variants.chosen(variant.label)); })()}
                        </Button>
                    ))}
                </Box>
                <Button onClick={onClose}>{ru.common.cancel}</Button>
            </Card>
        );
    }

    const fullQuestionPoints = Number(currentQuestion?.pointsOverride ?? currentQuestion?.maxPoints ?? 0);
    const scoredAttempt = Math.max(1, attemptsUsed || 1);
    const attemptCap = maxPointsForAttempt(fullQuestionPoints, Number(attemptsAllowed) || 0, unlimitedAttempts ? 1 : Math.min(scoredAttempt, Math.max(1, Number(attemptsAllowed) || 1)));
    const shownPoints = typeof grade === 'number' ? awardedPoints(grade, fullQuestionPoints, Number(attemptsAllowed) || 0, scoredAttempt) : null;
    const startedAt = (submission as { startedAt?: string } | null)?.startedAt;
    const limitMs = Math.max(1, Number((assignment as { timeLimitMinutes?: number }).timeLimitMinutes) || 10) * 60_000;
    const remainingSec = startedAt ? Math.max(0, Math.ceil((new Date(startedAt).getTime() + limitMs - clock) / 1000)) : Math.ceil(limitMs / 1000);
    const remainingLabel = `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(remainingSec % 60).padStart(2, '0')}`;

    return (
        <Card sx={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
            {previewMode && (
                <Box sx={{ position: 'absolute', top: 8, right: 8 }}>
                    <Chip size='small' color='warning' label={ru.player.previewMode} />
                </Box>
            )}
            <CardContent sx={{ display: 'grid', gap: 2, gridTemplateColumns: { lg: 'minmax(0, 1fr) 360px' } }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant='subtitle1' sx={{ mb: .5 }}>{currentQuestion?.title}</Typography>
                    {!!questionDetail && (
                        <Box sx={{ mb: 1 }}>
                            {qLoading && <Typography variant='caption' color='text.secondary'>{ru.player.loadingQuestion}</Typography>}
                            {!qLoading && (
                                <>
                                <ColumnSpecView spec={cleanColumnSpec(questionDetail.columnSpec)} />
                                <PromptWithHint
                                    prompt={String(questionDetail.prompt || ru.common.noPrompt)}
                                    hint={String(questionDetail?.hints || '')}
                                    showHint={showHint}
                                    onToggle={() => setShowHint(s => !s)}
                                    promptKey={`prompt-${currentQuestion?.id || 'none'}`}
                                    hintKeyPrefix={`hint-${currentQuestion?.id || 'none'}`}
                                />
                                </>
                            )}
                        </Box>
                    )}
                    <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 1 }}>
                        <Tab label={ru.common.schema} />
                        <Tab label={ru.common.editor} />
                    </Tabs>
                    {tab === 0 && (
                        <Box sx={{ color: 'text.secondary', fontSize: 14 }}>
                            <p style={{ margin: 0 }}>{ru.common.schema}</p>
                            <SchemaPreview tables={questionDetail?.schema} sql={String(questionDetail?.initSql || '')} />
                        </Box>
                    )}
                    {tab === 1 && (
                        <SqlEditor value={sql} onChange={setSql} placeholder={ru.player.sqlPlaceholder} readOnly={isLocked} minRows={10} />
                    )}
                </Box>
                <Box sx={{ display: 'grid', gap: 2 }}>
                    <Card variant='outlined'>
                        <CardHeader
                            title={<Typography variant='subtitle2'>{ru.player.autoGrader}</Typography>}
                            subheader={<Typography variant='caption' color='text.secondary'>{ru.player.questionOf(activeIdx + 1, assignment.questions.length)}{!previewMode && !isLocked ? ` · ${ru.player.timeLeft(remainingLabel)}` : ''}{previewMode ? ru.player.previewSuffix : ''}</Typography>}
                            action={!previewMode ? <Button size='small' onClick={onClose}>{ru.player.leave}</Button> : undefined}
                        />
                        <CardContent>
                            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
                                <Button size='small' startIcon={<ArrowBackIcon />} disabled={activeIdx === 0} onClick={prev}>{ru.common.previous}</Button>
                                <Button variant='contained' endIcon={<ArrowForwardIcon />} disabled={activeIdx === (assignment.questions.length - 1)} onClick={next} sx={{ fontWeight: 700, px: 2.5 }}>{ru.common.next}</Button>
                            </Box>
                            <Button fullWidth onClick={runGrade} disabled={grading || !sql.trim() || isLocked || (!unlimitedAttempts && (attemptsLeft ?? 0) <= 0)} startIcon={<PlayArrowIcon />} variant='contained'>{grading ? ru.common.grading : ru.common.run}</Button>
                            {!previewMode && (
                                <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
                                    <Button size='small' color='inherit' disabled={submitted || submitting || attemptGate !== 'work'} onClick={submitAnswer} sx={{ color: 'text.secondary', fontWeight: 400 }}>{submitted ? ru.player.submitted : ru.player.finishTest}</Button>
                                </Box>
                            )}
                            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.25 }}>
                                {currentQuestion?.difficulty && <DifficultyChip value={currentQuestion.difficulty} size='small' />}
                                <Chip size='small' color='primary' label={ru.common.pts(attemptCap)} />
                                <Chip size='small' label={unlimitedAttempts ? ru.assignments.unlimited : ru.player.attemptsLeft(attemptsLeft ?? 0)} color={!unlimitedAttempts && (attemptsLeft ?? 0) <= 0 ? 'warning' : 'default'} />
                            </Box>
                            {previewMode && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: .75 }}>{ru.player.previewNotSaved}</Typography>}
                            <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: .75 }}>{unlimitedAttempts ? ru.player.retryUnlimited : ru.player.attemptsMeta(Number(attemptsAllowed) || 0, attemptsUsed, attemptsLeft ?? 0)}</Typography>
                            {!previewMode && !isLocked && <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{ru.player.timeKeepsGoing}</Typography>}
                            <Box sx={{ mt: 2 }}>
                                {attemptGate === 'retry' && (
                                    <Box sx={{ mb: 1 }}>
                                        <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mb: .5 }}>{unlimitedAttempts ? ru.player.retryUnlimited : ru.player.retryLeft(attemptsRemaining(Number(attemptsAllowed), finishedCount) ?? 0)}</Typography>
                                        <Button size='small' variant='contained' disabled={submitting} onClick={() => { void startNewAttempt(); }}>{ru.player.startNew}</Button>
                                    </Box>
                                )}
                                {attemptGate === 'closed' && <Typography variant='caption' color='error' sx={{ display: 'block', mb: .5 }}>{ru.player.locked}</Typography>}
                                {!!submitMsg && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mb: .5 }}>{submitMsg}</Typography>}
                                <GradeDisplay grade={shownPoints} denom={attemptCap || null} label={ru.player.pointScore} />
                            {practiceMode && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: .5 }}>{ru.playerExtra.practice}</Typography>}
                            </Box>
                            <Divider sx={{ my: 1.5 }} />
                            <RubricBars rubric={rubric} />
                            <Divider sx={{ my: 1.5 }} />
                            <Box>
                                <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>{ru.common.attempts}</Typography>
                                {attemptsLoading && (
                                    <Typography variant='caption' color='text.secondary' sx={{ display: 'inline-flex', alignItems: 'center', gap: .75 }}>
                                        <CircularProgress size={12} /> {ru.common.loading}
                                    </Typography>
                                )}
                                {!attemptsLoading && attemptsError && <Typography variant='caption' color='error'>{attemptsError}</Typography>}
                                {!attemptsLoading && !attemptsError && !attemptsSorted.length && (
                                    <Box>
                                        <Typography variant='caption' color='text.secondary'>{ru.player.noAttempts}</Typography>
                                        {!!feedback.length && <Box sx={{ mt: 1 }}><FeedbackList feedback={feedback} emptyText={ru.player.noFeedbackYet} /></Box>}
                                    </Box>
                                )}
                                {!attemptsLoading && !attemptsError && attemptsSorted.length > 0 && selectedAttempt && (
                                    <Box>
                                        <Tabs
                                            value={Math.min(attemptTab, attemptsSorted.length - 1)}
                                            onChange={(_, v) => setAttemptTab(v)}
                                            variant='scrollable'
                                            scrollButtons='auto'
                                            sx={{ mb: 1 }}
                                        >
                                            {attemptsSorted.map((a, i) => (
                                                <Tab key={a.id} label={ru.common.attemptN(a.attempt)} value={i} />
                                            ))}
                                        </Tabs>
                                        <Box sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                                            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: .5 }}>
                                                <Typography variant='subtitle2'>{ru.common.attemptN(selectedAttempt.attempt)}</Typography>
                                                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                                                    <Chip size='small' label={ru.player.gradeLine(typeof selectedAttempt.grade === 'number' ? `${formatNumber(awardedPoints(selectedAttempt.grade, fullQuestionPoints, Number(attemptsAllowed) || 0, Number(selectedAttempt.attempt) || scoredAttempt), 2)}/${formatNumber(maxPointsForAttempt(fullQuestionPoints, Number(attemptsAllowed) || 0, Number(selectedAttempt.attempt) || scoredAttempt), 2)}` : '—')} />
                                                    <Typography variant='caption' color='text.secondary'>
                                                        {selectedAttempt.createdAt ? formatDateTimeDDMMYYYYHHmm(selectedAttempt.createdAt) : ''}
                                                    </Typography>
                                                </Box>
                                            </Box>
                                            <Typography variant='caption' color='text.secondary'>{ru.player.sql}</Typography>
                                            <Box sx={{ mt: .5, p: .75, bgcolor: 'background.default', borderRadius: 1, fontFamily: 'ui-monospace,monospace' }}>
                                                <Typography variant='body2' sx={{ whiteSpace: 'pre-wrap' }}>{selectedAttempt.sql || '--'}</Typography>
                                            </Box>
                                            <Box sx={{ mt: 1 }}>
                                                <Typography variant='caption' color='text.secondary'>{ru.common.feedback}</Typography>
                                                {Array.isArray(selectedAttempt.feedback) && selectedAttempt.feedback.length ? (
                                                    <Box component='ul' sx={{ pl: 2.25, my: .25, listStyle: 'none' }}>
                                                        {selectedAttempt.feedback.map((f, i) => <li key={i}><Typography variant='body2' sx={{ whiteSpace: 'pre-line' }}>{displayFeedback(String(f))}</Typography></li>)}
                                                    </Box>
                                                ) : (
                                                    <Typography variant='caption' color='text.secondary'>{ru.player.noFeedback}</Typography>
                                                )}
                                            </Box>
                                        </Box>
                                    </Box>
                                )}
                            </Box>
                        </CardContent>
                    </Card>
                </Box>
                <Box sx={{ gridColumn: { lg: '1 / -1' }, minWidth: 0 }}>
                    <ResultPanes
                        studentRows={(selectedAttempt as { resultView?: { studentOutput?: string[][] } } | null)?.resultView?.studentOutput || liveResult?.studentOutput}
                        modelRows={(selectedAttempt as { resultView?: { modelOutput?: string[][] } } | null)?.resultView?.modelOutput || liveResult?.modelOutput}
                        studentType={(selectedAttempt as { resultView?: { studentType?: string } } | null)?.resultView?.studentType || liveResult?.studentType}
                        modelType={(selectedAttempt as { resultView?: { modelType?: string } } | null)?.resultView?.modelType || liveResult?.modelType}
                    />
                </Box>
            </CardContent>
            <CardActions sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                <Typography variant='caption' color='text.secondary'>{submitted && !previewMode && ru.player.submittedShort}{isLocked && !previewMode && ru.player.lockedShort}{previewMode && ru.player.previewOnly}</Typography>
            </CardActions>
        </Card>
    );
}
