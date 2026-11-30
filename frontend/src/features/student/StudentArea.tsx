'use client';
import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import type { ElementType } from 'react';
import {
    Box, Card, CardHeader, CardContent, CardActions, Typography, Chip, Button, Divider
} from '@mui/material';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import TimerIcon from '@mui/icons-material/Timer';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import VisibilityIcon from '@mui/icons-material/Visibility';

import { simulateCppGrade } from '@/lib/mock';
import { alpha } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';
import EditorDialog from './EditorDialog';
import StudentSubmissions from './StudentSubmissions';
import FeedbackSurveyDialog from './FeedbackSurveyDialog';
import StudentProfile from './StudentProfile';
import StudentAssignmentPlayer from './StudentAssignmentPlayer';
import StudentSubmissionReview from './StudentSubmissionReview';
import { difficultyLabel, formatDue, m, ruWord } from '@/i18n';
import { canStartAssignmentAttempt, finishedAttemptCount } from '@/lib/attempts';
import { variantPublicNumber } from '@/lib/variantGroups';
import { useAuth } from '@/features/auth/AuthProvider';
import PageCard from '@/components/PageCard';
import HeaderActions from '@/components/HeaderActions';
import RefreshIcon from '@mui/icons-material/Refresh';

interface AssignmentApi { id: string; title: string; course: string; difficulty: string; points: number; due: string; tags: string[]; questions?: { id: string }[]; published?: boolean; attemptsAllowed?: number; variantId?: string; variants?: { id: string; label: string }[] }
interface SubmissionApi { id: string; student: string; assignmentId: string; date: string; grade: number; status: string }

type Tone = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error';

// Parse due date with explicit preference for DD-MM-YYYY. If matched, set to end-of-day local time.
function parseDueMs(input: string): number {
    if (!input) return NaN;
    const trimmed = input.trim();
    const m = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/); // DD-MM-YYYY
    if (m) {
        const day = parseInt(m[1], 10);
        const month = parseInt(m[2], 10); // 1-12
        let year = parseInt(m[3], 10);
        if (year < 100) year += 2000; // 25 -> 2025
        const dt = new Date(year, month - 1, day, 23, 59, 59, 999);
        return dt.getTime();
    }
    // Fallback: ISO or RFC parse (e.g. 2025-10-04)
    const t = Date.parse(trimmed);
    return Number.isNaN(t) ? NaN : t;
}

function StatCard({ icon: Icon, label, value, postfix, tone }: { icon: ElementType; label: string; value: number | string; postfix?: string; tone?: Tone }) {
    const isSuccess = Icon === CheckCircleIcon || /finished/i.test(label);
    const effTone: Tone | undefined = tone ?? (isSuccess ? 'success' : undefined);
    return (
        <Card>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box
                    sx={{
                        p: 0.75,
                        borderRadius: 2,
                        border: '1px solid',
                        bgcolor: effTone
                            ? ((t: Theme) => alpha(
                                effTone === 'primary' ? t.palette.primary.main :
                                    effTone === 'secondary' ? t.palette.secondary.main :
                                        effTone === 'success' ? t.palette.success.main :
                                            effTone === 'info' ? t.palette.info.main :
                                                effTone === 'warning' ? t.palette.warning.main :
                                                    t.palette.error.main,
                                0.1
                            ))
                            : 'rgba(15,23,42,0.06)',
                        borderColor: effTone ? `${effTone}.light` : 'rgba(15,23,42,0.12)'
                    }}
                >
                    <Icon fontSize="small" color={effTone} />
                </Box>
                <Box>
                    <Typography variant="caption" color="text.secondary">{label}</Typography>
                    <Typography variant="h5" sx={{ lineHeight: 1, mt: 0.3 }}>
                        {value}{postfix ? <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: .5 }}>{postfix}</Typography> : null}
                    </Typography>
                </Box>
            </CardContent>
        </Card>
    );
}

