'use client';
import { Fragment, useEffect, useState, useRef, useMemo } from 'react';
import { Avatar, Box, Button, Chip, Snackbar, Alert, Table, TableBody, TableCell, TableHead, TableRow, TableSortLabel, TextField, Stack, IconButton, Tooltip, Typography, Switch, FormControlLabel, Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import RefreshIcon from '@mui/icons-material/Refresh';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import DeleteIcon from '@mui/icons-material/Delete';
import LinkIcon from '@mui/icons-material/Link';
import CancelIcon from '@mui/icons-material/CancelOutlined';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import Papa from 'papaparse';
import PageCard from '@/components/PageCard';
import StatsView from '@/features/student/StatsView';
import HeaderActions from '@/components/HeaderActions';
import { useAuth } from '@/features/auth/AuthProvider';
import type { RosterEntry, InviteResponse, Assignment, Submission } from '@/lib/types';
import { m as ru, uiError, statusLabel, formatDateTimeDDMMYYYYHHmm, formatNumber } from '@/i18n';

export default function ClassRoster() {
    const { authFetch, user } = useAuth();
    const [rows, setRows] = useState<RosterEntry[]>([]);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string>('');
    const [err, setErr] = useState<string>('');

    const [lastName, setLastName] = useState('');
    const [firstName, setFirstName] = useState('');
    const [patronymic, setPatronymic] = useState('');
    const [personalNumber, setPersonalNumber] = useState('');
    const [groupNumber, setGroupNumber] = useState('');
    const [editRow, setEditRow] = useState<RosterEntry | null>(null);
    // hidden file input ref for import CSV
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [newPreview, setNewPreview] = useState('');
    const [newPhoto, setNewPhoto] = useState<{ image: string; contentType: string } | null>(null);
    const [editPreview, setEditPreview] = useState('');
    const [editPhoto, setEditPhoto] = useState<{ image: string; contentType: string } | null>(null);
    const [editRemovePhoto, setEditRemovePhoto] = useState(false);
    const [search, setSearch] = useState('');
    const [showRemoved, setShowRemoved] = useState(false);
    type RosterSortKey = 'groupNumber' | 'lastName' | 'firstName' | 'patronymic' | 'personalNumber' | 'status';
    const [sortKey, setSortKey] = useState<RosterSortKey>('groupNumber');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
    // Map rosterId -> latest invite (to surface expiry state)
    const [invitesByRoster, setInvitesByRoster] = useState<Record<string, InviteResponse>>({});
    const [exportingCsv, setExportingCsv] = useState(false);

    function statusText(entry: RosterEntry) {
        if (entry.status === 'Invited') {
            const inv = invitesByRoster[entry.id];
            if (inv?.expiresAt && !inv.usedAt && Date.now() > new Date(inv.expiresAt).getTime()) return ru.roster.expired;
        }
        return statusLabel(entry.status);
    }
    function toggleSort(key: RosterSortKey) {
        if (sortKey === key) setSortDir((dir) => dir === 'asc' ? 'desc' : 'asc');
        else { setSortKey(key); setSortDir('asc'); }
    }
    const rowsToShow = useMemo(() => {
        const q = search.trim().toLowerCase();
        const base = showRemoved ? rows : rows.filter(r => r.status !== 'Removed');
        const filtered = !q ? base : base.filter(r => [r.name, r.lastName, r.firstName, r.patronymic, r.personalNumber, r.groupNumber, statusText(r)].some(v => (v || '').toLowerCase().includes(q)));
        const valueOf = (entry: RosterEntry, key: RosterSortKey) => {
            if (key === 'status') return statusText(entry);
            if (key === 'lastName') return entry.lastName || entry.name || '';
            return entry[key] || '';
        };
        const compare = (a: RosterEntry, b: RosterEntry, key: RosterSortKey) => valueOf(a, key).localeCompare(valueOf(b, key), 'ru', { numeric: true, sensitivity: 'base' });
        return filtered.slice().sort((a, b) => {
            const group = (a.groupNumber || '').localeCompare(b.groupNumber || '', 'ru', { numeric: true, sensitivity: 'base' });
            if (group !== 0) return group;
            const primary = compare(a, b, sortKey);
            if (primary !== 0) return sortDir === 'asc' ? primary : -primary;
            const tieKey: RosterSortKey = sortKey === 'lastName' ? 'groupNumber' : 'lastName';
            return compare(a, b, tieKey);
        });
    }, [rows, search, showRemoved, invitesByRoster, sortKey, sortDir]);

    async function load() {
        try {
            setBusy(true);
            const res = await authFetch('/api/roster');
            const data = await res.json();
            if (Array.isArray(data)) {
                // Filter out Removed so they don't block re-adds
                setRows(data);
            }
            // Also fetch latest invites for instructor/TA to mark expired
            if (isInstructor || isTA) {
                try {
                    const ir = await authFetch('/api/invites');
                    const invites = await ir.json();
                    if (Array.isArray(invites)) {
                        const map: Record<string, InviteResponse> = {};
                        for (const inv of invites) {
                            const existing = map[inv.rosterId];
                            // Keep the most recent (assume array sorted newest first from API)
                            if (!existing) map[inv.rosterId] = inv;
                        }
                        setInvitesByRoster(map);
                    }
                } catch (e: any) {
                    // Non-fatal; just skip marking expiry
                }
            }
        } catch (e: any) { setErr(uiError(e, ru.errors.loadRoster)); } finally { setBusy(false); }
    }
    // Initial load
    useEffect(() => { load(); }, []);

    useEffect(() => {
        if (!editRow?.id || editPhoto || editRemovePhoto) return;
        let cancelled = false;
        let objectUrl = '';
        (async () => {
            try {
                const res = await authFetch(`/api/roster/photo?id=${encodeURIComponent(editRow.id)}`);
                if (!res.ok) { if (!cancelled) setEditPreview(''); return; }
                const blob = await res.blob();
                if (!blob.size || cancelled) return;
                objectUrl = URL.createObjectURL(blob);
                setEditPreview(objectUrl);
            } catch { if (!cancelled) setEditPreview(''); }
        })();
        return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [editRow?.id, editPhoto, editRemovePhoto, authFetch]);

    // Polling & focus/visibility-based refresh
    const pollRef = useRef<number | null>(null);
    const stopPolling = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
    const startPolling = () => {
        stopPolling();
        // Poll every 20s while component is mounted & tab visible
        pollRef.current = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                load();
            }
        }, 20000);
    };
    useEffect(() => {
        startPolling();
        function onVisibility() { if (document.visibilityState === 'visible') load(); }
        function onFocus() { load(); }
        window.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('focus', onFocus);
        return () => {
            stopPolling();
            window.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('focus', onFocus);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function addOne() {
        if (!lastName.trim() || !firstName.trim() || !personalNumber.trim() || !groupNumber.trim()) { setErr(ru.roster.requiredFields); return; }
        try {
            setBusy(true);
            const res = await authFetch('/api/roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lastName: lastName.trim(), firstName: firstName.trim(), patronymic: patronymic.trim(), personalNumber: personalNumber.trim(), groupNumber: groupNumber.trim() }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data?.error || 'Failed');
            const created = Array.isArray(data) ? data[0] : null;
            if (newPhoto && created?.id) {
                const photoRes = await authFetch('/api/roster/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: created.id, image: newPhoto.image, contentType: newPhoto.contentType }) });
                if (!photoRes.ok) {
                    const photoError = await photoRes.json().catch(() => ({}));
                    throw new Error(photoError?.error || 'photo required');
                }
            }
            setLastName(''); setFirstName(''); setPatronymic(''); setPersonalNumber(''); setGroupNumber('');
            setNewPreview(''); setNewPhoto(null);
            setNote(ru.roster.added);
            await load();
        } catch (e: any) { setErr(uiError(e, ru.errors.addRoster)); } finally { setBusy(false); }
    }

    async function remove(id: string) {
        try {
            setBusy(true);
            const res = await authFetch(`/api/roster?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (res.ok) setRows((r) => r.filter((x) => x.id !== id)); else setErr(uiError('Delete failed', ru.errors.deleteRoster));
        } catch (e: any) { setErr(uiError(e, ru.errors.deleteRoster)); } finally { setBusy(false); }
    }

    async function onTxt(evt: React.ChangeEvent<HTMLInputElement>) {
        const file = evt.target.files?.[0];
        if (!file) return;
        setBusy(true);
        setErr('');
        try {
            const text = await file.text();
            const res = await authFetch('/api/roster/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data?.error || 'Failed');
            const count = Array.isArray(data?.rows) ? data.rows.length : 0;
            setNote(ru.roster.imported(count));
            if (Array.isArray(data?.errors) && data.errors.length) setErr(data.errors.join(' '));
            await load();
        } catch (err: unknown) {
            setErr(uiError(err, ru.roster.importFailed));
        } finally {
            setBusy(false);
            evt.target.value = '';
        }
    }

    function readCadetPhoto(file: File, apply: (photo: { image: string; contentType: string }, preview: string) => void) {
        const name = file.name.toLowerCase();
        const contentType = file.type === 'image/jpg' || name.endsWith('.jpg') || name.endsWith('.jpeg') ? 'image/jpeg'
            : file.type === 'image/png' || name.endsWith('.png') ? 'image/png'
            : file.type === 'image/webp' || name.endsWith('.webp') ? 'image/webp'
            : file.type;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) { setErr(ru.roster.photoType); return; }
        const image = new Image();
        const local = URL.createObjectURL(file);
        image.onload = () => {
            const max = 640;
            const scale = Math.min(1, max / Math.max(image.width || 1, image.height || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round((image.width || 1) * scale));
            canvas.height = Math.max(1, Math.round((image.height || 1) * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) { URL.revokeObjectURL(local); setErr(ru.roster.photoType); return; }
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const preview = canvas.toDataURL('image/jpeg', 0.82);
            URL.revokeObjectURL(local);
            apply({ image: preview.replace(/^data:[^;]+;base64,/, ''), contentType: 'image/jpeg' }, preview);
            setErr('');
        };
        image.onerror = () => { URL.revokeObjectURL(local); setErr(ru.roster.photoType); };
        image.src = local;
    }

    async function exportLinks() {
        try {
            setBusy(true);
            const res = await authFetch('/api/roster/export');
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data?.error || 'Failed');
            }
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'studenty-ssylki.txt';
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            setNote(ru.roster.linkReady);
            await load();
        } catch (e: unknown) {
            setErr(uiError(e, ru.roster.exportFailed));
        } finally {
            setBusy(false);
        }
    }

    async function saveEdit() {
        if (!editRow) return;
        try {
            setBusy(true);
            const res = await authFetch('/api/roster', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: editRow.id, lastName: editRow.lastName, firstName: editRow.firstName, patronymic: editRow.patronymic, personalNumber: editRow.personalNumber, groupNumber: editRow.groupNumber }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data?.error || 'Failed');
            if (editRemovePhoto) {
                const cleared = await authFetch(`/api/roster/photo?id=${encodeURIComponent(editRow.id)}`, { method: 'DELETE' });
                if (!cleared.ok && cleared.status !== 404) {
                    const photoError = await cleared.json().catch(() => ({}));
                    throw new Error(photoError?.error || 'photo required');
                }
            } else if (editPhoto) {
                const photoRes = await authFetch('/api/roster/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: editRow.id, image: editPhoto.image, contentType: editPhoto.contentType }) });
                if (!photoRes.ok) {
                    const photoError = await photoRes.json().catch(() => ({}));
                    throw new Error(photoError?.error || 'photo required');
                }
            }
            setEditRow(null);
            setEditPreview(''); setEditPhoto(null); setEditRemovePhoto(false);
            setNote(ru.common.save);
            await load();
        } catch (e: unknown) {
            setErr(uiError(e, ru.errors.updateRoster));
        } finally {
            setBusy(false);
        }
    }


    async function createInvite(row: RosterEntry) {
        try {
            setBusy(true);
            const res = await authFetch('/api/invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rosterId: row.id, reset: true }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data?.error || 'Failed to create invite');
            const link = data?.link as string;
            // Optimistically mark as Invited
            await load();
            // Try to copy to clipboard; provide a manual fallback
            try {
                await navigator.clipboard.writeText(link);
            } catch {
                // Fallback: show a prompt so user can copy manually
                try { window.prompt(ru.roster.copyPrompt, link); } catch { /* ignore */ }
            }
            setNote(ru.roster.linkReady);
        } catch (e: any) {
            setErr(uiError(e, ru.errors.invite));
        } finally {
            setBusy(false);
        }
    }

    async function cancelInvite(row: RosterEntry) {
        try {
            setBusy(true);
            const res = await authFetch('/api/invites/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rosterId: row.id }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data?.error || 'Failed to cancel invite');
            setRows(r => r.map(x => x.id === row.id ? { ...x, status: 'Pending' } as RosterEntry : x));
            setNote(ru.roster.canceled);
        } catch (e: any) {
            setErr(uiError(e, ru.errors.cancelInvite));
        } finally {
            setBusy(false);
        }
    }

    async function copyInviteLink(row: RosterEntry) {
        try {
            setBusy(true);
            const res = await authFetch(`/api/invites?rosterId=${encodeURIComponent(row.id)}`);
            const data = await res.json();
            if (!res.ok) throw new Error(uiError(data?.error || 'Failed to fetch invite', ru.errors.fetchInvite));
            const invite = Array.isArray(data) ? data[0] : data;
            const link = invite?.link as string | undefined;
            if (!link) {
                // Attempt a refresh to pick up latest status and links
                await load();
                setErr(ru.roster.linkUnavailable);
                return;
            }
            try {
                await navigator.clipboard.writeText(link);
            } catch {
                try { window.prompt(ru.roster.copyPrompt, link); } catch { /* ignore */ }
            }
            setNote(ru.roster.copied);
        } catch (e: any) {
            setErr(uiError(e, ru.roster.copyFailed));
        } finally {
            setBusy(false);
        }
    }

    async function exportRosterCsv() {
        if (exportingCsv) return;
        if (!user?.token) { setErr(uiError('You are not authenticated.', ru.errors.generic)); return; }
        try {
            setExportingCsv(true);
            setErr('');
            const [assignmentsRes, submissionsRes] = await Promise.all([
                authFetch('/api/assignments'),
                authFetch('/api/submissions')
            ]);
            if (!assignmentsRes.ok) throw new Error(uiError('Failed to load assignments', ru.errors.loadAssignments));
            if (!submissionsRes.ok) throw new Error(uiError('Failed to load submissions', ru.errors.loadSubmissions));
            const assignmentsJson: unknown = await assignmentsRes.json();
            const submissionsJson: unknown = await submissionsRes.json();
            const assignmentsList = (Array.isArray(assignmentsJson) ? assignmentsJson : []) as Assignment[];
            const publishedAssignments = assignmentsList.filter((a) => a && a.id && a.published !== false);
            const activeAssignments = publishedAssignments.length ? publishedAssignments : assignmentsList.filter((a) => a && a.id);
            const assignmentLookup = new Map<string, Assignment>();
            activeAssignments.forEach((assignment) => { if (assignment?.id) assignmentLookup.set(String(assignment.id), assignment); });
            const assignmentIds = Array.from(assignmentLookup.keys());
            const submissionsList = (Array.isArray(submissionsJson) ? submissionsJson : []) as Submission[];
            const attemptedByStudent = new Map<string, Set<string>>();
            const completedByStudent = new Map<string, Set<string>>();
            submissionsList.forEach((submission) => {
                const studentKey = typeof submission?.student === 'string' ? submission.student.trim().toLowerCase() : '';
                const assignmentId = submission?.assignmentId ? String(submission.assignmentId) : '';
                if (!studentKey || !assignmentId || !assignmentLookup.has(assignmentId)) return;
                if (!attemptedByStudent.has(studentKey)) attemptedByStudent.set(studentKey, new Set());
                attemptedByStudent.get(studentKey)!.add(assignmentId);
                const hasGrade = typeof submission?.grade === 'number' && Number.isFinite(submission.grade);
                if (hasGrade) {
                    if (!completedByStudent.has(studentKey)) completedByStudent.set(studentKey, new Set());
                    completedByStudent.get(studentKey)!.add(assignmentId);
                }
            });

            const totalAssignments = assignmentIds.length;
            const dataset = rows.map((entry) => {
                const studentKeys = [entry.personalNumber, entry.email, entry.name].map((v) => (v || '').trim().toLowerCase()).filter(Boolean);
                const attemptedSet = new Set<string>();
                const completedSet = new Set<string>();
                studentKeys.forEach((key) => {
                    (attemptedByStudent.get(key) || new Set<string>()).forEach((id) => attemptedSet.add(id));
                    (completedByStudent.get(key) || new Set<string>()).forEach((id) => completedSet.add(id));
                });
                const attemptedIds = Array.from(attemptedSet);
                const completedIds = Array.from(completedSet);
                const completedTitles = completedIds.map((id) => assignmentLookup.get(id)?.title || id);
                const attemptedInProgressTitles = attemptedIds
                    .filter((id) => !completedSet.has(id))
                    .map((id) => assignmentLookup.get(id)?.title || id);
                const missingAssignments = totalAssignments
                    ? assignmentIds.filter((id) => !completedSet.has(id))
                    : [];
                const missingTitles = missingAssignments.map((id) => assignmentLookup.get(id)?.title || id);
                const completionRate = totalAssignments ? formatNumber((completedSet.size / totalAssignments) * 100, 1) : ru.roster.na;
                const missingCount = totalAssignments ? totalAssignments - completedSet.size : 0;
                const overallStatus = totalAssignments === 0
                    ? ru.roster.noAssignments
                    : completedSet.size === totalAssignments
                        ? ru.roster.complete
                        : completedSet.size > 0
                            ? ru.roster.partial
                            : ru.roster.noSubmissions;
                return {
                    [ru.roster.lastName]: entry.lastName || entry.name || '',
                    [ru.roster.firstName]: entry.firstName || '',
                    [ru.roster.patronymic]: entry.patronymic || '',
                    [ru.roster.personalNumber]: entry.personalNumber || '',
                    [ru.roster.group]: entry.groupNumber || '',
                    [ru.roster.csv.rosterStatus]: statusLabel(entry.status) || ru.roster.unknown,
                    [ru.roster.csv.published]: totalAssignments,
                    [ru.roster.csv.attempted]: attemptedSet.size,
                    [ru.roster.csv.completed]: completedSet.size,
                    [ru.roster.csv.missing]: missingCount,
                    [ru.roster.csv.rate]: completionRate,
                    [ru.roster.csv.progress]: overallStatus,
                    [ru.roster.csv.completedList]: completedTitles.join('; '),
                    [ru.roster.csv.inProgress]: attemptedInProgressTitles.join('; '),
                    [ru.roster.csv.missingList]: missingTitles.join('; '),
                };
            });

            if (!dataset.length) {
                setErr(ru.roster.exportEmpty);
                return;
            }

            const csv = Papa.unparse(dataset);
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            const dateLabel = new Date().toISOString().split('T')[0];
            link.href = url;
            link.setAttribute('download', `roster-progress-${dateLabel}.csv`);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            setNote(ru.roster.exported);
        } catch (e: any) {
            setErr(uiError(e, ru.roster.exportFailed));
        } finally {
            setExportingCsv(false);
        }
    }

    const isInstructor = user?.role === 'instructor';
    const isTA = user?.role === 'student' && !!user?.evaluator;
    const headerActions = (
        <>
            <HeaderActions
                actions={[
                    // Instructors and TAs can import
                    ...((isInstructor || isTA) ? [{
                        key: 'import',
                        label: ru.roster.import,
                        ariaLabel: ru.roster.fileHelp,
                        icon: <UploadFileIcon fontSize='small' />,
                        onClick: () => { inputRef.current?.click(); },
                    }] : []),
                    ...(isInstructor ? [{
                        key: 'links',
                        label: ru.roster.exportLinks,
                        ariaLabel: ru.roster.exportLinks,
                        icon: <LinkIcon fontSize='small' />,
                        onClick: () => { void exportLinks(); },
                        disabled: busy,
                    }] : []),
                    ...(isInstructor ? [{
                        key: 'export',
                        label: exportingCsv ? ru.roster.exporting : ru.roster.export,
                        ariaLabel: ru.roster.exportTip,
                        icon: <FileDownloadIcon fontSize='small' />,
                        onClick: () => exportRosterCsv(),
                        disabled: busy || exportingCsv || rows.length === 0,
                    }] : []),
                    {
                        key: 'refresh',
                        ariaLabel: ru.roster.refresh,
                        label: ru.common.refresh,
                        icon: <RefreshIcon fontSize='small' />,
                        onClick: () => load(),
                        disabled: busy || exportingCsv,
                    }
                ]}
            />
            {(isInstructor || isTA) && <input ref={inputRef} hidden accept='.txt,text/plain' type='file' onChange={onTxt} />}
        </>
    );

    return (
        <PageCard headerTitle={ru.roster.title} headerProps={{ height: 56 }} headerActions={headerActions} headerActionsVariant='plain' loadingProgress={busy || exportingCsv}>
            <Box sx={{ p: { xs: 1.5, md: 2 } }}>
                <Box sx={{ mb: 2 }}><StatsView instructor /></Box>
                {(isInstructor || isTA) && (
                    <Box sx={{ mb: 2 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{ru.roster.fileHelp}</Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
                        <Avatar src={newPreview || undefined} alt={ru.roster.photo} sx={{ width: 64, height: 64, bgcolor: 'secondary.main' }} />
                        <Box>
                            <Typography variant="body2">{ru.roster.photoFor([lastName, firstName, patronymic].map((part) => part.trim()).filter(Boolean).join(' '))}</Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{ru.roster.photoHint}</Typography>
                            <Button size="small" component="label" sx={{ mt: .5, mr: 1 }}>{newPreview ? ru.roster.photoReplace : ru.roster.photoAdd}
                                <input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) readCadetPhoto(file, (photo, preview) => { setNewPhoto(photo); setNewPreview(preview); }); }} />
                            </Button>
                            {newPreview && <Button size="small" color="inherit" onClick={() => { setNewPhoto(null); setNewPreview(''); }}>{ru.roster.photoRemove}</Button>}
                        </Box>
                    </Box>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'flex-end' }} sx={{ flexWrap: 'wrap' }}>
                        <TextField size="small" label={ru.roster.lastName} value={lastName} onChange={(e) => setLastName(e.target.value)} />
                        <TextField size="small" label={ru.roster.firstName} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                        <TextField size="small" label={ru.roster.patronymic} value={patronymic} onChange={(e) => setPatronymic(e.target.value)} />
                        <TextField size="small" label={ru.roster.personalNumber} value={personalNumber} onChange={(e) => setPersonalNumber(e.target.value)} />
                        <TextField size="small" label={ru.roster.group} value={groupNumber} onChange={(e) => setGroupNumber(e.target.value)} />
                        <Button variant="contained" startIcon={<PersonAddIcon />} onClick={addOne} disabled={busy} sx={{ whiteSpace: 'normal' }}>{ru.roster.add}</Button>
                    </Stack>
                    </Box>
                )}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="flex-end" sx={{ mb: 1 }}>
                    <TextField
                        size="small"
                        label={ru.roster.search}
                        type="search"
                        placeholder={ru.roster.searchPh}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        InputProps={{
                            endAdornment: search ? (
                                <IconButton aria-label={ru.roster.clear} size="small" onClick={() => setSearch('')}>
                                    <CancelIcon fontSize="small" />
                                </IconButton>
                            ) : undefined,
                        }}
                        sx={{ width: { xs: '100%', sm: 300 } }}
                    />
                    {user?.role === 'instructor' && (
                        <FormControlLabel
                            control={<Switch size="small" checked={showRemoved} onChange={(_, checked) => setShowRemoved(checked)} />}
                            label={ru.roster.showRemoved}
                            sx={{ whiteSpace: 'normal', mr: 0 }}
                        />
                    )}
                </Stack>
                <Table size="small" sx={{ '& .MuiTableCell-root': { py: 0.25, px: 1, whiteSpace: 'nowrap' }, '& .MuiChip-root': { height: 22 }, '& .MuiFormControlLabel-root': { mr: 0 } }}>
                    <TableHead>
                        <TableRow>
                            <TableCell width={56}>#</TableCell>
                            {([
                                ['groupNumber', ru.roster.group],
                                ['lastName', ru.roster.lastName],
                                ['firstName', ru.roster.firstName],
                                ['patronymic', ru.roster.patronymic],
                                ['personalNumber', ru.roster.personalNumber],
                                ['status', ru.roster.status],
                            ] as Array<[RosterSortKey, string]>).map(([key, label]) => (
                                <TableCell key={key} sx={{ whiteSpace: 'normal' }}>
                                    <TableSortLabel active={sortKey === key} direction={sortKey === key ? sortDir : 'asc'} onClick={() => toggleSort(key)}>{label}</TableSortLabel>
                                </TableCell>
                            ))}
                            {user?.role === 'instructor' && <TableCell sx={{ whiteSpace: 'normal' }}>{ru.roster.privileges}</TableCell>}
                            <TableCell align="right" sx={{ whiteSpace: 'normal' }}>{ru.roster.actions}</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {rowsToShow.map((r, idx) => {
                            const group = (r.groupNumber || '').trim() || '—';
                            const prev = idx > 0 ? ((rowsToShow[idx - 1].groupNumber || '').trim() || '—') : '';
                            return (
                            <Fragment key={r.id}>
                            {group !== prev && (
                                <TableRow key={`group-${group}`}>
                                    <TableCell colSpan={isInstructor ? 9 : 8} sx={{ bgcolor: 'action.hover', fontWeight: 700, whiteSpace: 'normal' }}>{ru.reviews.group(group)}</TableCell>
                                </TableRow>
                            )}
                            <TableRow hover>
                                <TableCell>{idx + 1}</TableCell>
                                <TableCell>{r.groupNumber || '—'}</TableCell>
                                <TableCell>{r.lastName || r.name}</TableCell>
                                <TableCell>{r.firstName || '—'}</TableCell>
                                <TableCell>{r.patronymic || '—'}</TableCell>
                                <TableCell>{r.personalNumber || '—'}</TableCell>
                                <TableCell>
                                    <Chip
                                        size="small"
                                        label={(() => {
                                            if (r.status === 'Invited') {
                                                const inv = invitesByRoster[r.id];
                                                if (inv?.expiresAt && !inv.usedAt) {
                                                    const exp = new Date(inv.expiresAt).getTime();
                                                    if (Date.now() > exp) return ru.roster.expired;
                                                }
                                            }
                                            return statusLabel(r.status);
                                        })()}
                                        sx={{ height: 22, maxWidth: 160 }}
                                        color={(() => {
                                            const inv = invitesByRoster[r.id];
                                            if (r.status === 'Invited' && inv?.expiresAt && !inv.usedAt) {
                                                const exp = new Date(inv.expiresAt).getTime();
                                                if (Date.now() > exp) return 'error';
                                            }
                                            return r.status === 'Active' ? 'success' : r.status === 'Invited' ? 'primary' : r.status === 'Pending' ? 'warning' : 'default';
                                        })()}
                                        variant={r.status === 'Invited' || r.status === 'Pending' ? 'outlined' : 'filled'}
                                        title={(() => {
                                            const inv = invitesByRoster[r.id];
                                            if (inv?.expiresAt) {
                                                const expDate = new Date(inv.expiresAt);
                                                const expired = Date.now() > expDate.getTime();
                                                const when = formatDateTimeDDMMYYYYHHmm(inv.expiresAt);
                                                return expired ? ru.roster.inviteExpired(when) : ru.roster.inviteExpires(when);
                                            }
                                            return undefined;
                                        })()}
                                    />
                                </TableCell>
                                {user?.role === 'instructor' && <TableCell>
                                    {r.status !== 'Removed' ? (
                                        <Tooltip title={ru.roster.taLong} arrow>
                                            <FormControlLabel
                                                sx={{ ml: 0, my: 0 }}
                                                control={<Switch size="small" checked={!!r.evaluator} onChange={async (_, checked) => {
                                                    try {
                                                        setBusy(true);
                                                        const res = await authFetch('/api/roster', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, evaluator: checked }) });
                                                        const data = await res.json();
                                                        if (!res.ok) throw new Error(data?.error || 'Failed to update');
                                                        setRows(rows => rows.map(x => x.id === r.id ? { ...x, evaluator: data.evaluator } : x));
                                                        setNote(checked ? ru.roster.grantTa : ru.roster.revokeTa);
                                                    } catch (e: any) {
                                                        setErr(uiError(e, ru.errors.updateRoster));
                                                    } finally {
                                                        setBusy(false);
                                                    }
                                                }} />}
                                                label={ru.roster.ta}
                                            />
                                        </Tooltip>
                                    ) : (
                                        <Typography variant="body2" color="text.secondary">—</Typography>
                                    )}
                                </TableCell>}
                                <TableCell align="right">
                                    {(isInstructor || isTA) ? (
                                        <>
                                            {isInstructor && r.status !== 'Removed' && (
                                                <Tooltip title={ru.roster.editStudent}>
                                                    <span>
                                                        <IconButton size="small" onClick={() => { setEditPhoto(null); setEditRemovePhoto(false); setEditPreview(''); setEditRow({ ...r }); }} disabled={busy}><EditIcon fontSize="small" /></IconButton>
                                                    </span>
                                                </Tooltip>
                                            )}
                                            {r.status !== 'Removed' && (
                                                <Tooltip title={ru.roster.resetLink}>
                                                    <span>
                                                        <IconButton size="small" color="primary" onClick={() => createInvite(r)} disabled={busy}><LinkIcon fontSize="small" /></IconButton>
                                                    </span>
                                                </Tooltip>
                                            )}
                                            {r.status === 'Invited' && (
                                                <Tooltip title={ru.roster.copyInvite}>
                                                    <span>
                                                        <IconButton size="small" color="secondary" onClick={() => copyInviteLink(r)} disabled={busy}><LinkIcon fontSize="small" /></IconButton>
                                                    </span>
                                                </Tooltip>
                                            )}
                                            {isInstructor && r.status === 'Invited' && (
                                                <Tooltip title={ru.roster.cancelInvite}>
                                                    <span>
                                                        <IconButton size="small" color="warning" onClick={() => cancelInvite(r)} disabled={busy}><CancelIcon fontSize="small" /></IconButton>
                                                    </span>
                                                </Tooltip>
                                            )}
                                            {isInstructor && r.status !== 'Removed' && (
                                                <Tooltip title={ru.common.delete}>
                                                    <span>
                                                        <IconButton size="small" color="error" aria-label={ru.common.delete} onClick={() => remove(r.id)} disabled={busy}><DeleteIcon fontSize="small" /></IconButton>
                                                    </span>
                                                </Tooltip>
                                            )}
                                        </>
                                    ) : null}
                                </TableCell>
                            </TableRow>
                            </Fragment>
                            );
                        })}
                        {rowsToShow.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={isInstructor ? 9 : 8} sx={{ whiteSpace: 'normal' }}>
                                    {rows.length === 0 ? ru.roster.empty : ru.roster.noMatches}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </Box>
            <Dialog open={!!editRow} onClose={() => { setEditRow(null); setEditPhoto(null); setEditRemovePhoto(false); setEditPreview(''); }} fullWidth maxWidth="sm">
                <DialogTitle>{ru.roster.editStudent}</DialogTitle>
                <DialogContent sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Avatar src={!editRemovePhoto ? (editPreview || undefined) : undefined} alt={ru.roster.photo} sx={{ width: 72, height: 72, bgcolor: 'secondary.main' }} />
                        <Box>
                            <Typography variant="body2">{ru.roster.photoFor([editRow?.lastName, editRow?.firstName, editRow?.patronymic].map((part) => (part || '').trim()).filter(Boolean).join(' ') || editRow?.name || '')}</Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{ru.roster.photoHint}</Typography>
                            <Button size="small" component="label" sx={{ mt: .5, mr: 1 }}>{editPreview && !editRemovePhoto ? ru.roster.photoReplace : ru.roster.photoAdd}
                                <input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) readCadetPhoto(file, (photo, preview) => { setEditPhoto(photo); setEditPreview(preview); setEditRemovePhoto(false); }); }} />
                            </Button>
                            {(editPreview && !editRemovePhoto) && <Button size="small" color="inherit" onClick={() => { setEditPhoto(null); setEditPreview(''); setEditRemovePhoto(true); }}>{ru.roster.photoRemove}</Button>}
                        </Box>
                    </Box>
                    <TextField label={ru.roster.lastName} value={editRow?.lastName || ''} onChange={(e) => setEditRow(row => row ? { ...row, lastName: e.target.value } : row)} size="small" />
                    <TextField label={ru.roster.firstName} value={editRow?.firstName || ''} onChange={(e) => setEditRow(row => row ? { ...row, firstName: e.target.value } : row)} size="small" />
                    <TextField label={ru.roster.patronymic} value={editRow?.patronymic || ''} onChange={(e) => setEditRow(row => row ? { ...row, patronymic: e.target.value } : row)} size="small" />
                    <TextField label={ru.roster.personalNumber} value={editRow?.personalNumber || ''} onChange={(e) => setEditRow(row => row ? { ...row, personalNumber: e.target.value } : row)} size="small" />
                    <TextField label={ru.roster.group} value={editRow?.groupNumber || ''} onChange={(e) => setEditRow(row => row ? { ...row, groupNumber: e.target.value } : row)} size="small" />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => { setEditRow(null); setEditPhoto(null); setEditRemovePhoto(false); setEditPreview(''); }}>{ru.common.cancel}</Button>
                    <Button variant="contained" onClick={() => { void saveEdit(); }} disabled={busy}>{ru.common.save}</Button>
                </DialogActions>
            </Dialog>
            <Snackbar open={!!note} autoHideDuration={3000} onClose={() => setNote('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
                <Alert onClose={() => setNote('')} severity="success" sx={{ width: '100%' }}>{note}</Alert>
            </Snackbar>
            <Snackbar open={!!err} autoHideDuration={5000} onClose={() => setErr('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
                <Alert onClose={() => setErr('')} severity="error" sx={{ width: '100%' }}>{err}</Alert>
            </Snackbar>
        </PageCard>
    );
}