"use client";
import { useEffect, useMemo, useState, useRef } from 'react';
import { Box, Card, CardHeader, CardContent, CardActions, Typography, Button, Chip, Tabs, Tab, Divider, CircularProgress } from '@mui/material';
import SchemaPreview from '@/components/SchemaPreview';
import PromptWithHint from '@/components/PromptWithHint';
import SqlEditor from '@/components/SqlEditor';
import RubricBars from '@/components/RubricBars';
import FeedbackList from '@/components/FeedbackList';
import GradeDisplay from '@/components/GradeDisplay';
import { awardedPoints, maxPointsForAttempt } from '@/lib/attemptPoints';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DifficultyChip from '@/components/DifficultyChip';
import type { AssignmentWithQuestions, QuestionSubmission, QuestionSubmissionAttempt } from '@/lib/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { useRosterMap } from '@/lib/useRosterMap';
import { m as ru, uiError, formatDateTimeDDMMYYYYHHmm } from '@/i18n';
import { attemptsForReview } from '@/lib/grading';

interface Props {
    assignmentId: string | null;
    submission: { id: string; student: string } & Record<string, any>;
    onClose: () => void; // parent already handles close; no extra PageCard wrapper here
    initialQuestionId?: string; // optional deep link
}

export default function InstructorSubmissionPlayer({ assignmentId, submission, onClose, initialQuestionId }: Props) {
    const { authFetch, user } = useAuth();
    const rosterMap = useRosterMap();
    const [assignment, setAssignment] = useState<AssignmentWithQuestions | null>(null);
    const [tab, setTab] = useState(1); // 0 schema, 1 editor (read-only)
    const [activeIdx, setActiveIdx] = useState(0);
    const [qDetail, setQDetail] = useState<Record<string, any>>({}); // questionId -> detail (prompt, hints, initSql)
    const [loadingQ, setLoadingQ] = useState<Record<string, boolean>>({});
    const [historyMap, setHistoryMap] = useState<Record<string, { loading: boolean; attempts: QuestionSubmissionAttempt[]; error?: string }>>({});
    const [attemptTab, setAttemptTab] = useState(0); // index into attempts array (sorted by attempt)

    const questions: QuestionSubmission[] = useMemo(() => Array.isArray((submission as any).questions) ? (submission as any).questions : [], [submission]);

    // Load assignment with questions for metadata and ordering
    useEffect(() => {
        let cancelled = false;
        async function load() {
            if (!assignmentId || !user?.token) return;
            try {
                const res = await authFetch('/api/assignments?include=questions');
                if (!res.ok) return;
                const data = await res.json();
                const found = (Array.isArray(data) ? data : []).find((a: any) => a.id === assignmentId) || null;
                if (!cancelled) setAssignment(found);
            } catch { /* ignore */ }
        }
        load();
        return () => { cancelled = true; };
    }, [assignmentId, user?.token, authFetch]);

    const orderedQuestionIds = useMemo(() => {
        // Order by assignment.links positions when available, else keep submission order
        const fromAssign = assignment?.questions?.slice().sort((a, b) => a.position - b.position).map(q => q.id) || [];
        if (fromAssign.length) return fromAssign;
        return questions.map(q => q.questionId);
    }, [assignment?.questions, questions]);

    // Apply initialQuestionId once
    const appliedInitial = useRef(false);
    useEffect(() => {
        if (appliedInitial.current) return;
        if (!initialQuestionId) return;
        const idx = orderedQuestionIds.indexOf(initialQuestionId);
        if (idx >= 0) { setActiveIdx(idx); appliedInitial.current = true; }
    }, [initialQuestionId, orderedQuestionIds]);


    const focusQuestionId = orderedQuestionIds[activeIdx] || '';
    const activeQuestion = useMemo(() => {
        if (!focusQuestionId) return questions[activeIdx] || null;
        return questions.find(q => q.questionId === focusQuestionId) || null;
    }, [focusQuestionId, activeIdx, questions]);

    // Load question detail for schema/prompt/hints on demand, even when the cadet left this question blank.
    useEffect(() => {
        const qid = focusQuestionId;
        if (!qid || qDetail[qid] || !user?.token) return;
        let cancelled = false;
        setLoadingQ(m => ({ ...m, [qid]: true }));
        (async () => {
            try {
                const res = await authFetch(`/api/questions/${qid}`);
                const d = res.ok ? await res.json() : null;
                if (!cancelled) setQDetail(m => ({ ...m, [qid]: d || {} }));
            } catch { /* ignore */ }
            finally { if (!cancelled) setLoadingQ(m => ({ ...m, [qid]: false })); }
        })();
        return () => { cancelled = true; };
    }, [focusQuestionId, user?.token, authFetch, qDetail]);

    // Load attempts automatically when active question changes
    useEffect(() => {
        const qid = focusQuestionId;
        const q = activeQuestion;
        if (!qid || !user?.token) return;
        if (!q?.id) {
            setHistoryMap(m => ({ ...m, [qid]: { loading: false, attempts: [] } }));
            setAttemptTab(0);
            return;
        }
        if (historyMap[qid]?.attempts?.length && !historyMap[qid]?.loading) {
            const len = historyMap[qid].attempts.length;
            setAttemptTab(len ? len - 1 : 0);
            return;
        }
        let cancelled = false;
        setHistoryMap(m => ({ ...m, [qid]: { ...(m[qid] || { attempts: [] }), loading: true, error: undefined } }));
        (async () => {
            try {
                const res = await authFetch(`/api/question-submissions?historyOf=${q.id}`);
                if (!res.ok) throw new Error('Failed to load history');
                const history: QuestionSubmissionAttempt[] = await res.json();
                const attempts = attemptsForReview(Array.isArray(history) ? history : [], {
                    id: q.id,
                    sql: q.sql,
                    grade: q.grade,
                    feedback: q.feedback,
                    rubric: q.rubric,
                    status: q.status,
                    attempt: q.attempt,
                    submissionId: q.submissionId,
                    assignmentId: q.assignmentId,
                    questionId: q.questionId,
                    student: q.student,
                });
                if (cancelled) return;
                setHistoryMap(m => ({ ...m, [qid]: { loading: false, attempts } }));
                setAttemptTab(attempts.length ? attempts.length - 1 : 0);
            } catch (e: any) {
                if (cancelled) return;
                setHistoryMap(m => ({ ...m, [qid]: { loading: false, attempts: [], error: uiError(e, ru.errors.history) } }));
                setAttemptTab(0);
            }
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeQuestion?.id, focusQuestionId, user?.token, authFetch]);

    // Derive current attempts for the active question and the selected tab
    const { attemptsSorted, currentAttempt, attemptsLoading } = useMemo(() => {
        const qid = focusQuestionId;
        const state = historyMap[qid];
        const attempts = state?.attempts ? [...state.attempts].sort((a, b) => a.attempt - b.attempt) : [];
        const idx = Math.min(Math.max(0, attemptTab), Math.max(0, attempts.length - 1));
        return { attemptsSorted: attempts, currentAttempt: attempts[idx] || null, attemptsLoading: !!state?.loading };
    }, [historyMap, focusQuestionId, attemptTab]);

    const total = orderedQuestionIds.length || questions.length || 0;
    const idx = Math.min(Math.max(activeIdx, 0), Math.max(0, total - 1));

    return (
        <Card sx={{ display: 'flex', flexDirection: 'column' }}>
            <CardHeader
                title={<Typography variant='subtitle1' sx={{ whiteSpace: 'normal' }}>{assignment?.title || ru.common.assignment}</Typography>}
                subheader={<Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'normal' }}>{ru.player.questionOf(idx + 1, total)} · {rosterMap[submission.student] || submission.student}</Typography>}
            />
            <CardContent sx={{ pt: 0, display: 'grid', gap: 2, gridTemplateColumns: { lg: '1fr 340px' } }}>
                {/* meta moved to CardHeader subheader */}
                <Box>
                    <Typography variant='subtitle2' sx={{ mb: .5, whiteSpace: 'normal' }}>{activeQuestion?.title || assignment?.questions?.find(q => q.id === focusQuestionId)?.title || focusQuestionId}</Typography>
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                        {(() => {
                            const meta = assignment?.questions?.find(q => q.id === (activeQuestion as any)?.questionId);
                            return (
                                <>
                                    {!!(meta?.difficulty || activeQuestion?.status) && <DifficultyChip value={meta?.difficulty || activeQuestion?.status || ''} />}
                                    <Chip size='small' variant='outlined' label={ru.common.pts(meta?.pointsOverride != null ? meta.pointsOverride : meta?.maxPoints || '—')} sx={{ height: 'auto', '& .MuiChip-label': { whiteSpace: 'normal' } }} />
                                </>
                            );
                        })()}
                        {typeof currentAttempt?.attempt === 'number' && <Chip size='small' label={ru.common.attemptN(currentAttempt.attempt)} />}
                        {((currentAttempt as any)?.manual || currentAttempt?.status === 'Manual') && <Chip size='small' color='secondary' label={ru.player.manualOverride} sx={{ height: 'auto', '& .MuiChip-label': { whiteSpace: 'normal' } }} />}
                    </Box>
                    {(() => {
                        const qid = focusQuestionId;
                        const detail = qDetail[qid] || {};
                        const loading = !!loadingQ[qid];
                        return (
                            <Box sx={{ mb: 1 }}>
                                {loading && <Typography variant='caption' color='text.secondary'>{ru.player.loadingQuestion}</Typography>}
                                {!loading && (
                                    <PromptWithHint
                                        prompt={String(detail?.prompt || ru.common.noPrompt)}
                                        hint={String(detail?.hints || '')}
                                        showHint={false}
                                        onToggle={() => { }}
                                        promptKey={`prompt-${qid}`}
                                        hintKeyPrefix={`hint-${qid}`}
                                    />
                                )}
                            </Box>
                        );
                    })()}
                    <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 1 }}>
                        <Tab label={ru.common.schema} sx={{ whiteSpace: 'normal' }} />
                        <Tab label={ru.common.editor} sx={{ whiteSpace: 'normal' }} />
                    </Tabs>
                    {tab === 0 && (
                        <Box sx={{ color: 'text.secondary', fontSize: 14 }}>
                            <SchemaPreview tables={(qDetail[focusQuestionId] || {}).schema} sql={String((qDetail[focusQuestionId] || {}).initSql || '')} />
                        </Box>
                    )}
                    {tab === 1 && (
                        <SqlEditor value={(currentAttempt?.sql ?? activeQuestion?.sql) || ''} onChange={() => { }} readOnly minRows={10} placeholder={ru.reviewStudent.noSql} />
                    )}
                </Box>
                <Box sx={{ display: 'grid', gap: 2 }}>
                    <Card variant='outlined' sx={{ '&:first-of-type': { mt: { xs: 1, lg: 0 } } }}>
                        <CardContent sx={{ pb: 1.5 }}>
                            <GradeDisplay grade={(() => {
                                if (typeof currentAttempt?.grade !== 'number') return null;
                                const meta = assignment?.questions?.find(q => q.id === (activeQuestion as { questionId?: string })?.questionId);
                                const full = Number(meta?.pointsOverride ?? meta?.maxPoints ?? 0);
                                return awardedPoints(currentAttempt.grade, full, Number(assignment?.attemptsAllowed) || 0, Number(currentAttempt.attempt) || 1);
                            })()} denom={(() => {
                                const meta = assignment?.questions?.find(q => q.id === (activeQuestion as { questionId?: string })?.questionId);
                                const full = Number(meta?.pointsOverride ?? meta?.maxPoints ?? 0);
                                return maxPointsForAttempt(full, Number(assignment?.attemptsAllowed) || 0, Number(currentAttempt?.attempt) || 1) || null;
                            })()} />
                            <Divider sx={{ my: 1.5 }} />
                            <RubricBars rubric={{
                                syntax: Number(currentAttempt?.rubric?.syntax ?? currentAttempt?.rubric?.correctness ?? 0),
                                semantics: Number(currentAttempt?.rubric?.semantics ?? currentAttempt?.rubric?.style ?? 0),
                                results: Number(currentAttempt?.rubric?.results ?? currentAttempt?.rubric?.efficiency ?? 0),
                                absent: currentAttempt?.rubric?.absent
                            }} />
                            <Box sx={{ mt: 2 }}>
                                <Typography variant='body2' color='text.secondary'>{ru.player.feedback}</Typography>
                                <FeedbackList feedback={Array.isArray(currentAttempt?.feedback) ? currentAttempt?.feedback : []} emptyText={ru.player.noFeedback} />
                            </Box>
                            <Divider sx={{ my: 1.5 }} />
                            <Box>
                                <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>{ru.common.attempts}</Typography>
                                {(() => {
                                    const qid = focusQuestionId;
                                    const state = historyMap[qid];
                                    if (state?.loading) {
                                        return <Typography variant='caption' color='text.secondary' sx={{ display: 'inline-flex', alignItems: 'center', gap: .75 }}><CircularProgress size={12} /> {ru.common.loading}</Typography>;
                                    }
                                    if (state?.error) return <Typography variant='caption' color='error'>{state.error}</Typography>;
                                    const attempts = [...(state.attempts || [])].sort((a, b) => a.attempt - b.attempt);
                                    if (!attempts.length) return <Typography variant='caption' color='text.secondary'>{ru.player.noAttempts}</Typography>;
                                    const current = attempts[Math.min(Math.max(0, attemptTab), attempts.length - 1)];
                                    return (
                                        <Box>
                                            <Tabs value={Math.min(attemptTab, attempts.length - 1)} onChange={(_, v) => setAttemptTab(v)} variant='scrollable' scrollButtons='auto' sx={{ mb: 1 }}>
                                                {attempts.map((a, i) => (
                                                    <Tab key={a.id} label={ru.common.attemptN(a.attempt)} value={i} />
                                                ))}
                                            </Tabs>
                                            <Box sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                                                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: .5 }}>
                                                    <Typography variant='subtitle2'>{ru.common.attemptN(current.attempt)}</Typography>
                                                    <Typography variant='caption' color='text.secondary'>{current.createdAt ? formatDateTimeDDMMYYYYHHmm(current.createdAt) : ''}</Typography>
                                                </Box>
                                                <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'normal' }}>{ru.player.selectAttempt}</Typography>
                                            </Box>
                                        </Box>
                                    );
                                })()}
                            </Box>
                        </CardContent>
                    </Card>
                    <Box sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                        <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'normal' }}>{ru.player.submission(String(submission.id).substring(0, 8))}</Typography>
                    </Box>
                    <Card variant='outlined'>
                        <CardContent>
                            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'space-between' }}>
                                <Button size='small' startIcon={<ArrowBackIcon />} disabled={idx === 0} onClick={() => setActiveIdx(i => Math.max(i - 1, 0))}>{ru.common.previous}</Button>
                                <Button size='small' endIcon={<ArrowForwardIcon />} disabled={idx === (total - 1)} onClick={() => setActiveIdx(i => Math.min(i + 1, total - 1))}>{ru.common.next}</Button>
                            </Box>
                            <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1, whiteSpace: 'normal' }}>{ru.player.navigate}</Typography>
                        </CardContent>
                    </Card>
                </Box>
            </CardContent>
            <CardActions sx={{ justifyContent: 'flex-start', flexWrap: 'wrap', gap: 1 }}>
                <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'normal' }}>{`${ru.player.progress(idx + 1, total)}${ru.player.readOnly}`}</Typography>
            </CardActions>
        </Card>
    );
}