function AssignmentsGrid({
    openEditor,
    assignments,
    submittedTitles,
    inProgressTitles,
    highlightOverdueBorder,
}: {
    openEditor: (seedSql?: string, assignmentId?: string) => void;
    assignments: AssignmentApi[];
    submittedTitles: Set<string>;
    inProgressTitles?: Set<string>;
    highlightOverdueBorder?: boolean;
}) {
    return (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: 'repeat(2,1fr)', xs: '1fr' } }}>
            {assignments.map((a) => (
                <Box key={a.id}>
                    {(() => {
                        const dueMs = parseDueMs(a.due);
                        const overdue = !submittedTitles.has(a.title) && !Number.isNaN(dueMs) && dueMs < Date.now();
                        return (
                            <Card sx={{
                                border: highlightOverdueBorder && overdue ? '1px solid' : undefined,
                                borderColor: highlightOverdueBorder && overdue ? 'error.main' : undefined,
                            }}>
                                <CardHeader
                                    title={<Typography variant="subtitle1">{a.title}</Typography>}
                                    subheader={<Typography variant="caption" color="text.secondary">{a.course}</Typography>}
                                    action={<Chip size="small" label={difficultyLabel(a.difficulty)} variant="outlined" />}
                                    sx={{ pb: 0.5 }}
                                />
                                <CardContent sx={{ pt: 1.5 }}>
                                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                                        {a.tags?.map((t) => <Chip key={t} size="small" label={t} variant="outlined" />)}
                                    </Box>
                                    <Typography variant="body2" color="text.secondary">{m.common.dueOn(formatDue(a.due))}</Typography>
                                </CardContent>
                                <CardActions sx={{ justifyContent: 'space-between' }}>
                                    <Typography variant="body2"><b>{a.points}</b> {m.student.pts}</Typography>
                                    {submittedTitles.has(a.title) ? (
                                        <Button size="small" variant="outlined" startIcon={<VisibilityIcon />} onClick={() => openEditor(undefined, a.id)}>{m.student.view}</Button>
                                    ) : inProgressTitles?.has(a.title) ? (
                                        <Button size="small" variant="contained" onClick={() => openEditor(undefined, a.id)}>{m.student.continue}</Button>
                                    ) : (
                                        <Button size="small" variant="contained" onClick={() => openEditor(`-- ${a.title}\nSELECT * FROM Book;`, a.id)}>{m.student.start}</Button>
                                    )}
                                </CardActions>
                            </Card>
                        );
                    })()}
                </Box>
            ))}
        </Box>
    );
}

export default function StudentArea({ active }: { active: string }) {
    // Editor state shared so grade/rubric persist across navigation
    const [sql, setSql] = useState<string>("SELECT *\nFROM Book\nWHERE author = 'Pratchett';");
    const [grading, setGrading] = useState(false);
    const [grade, setGrade] = useState<number | null>(null);
    const [feedback, setFeedback] = useState<string[]>([]);
    const [rubric, setRubric] = useState<{ syntax: number | null; semantics: number | null; results: number | null; absent?: { syntax?: boolean; semantics?: boolean; results?: boolean } }>({ syntax: 0, semantics: 0, results: 0 });
    const [editorOpen, setEditorOpen] = useState(false);
    const [assignments, setAssignments] = useState<AssignmentApi[]>([]);
    const [submissions, setSubmissions] = useState<SubmissionApi[]>([]);
    const [loading, setLoading] = useState(false);
    const [playerAssignmentId, setPlayerAssignmentId] = useState<string | null>(null);
    const [reviewMode, setReviewMode] = useState(false); // true when viewing a finished submission
    const [surveyOpen, setSurveyOpen] = useState(false);
    const [surveyAssignmentId, setSurveyAssignmentId] = useState<string | null>(null);
    const [surveyedAssignments, setSurveyedAssignments] = useState<Set<string>>(new Set());
    const { user, authFetch } = useAuth();

    // Centralized data loader with simple throttling
    const lastLoadRef = useRef<number>(0);
    const loadingRef = useRef<boolean>(false);
    const loadData = useCallback(async (_reason?: 'initial' | 'focus' | 'visible' | 'interval' | 'manual') => {
        if (!user?.token) return;
        const now = Date.now();
        if (loadingRef.current) return;
        if (_reason === 'interval' && now - lastLoadRef.current < 10000) return; // throttle interval to >=10s
        loadingRef.current = true;
        setLoading(true);
        try {
            const [aRes, sRes, fRes] = await Promise.all([
                authFetch('/api/assignments?include=questions'),
                authFetch('/api/submissions?scope=mine'),
                authFetch('/api/feedback')
            ]);
            const aData = aRes.ok ? await aRes.json() : [];
            const sData = sRes.ok ? await sRes.json() : [];
            let fData: any[] = [];
            try { fData = fRes.ok ? await fRes.json() : []; } catch { /* ignore */ }
            setAssignments(Array.isArray(aData) ? aData : []);
            setSubmissions(Array.isArray(sData) ? sData : []);
            if (Array.isArray(fData)) {
                const set = new Set<string>();
                fData.forEach((r: any) => { if (r.assignmentId) set.add(r.assignmentId); });
                setSurveyedAssignments(set);
            }
        } catch { /* ignore for now */ }
        finally {
            setLoading(false);
            loadingRef.current = false;
            lastLoadRef.current = Date.now();
        }
    }, [user?.token, authFetch]);

    // Initial load
    useEffect(() => { void loadData('initial'); }, [loadData]);

    // Auto-refresh on window focus and when tab becomes visible
    useEffect(() => {
        function onFocus() { void loadData('focus'); }
        function onVis() { if (!document.hidden) void loadData('visible'); }
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onVis);
        return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVis); };
    }, [loadData]);

    // Light polling to pick up instructor changes without manual refresh
    useEffect(() => {
        if (!user?.token) return;
        const id = setInterval(() => { void loadData('interval'); }, 30000); // every 30s
        return () => clearInterval(id);
    }, [user?.token, loadData]);

    // A finished submission stays in history. The assignment stays open while attempts remain.
    const titleById = useMemo(() => new Map(assignments.map(a => [a.id, a.title])), [assignments]);
    const closedIds = useMemo(() => {
        const set = new Set<string>();
        assignments.forEach((a) => {
            const mine = (submissions || []).filter((s) => s.assignmentId === a.id);
            const open = canStartAssignmentAttempt(a.attemptsAllowed ?? 3, finishedAttemptCount(mine), mine.some((s) => s.status === 'In Progress'));
            if (!open && finishedAttemptCount(mine) > 0) set.add(a.id);
        });
        return set;
    }, [assignments, submissions]);
    const submittedTitles = useMemo(() => {
        const set = new Set<string>();
        assignments.forEach((a) => { if (closedIds.has(a.id)) set.add(a.title); });
        return set;
    }, [assignments, closedIds]);

    // Categorize assignments for dashboard
    const categorized = useMemo(() => {
        const byTitle = new Map<string, SubmissionApi[]>();
        (submissions || []).forEach(s => {
            const t = titleById.get(s.assignmentId);
            if (!t) return;
            if (!byTitle.has(t)) byTitle.set(t, []);
            byTitle.get(t)!.push(s);
        });
        const now = Date.now();
        function dueTime(d: string) { const t = parseDueMs(d); return Number.isNaN(t) ? Infinity : t; }
        const finishedTitles = new Set<string>();
        const inProgressTitles = new Set<string>();
        const overdueTitles = new Set<string>();

        assignments.forEach(a => {
            const subs = (submissions || []).filter(s => s.assignmentId === a.id);
            const hasFinished = closedIds.has(a.id);
            const hasInProgress = subs.some(s => s.status === 'In Progress');
            const isOverdue = dueTime(a.due) < now && !hasFinished && !canStartAssignmentAttempt(a.attemptsAllowed ?? 3, finishedAttemptCount(subs), hasInProgress);
            if (hasFinished) finishedTitles.add(a.title);
            else if (hasInProgress) inProgressTitles.add(a.title);
            if (isOverdue) overdueTitles.add(a.title);
        });

        const finished = assignments.filter(a => finishedTitles.has(a.title));
        const inProgress = assignments.filter(a => inProgressTitles.has(a.title) && !overdueTitles.has(a.title));
        const overdue = assignments.filter(a => overdueTitles.has(a.title));
        const pending = assignments.filter(a => !finishedTitles.has(a.title) && !inProgressTitles.has(a.title) && !overdueTitles.has(a.title));

        return { finished, inProgress, overdue, pending, finishedTitles, inProgressTitles };
    }, [assignments, submissions, closedIds]);

    // Track which assignments are fully attempted (each question has at least one submission by student)
    const fullyAttempted = useMemo(() => {
        const map = new Set<string>();
        assignments.forEach(a => {
            if (!a.questions || !a.questions.length) return; // no questions -> skip gating
            const needed = a.questions.length;
            let covered = 0;
            const seen = new Set<string>();
            submissions.forEach(s => {
                if (s.assignmentId === a.id) {
                    // we need per-question submissions; rely on question_submissions endpoint when opening player for detailed stats
                    // As a lightweight proxy: if there is at least one submission for the assignment per question count threshold.
                    covered = needed; // fallback: treat as covered when any submission exists
                }
            });
            if (covered >= needed) map.add(a.id);
        });
        return map;
    }, [assignments, submissions]);

    // Auto-open survey only when finished, unsurveyed, fullyAttempted, and eligible
    useEffect(() => {
        let cancelled = false;
        (async () => {
            // Iterate candidates deterministically; pre-check eligibility via API to avoid flash open+close
            const newlySurveyed: string[] = [];
            for (const a of categorized.finished) {
                if (surveyedAssignments.has(a.id)) continue;
                if (!fullyAttempted.has(a.id)) continue;
                try {
                    const res = await authFetch(`/api/feedback?assignmentId=${encodeURIComponent(a.id)}`);
                    if (!res.ok) continue;
                    const data = await res.json().catch(() => null);
                    if (cancelled) return;
                    if (data && data.notEligible) {
                        // Never show for this assignment; mark as surveyed to suppress
                        newlySurveyed.push(a.id);
                        continue;
                    }
                    // Eligible: open survey for this assignment
                    setSurveyAssignmentId(a.id);
                    setSurveyOpen(true);
                    return;
                } catch {
                    // ignore network errors; try next candidate
                    continue;
                }
            }
            if (newlySurveyed.length) {
                // Batch update to avoid multiple renders/loops; use functional set to avoid stale closure
                setSurveyedAssignments(prev => new Set([...prev, ...newlySurveyed]));
            }
        })();
        return () => { cancelled = true; };
    }, [categorized.finished, surveyedAssignments, fullyAttempted, authFetch]);

    function onSurveyClosed() {
        if (surveyAssignmentId) {
            setSurveyedAssignments(new Set([...surveyedAssignments, surveyAssignmentId]));
        }
        setSurveyOpen(false);
        setSurveyAssignmentId(null);
    }

    const nearestDueDays = useMemo(() => {
        const now = Date.now();
        let minDays = Infinity;
        assignments.forEach(a => {
            // Skip finished assignments
            if (categorized.finishedTitles.has(a.title)) return;
            const t = parseDueMs(a.due);
            if (Number.isNaN(t)) return;
            const days = Math.ceil((t - now) / (1000 * 60 * 60 * 24));
            if (days < minDays) minDays = days;
        });
        return minDays === Infinity ? 0 : minDays;
    }, [assignments, categorized.finishedTitles]);

    const nearestDueTone: Tone = useMemo(() => {
        const d = nearestDueDays;
        if (d < 3) return 'error';
        if (d <= 7) return 'warning';
        return 'info';
    }, [nearestDueDays]);

    async function runGrade() {
        setGrading(true);
        const res = await simulateCppGrade(sql);
        setGrade(res.grade);
        setFeedback(res.feedback);
        if (res.rubric && typeof res.rubric === 'object') {
            const anyR: any = res.rubric;
            const mapped = {
                syntax: (typeof anyR.syntax === 'number' ? anyR.syntax : (typeof anyR.correctness === 'number' ? anyR.correctness / 100 : 0)),
                semantics: (typeof anyR.semantics === 'number' ? anyR.semantics : (typeof anyR.style === 'number' ? anyR.style / 100 : 0)),
                results: (typeof anyR.results === 'number' ? anyR.results : (typeof anyR.efficiency === 'number' ? anyR.efficiency / 100 : 0)),
                absent: anyR.absent || {}
            };
            setRubric(mapped);
        } else {
            setRubric({ syntax: 0, semantics: 0, results: 0 });
        }
        setGrading(false);
    }

    const header = (title: string, hint?: string) => (
        <Box sx={{ mb: 1.5 }}>
            <Typography variant="h6">{title}</Typography>
            {hint ? <Typography variant="body2" color="text.secondary">{hint}</Typography> : null}
        </Box>
    );

    function openAssignment(aId: string) { setPlayerAssignmentId(aId); setReviewMode(false); }
    // Helper to navigate AppShell to the Assignments page
    function goToAssignments() {
        try {
            window.dispatchEvent(new CustomEvent('appshell:navigate', { detail: { id: 's-assignments' } }));
        } catch { /* ignore */ }
    }
    // From dashboard tiles, jump to Assignments page and open the player
    function openFromDashboard(aId?: string, seedSql?: string) {
        if (aId) setPlayerAssignmentId(aId);
        else if (seedSql) { setSql(seedSql); setEditorOpen(true); }
        goToAssignments();
    }

    async function refreshSubmissions() {
        if (!user?.token) return;
        try {
            const res = await authFetch('/api/submissions?scope=mine');
            const data = await res.json();
            setSubmissions(Array.isArray(data) ? data : []);
        } catch { /* ignore */ }
    }

    return (
        <Box sx={{ display: 'grid', gap: 2 }}>
            {/* Dashboard */}
            {active === 's-dash' && (
                <PageCard
                    headerTitle={m.student.dashboard}
                    headerProps={{ height: 56 }}
                    headerActions={<HeaderActions actions={[{ key: 'refresh-dash', label: m.common.refresh, ariaLabel: m.student.refresh, icon: <RefreshIcon fontSize='small' />, onClick: () => { void loadData('manual'); } }]} />}
                    headerActionsVariant='plain'
                >
                    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: 'repeat(3,1fr)', xs: '1fr' } }}>
                        <StatCard icon={AssignmentTurnedInIcon} label={m.student.totalAssignments} value={assignments.length} tone="secondary" />
                        <StatCard icon={TimerIcon} label={m.student.nearestDue} value={nearestDueDays} postfix={ruWord(nearestDueDays, 'день', 'дня', 'дней')} tone={nearestDueTone} />
                        <StatCard icon={CheckCircleIcon} label={m.student.finished} value={categorized.finished.length} />
                    </Box>

                    {categorized.overdue.length > 0 && (
                        <Card sx={{ mt: 2, borderColor: 'error.main' }}>
                            <CardHeader title={<Typography variant="subtitle1" sx={{ color: 'error.main' }}>{m.student.overdue}</Typography>} subheader={<Typography variant="caption" color="text.secondary">{m.student.overdueHelp}</Typography>} />
                            <CardContent>
                                <AssignmentsGrid openEditor={(seed, aId) => openFromDashboard(aId, seed)} assignments={categorized.overdue} submittedTitles={categorized.finishedTitles} inProgressTitles={categorized.inProgressTitles} />
                            </CardContent>
                        </Card>
                    )}

                    {categorized.inProgress.length > 0 && (
                        <Card sx={{ mt: 2 }}>
                            <CardHeader title={<Typography variant="subtitle1">{m.student.inProgress}</Typography>} subheader={<Typography variant="caption" color="text.secondary">{m.student.inProgressHelp}</Typography>} />
                            <CardContent>
                                <AssignmentsGrid openEditor={(seed, aId) => openFromDashboard(aId, seed)} assignments={categorized.inProgress} submittedTitles={categorized.finishedTitles} inProgressTitles={categorized.inProgressTitles} />
                            </CardContent>
                        </Card>
                    )}

                    {categorized.pending.length > 0 && (
                        <Card sx={{ mt: 2 }}>
                            <CardHeader title={<Typography variant="subtitle1">{m.student.pending}</Typography>} subheader={<Typography variant="caption" color="text.secondary">{m.student.pendingHelp}</Typography>} />
                            <CardContent>
                                <AssignmentsGrid openEditor={(seed, aId) => openFromDashboard(aId, seed)} assignments={categorized.pending} submittedTitles={categorized.finishedTitles} inProgressTitles={categorized.inProgressTitles} />
                            </CardContent>
                        </Card>
                    )}

                    {categorized.finished.length > 0 && (
                        <Card sx={{ mt: 2 }}>
                            <CardHeader title={<Typography variant="subtitle1">{m.student.finishedCard}</Typography>} subheader={<Typography variant="caption" color="text.secondary">{m.student.finishedHelp}</Typography>} />
                            <CardContent>
                                <AssignmentsGrid openEditor={(seed, aId) => openFromDashboard(aId, seed)} assignments={categorized.finished} submittedTitles={categorized.finishedTitles} inProgressTitles={categorized.inProgressTitles} />
                            </CardContent>
                        </Card>
                    )}
                </PageCard>
            )}

            {/* Assignments */}
            {active === 's-assignments' && (
                <PageCard
                    headerTitle={(() => {
                        const open = assignments.find((item) => item.id === playerAssignmentId);
                        if (!open) return m.student.assignments;
                        const chosen = open.variantId ? open.variants?.find((item) => item.id === open.variantId) : (open.variants?.length === 1 ? open.variants[0] : null);
                        const number = variantPublicNumber(chosen?.label);
                        return number ? `${open.title} · ${m.variants.numberTitle(number)}` : open.title;
                    })()}
                    headerProps={{ height: 56 }}
                    headerActions={<HeaderActions actions={[{ key: 'refresh-assign', label: m.common.refresh, ariaLabel: m.student.refreshAssignments, icon: <RefreshIcon fontSize='small' />, onClick: () => { void loadData('manual'); } }]} />}
                    headerActionsVariant='plain'
                >
                    {playerAssignmentId ? (
                        reviewMode ? (
                            <StudentSubmissionReview
                                assignmentId={playerAssignmentId}
                                onClose={() => { setPlayerAssignmentId(null); setReviewMode(false); refreshSubmissions(); }}
                            />
                        ) : (
                            <StudentAssignmentPlayer
                                assignmentId={playerAssignmentId}
                                onClose={() => { setPlayerAssignmentId(null); refreshSubmissions(); }}
                                onSubmitted={() => { refreshSubmissions(); setReviewMode(true); }}
                            />
                        )
                    ) : (
                        <AssignmentsGrid openEditor={(seed, aId) => { if (aId) { openAssignment(aId); } else { setSql(seed || sql); setEditorOpen(true); } }} assignments={assignments} submittedTitles={submittedTitles} inProgressTitles={categorized.inProgressTitles} highlightOverdueBorder />
                    )}
                </PageCard>
            )}

            {/* Submissions */}
            {active === 's-submissions' && (
                <PageCard
                    headerTitle={m.student.submissions}
                    headerProps={{ height: 56 }}
                    headerActions={<HeaderActions actions={[{ key: 'refresh-subs', label: m.common.refresh, ariaLabel: m.student.refreshSubmissions, icon: <RefreshIcon fontSize='small' />, onClick: () => { void loadData('manual'); } }]} />}
                    headerActionsVariant='plain'
                >
                    {playerAssignmentId ? (
                        reviewMode ? (
                            <StudentSubmissionReview
                                assignmentId={playerAssignmentId}
                                onClose={() => { setPlayerAssignmentId(null); setReviewMode(false); refreshSubmissions(); }}
                            />
                        ) : (
                            <StudentAssignmentPlayer
                                assignmentId={playerAssignmentId}
                                onClose={() => { setPlayerAssignmentId(null); refreshSubmissions(); }}
                                onSubmitted={() => { refreshSubmissions(); setReviewMode(true); }}
                            />
                        )
                    ) : (
                        <StudentSubmissions
                            rows={submissions}
                            onOpenAssignment={(title) => {
                                const target = assignments.find(a => a.title === title);
                                if (!target) return;
                                setPlayerAssignmentId(target.id);
                                const targetId = target.id;
                                const mine = submissions.filter(s => s.assignmentId === targetId);
                                const open = canStartAssignmentAttempt(target.attemptsAllowed ?? 3, finishedAttemptCount(mine), mine.some(s => s.status === 'In Progress'));
                                setReviewMode(!open && finishedAttemptCount(mine) > 0);
                            }}
                        />
                    )}
                </PageCard>
            )}

            {/* Profile */}
            {active === 's-profile' && (
                <PageCard
                    headerTitle={m.student.profile}
                    headerProps={{ height: 56 }}
                    headerActions={<HeaderActions actions={[]} />}
                    headerActionsVariant='plain'
                >
                    <StudentProfile />
                </PageCard>
            )}

            {/* Fallback */}
            {!['s-dash', 's-assignments', 's-submissions', 's-profile'].includes(active) && (
                <Typography variant="body2" color="text.secondary">{m.student.pickSidebar}</Typography>
            )}

            {/* Editor dialog lives here so it can be opened from any page */}
            <EditorDialog
                open={editorOpen}
                setOpen={setEditorOpen}
                sql={sql}
                setSql={setSql}
                grading={grading}
                grade={grade}
                feedback={feedback}
                rubric={rubric}
                onRun={runGrade}
            />
            <FeedbackSurveyDialog
                open={surveyOpen}
                assignmentId={surveyAssignmentId}
                assignmentTitle={assignments.find(a => a.id === surveyAssignmentId)?.title || null}
                onClose={onSurveyClosed}
                authFetch={authFetch}
            />
        </Box>
    );
}
