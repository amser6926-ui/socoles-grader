'use client';
import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { Box, Drawer, Toolbar, AppBar, Typography, IconButton, List, ListItemButton, ListItemIcon, ListItemText, Avatar, Divider, ListSubheader, Chip, Menu, MenuItem } from '@mui/material';
import DashboardIcon from '@mui/icons-material/DashboardRounded';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import DescriptionIcon from '@mui/icons-material/DescriptionOutlined';
import GroupIcon from '@mui/icons-material/GroupOutlined';
import AssignmentIcon from '@mui/icons-material/AssignmentTurnedInOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import InsightsIcon from '@mui/icons-material/InsightsOutlined';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import RateReviewIcon from '@mui/icons-material/RateReviewOutlined';
import StorageIcon from '@mui/icons-material/StorageOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import CheckIcon from '@mui/icons-material/Check';

import StudentArea from '@/features/student/StudentArea';
import InstructorArea from '@/features/instructor/InstructorArea';
import InstructorReviewRequests from '@/features/instructor/InstructorReviewRequests';
import ClassRoster from '@/features/instructor/ClassRoster';
import type { Role } from '@/lib/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { m, roleLabel } from '@/i18n';


const drawerWidth = 300;
type Item = { id: string; label: string; icon: React.ElementType };

export default function AppShell() {
    const { user, setUser, authFetch } = useAuth();
    const role = (user?.role || 'student') as Role;

    const studentItems: Item[] = useMemo(
        () => role === 'student'
            ? [
                { id: 's-dash', label: m.nav.dashboard, icon: DashboardIcon },
                { id: 's-assignments', label: m.nav.assignments, icon: MenuBookIcon },
                { id: 's-submissions', label: m.nav.submissions, icon: DescriptionIcon },
                { id: 's-theory', label: m.nav.theory, icon: MenuBookOutlinedIcon },
                { id: 's-stats', label: m.nav.stats, icon: InsightsIcon },
                { id: 's-profile', label: m.nav.profile, icon: GroupIcon },
            ]
            : [],
        [role]
    );
    const taItems: Item[] = useMemo(
        () => (role === 'student' && user?.evaluator)
            ? [
                { id: 'i-reviews', label: m.nav.reviews, icon: RateReviewIcon },
                { id: 'i-submissions', label: m.nav.submissions, icon: DescriptionIcon },
                { id: 'i-class', label: m.nav.roster, icon: GroupIcon },
            ]
            : [],
        [role, user?.evaluator]
    );
    const instructorItems: Item[] = useMemo(
        () => role === 'instructor'
            ? [
                { id: 'i-dash', label: m.nav.dashboard, icon: DashboardIcon },
                { id: 'i-questions', label: m.nav.questions, icon: AssignmentIcon },
                { id: 'i-assignments', label: m.nav.assignments, icon: MenuBookIcon },
                { id: 'i-datasets', label: m.nav.datasets, icon: StorageIcon },
                { id: 'i-theory', label: m.nav.theory, icon: MenuBookOutlinedIcon },
                { id: 'i-submissions', label: m.nav.submissions, icon: DescriptionIcon },
                { id: 'i-reviews', label: m.nav.reviews, icon: RateReviewIcon },
                { id: 'i-class', label: m.nav.class, icon: GroupIcon },
                { id: 'i-settings', label: m.nav.settings, icon: SettingsIcon },
            ]
            : [],
        [role]
    );
    const combinedItems: Item[] = useMemo(
        () => role === 'student' ? [...studentItems, ...taItems] : instructorItems,
        [role, studentItems, taItems, instructorItems]
    );

    const [active, setActive] = useState(combinedItems[0]?.id || (role === 'student' ? 's-dash' : 'i-dash'));
    const [wideContent, setWideContent] = useState(false);
    const [pendingCount, setPendingCount] = useState<number>(0);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Poll pending review requests count for instructors and TAs
    useEffect(() => {
        const eligible = role === 'instructor' || (role === 'student' && user?.evaluator);
        if (!eligible) { setPendingCount(0); if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } return; }
        async function fetchCount() {
            try {
                const res = await authFetch('/api/review-requests?status=Pending');
                if (res.ok) {
                    const arr = await res.json();
                    setPendingCount(Array.isArray(arr) ? arr.length : 0);
                }
            } catch { /* ignore */ }
        }
        // initial load and start polling
        void fetchCount();
        if (!pollRef.current) pollRef.current = setInterval(fetchCount, 8000);
        return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
    }, [role, user?.evaluator, authFetch]);

    // Allow children to request navigation via a custom event
    useEffect(() => {
        function onNavigate(e: Event) {
            const detail = (e as CustomEvent<{ id?: string; submissionId?: string; questionId?: string; assignmentId?: string }>).detail;
            if (detail?.id) {
                setActive(detail.id);
                sessionStorage.setItem('appshell.active', detail.id);
                const { submissionId, questionId, assignmentId } = detail;
                if (submissionId || questionId || assignmentId) {
                    sessionStorage.setItem('appshell.deepLink', JSON.stringify({ submissionId, questionId, assignmentId, ts: Date.now() }));
                }
            }
        }
        window.addEventListener('appshell:navigate', onNavigate as EventListener);
        // Restore last active on mount
        const stored = sessionStorage.getItem('appshell.active');
        if (stored) setActive(stored);
        return () => window.removeEventListener('appshell:navigate', onNavigate as EventListener);
    }, []);

    useEffect(() => {
        function onWidth(e: Event) {
            const wide = Boolean((e as CustomEvent<{ wide?: boolean }>).detail?.wide);
            setWideContent(wide);
        }
        window.addEventListener('appshell:content-width', onWidth as EventListener);
        return () => window.removeEventListener('appshell:content-width', onWidth as EventListener);
    }, []);

    // Get course name for app bar (for instructors)
    const [courseName, setCourseName] = useState<string>('');
    const [courseScopeNonce, setCourseScopeNonce] = useState(0);

    const refreshCourseName = useCallback(async () => {
        try {
            let res;
            if (role === 'instructor') {
                res = await authFetch('/api/instructor/settings', { method: 'GET' });
            } else {
                res = await authFetch('/api/student/course', { method: 'GET' });
            }
            if (res.ok) {
                const data = await res.json();
                setCourseName(data.course_name || '');
            } else {
                setCourseName('');
            }
        } catch {
            setCourseName('');
        }
    }, [role, authFetch]);
    useEffect(() => {
        void refreshCourseName();
    }, [refreshCourseName]);

    const [photoUrl, setPhotoUrl] = useState<string>('');
    useEffect(() => {
        if (role !== 'student' || !user?.token) { setPhotoUrl(''); return; }
        let cancelled = false;
        let objectUrl = '';
        (async () => {
            try {
                const res = await authFetch('/api/student/photo');
                if (!res.ok) { if (!cancelled) setPhotoUrl(''); return; }
                const blob = await res.blob();
                if (cancelled) return;
                objectUrl = URL.createObjectURL(blob);
                setPhotoUrl(objectUrl);
            } catch { if (!cancelled) setPhotoUrl(''); }
        })();
        return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [role, user?.token, authFetch]);

    const [overflowEl, setOverflowEl] = useState<HTMLElement | null>(null);
    const overflowOpen = Boolean(overflowEl);
    const [courseMenuEl, setCourseMenuEl] = useState<HTMLElement | null>(null);
    const [courseMenuOpen, setCourseMenuOpen] = useState(false);
    const [courses, setCourses] = useState<Array<{ id: string; name: string }>>([]);
    const [defaultCourseId, setDefaultCourseId] = useState<string>('');

    const loadCourses = async () => {
        if (role !== 'instructor') return;
        try {
            const res = await authFetch('/api/instructor/courses', { method: 'GET' });
            if (!res.ok) return;
            const data = (await res.json()) as { courses?: Array<{ id: unknown; name?: unknown }>; defaultCourseId?: unknown };
            const list = Array.isArray(data?.courses) ? data.courses : [];
            setCourses(list.map((c) => ({ id: String(c.id), name: String((c as { name?: unknown }).name ?? '') })));
            setDefaultCourseId(data?.defaultCourseId ? String(data.defaultCourseId) : '');
        } catch {
            // ignore
        }
    };

    const openChangeCourse = async () => {
        await loadCourses();
        setCourseMenuEl(overflowEl);
        setCourseMenuOpen(true);
        setOverflowEl(null);
    };

    const changeActiveCourse = async (courseId: string) => {
        if (role !== 'instructor') return;
        try {
            const res = await authFetch('/api/instructor/courses', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ courseId }),
            });
            if (!res.ok) return;
            setDefaultCourseId(courseId);
            setCourseMenuOpen(false);
            await refreshCourseName();
            // Remount the active content tree so each view refetches under the new course scope.
            setCourseScopeNonce((n) => n + 1);
        } catch {
            // ignore
        }
    };

    const handleSignOut = async () => {
        try {
            // Clear any local app auth caches first
            localStorage.removeItem('sqlgrader.instructor');
            localStorage.removeItem('sqlgrader.student');
            sessionStorage.removeItem('appshell.active');
            sessionStorage.removeItem('appshell.deepLink');
        } catch { /* ignore */ }
        setUser(null);
        // Perform full logout (local + IdP). Route will handle local signout first, then IdP end-session.
        if (typeof window !== 'undefined') {
            window.location.href = '/api/auth/idp-logout?redirect=/';
            return;
        }
    };

    return (
        <Box sx={{ display: 'flex', minHeight: '100vh' }}>
            <AppBar position="fixed" sx={{ zIndex: (t) => t.zIndex.drawer + 1, background: 'linear-gradient(90deg,#0B1F3A,#1565C0)', boxShadow: '0 2px 6px rgba(11,31,58,0.25)' }}>
                <Toolbar sx={{ gap: 2, minHeight: 60 }}>
                    <Box component="img" src="/icons/sqlam-mark.svg" alt={m.brand.logoAlt} sx={{ height: 36, width: 36, display: 'block' }} />
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2, maxWidth: { xs: 180, sm: 420 } }}>
                        {m.brand.name}
                    </Typography>
                    <Typography variant="body2" sx={{ flexGrow: 1, fontWeight: 600, letterSpacing: 0.25, opacity: 0.9 }}>
                        {courseName || m.common.course}
                    </Typography>
                    <IconButton color="inherit" onClick={handleSignOut} title={m.common.signOut} aria-label={m.common.signOut} sx={{ bgcolor: 'rgba(0,0,0,0.15)', '&:hover': { bgcolor: 'rgba(0,0,0,0.25)' } }}>
                        <LogoutIcon />
                    </IconButton>
                    {role === 'instructor' && (
                    <IconButton
                        color="inherit"
                        onClick={(e) => setOverflowEl(e.currentTarget)}
                        title={m.common.more}
                        aria-label={m.common.more}
                        sx={{ bgcolor: 'rgba(0,0,0,0.15)', '&:hover': { bgcolor: 'rgba(0,0,0,0.25)' } }}
                    >
                        <MoreVertIcon />
                    </IconButton>
                    )}
                    {role === 'instructor' && (
                    <Menu
                        anchorEl={overflowEl}
                        open={overflowOpen}
                        onClose={() => setOverflowEl(null)}
                        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                    >
                        <MenuItem onClick={() => void openChangeCourse()}>
                            {m.shell.changeCourse}
                        </MenuItem>
                    </Menu>
                    )}
                    <Menu
                        anchorEl={courseMenuEl}
                        open={courseMenuOpen}
                        onClose={() => { setCourseMenuOpen(false); setCourseMenuEl(null); }}
                        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                    >
                        {courses.map((c) => (
                            <MenuItem key={c.id} onClick={() => void changeActiveCourse(c.id)}>
                                <ListItemIcon sx={{ minWidth: 30 }}>
                                    {c.id === defaultCourseId ? <CheckIcon fontSize="small" /> : null}
                                </ListItemIcon>
                                {c.name || m.common.untitledCourse}
                            </MenuItem>
                        ))}
                    </Menu>
                </Toolbar>
            </AppBar>

            <Drawer variant="permanent" sx={{
                width: drawerWidth, flexShrink: 0,
                [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box' }
            }}>
                <Toolbar />
                <Box sx={{ px: 2, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Avatar src={role === 'student' ? (photoUrl || '/icons/reading-book.png') : '/icons/teacher.png'} alt={role === 'student' ? m.nav.studentAlt : m.nav.instructorAlt} sx={{ width: 56, height: 56, bgcolor: 'secondary.main' }} />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, overflowWrap: 'anywhere' }}>{user?.name || '—'}</Typography>
                        <Typography variant="body1" color="text.secondary">{roleLabel(role, user?.evaluator)}</Typography>
                    </Box>
                </Box>
                <Divider />
                <List sx={{ mt: 1 }}>
                    {(role === 'student' ? studentItems : instructorItems).map((it) => {
                        const isActive = active === it.id;
                        return (
                            <ListItemButton
                                key={it.id}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={() => { setActive(it.id); sessionStorage.setItem('appshell.active', it.id); }}
                                sx={{
                                    position: 'relative',
                                    borderRadius: 1,
                                    mx: 1,
                                    my: 0.25,
                                    pl: 1.5,
                                    alignItems: 'center',
                                    gap: 0.5,
                                    overflow: 'hidden',
                                    transition: 'background .2s, transform .15s',
                                    ...(isActive && {
                                        background: 'linear-gradient(90deg, rgba(21,101,192,0.16), rgba(79,195,247,0.20))'
                                    }),
                                    '&:hover': {
                                        background: isActive
                                            ? 'linear-gradient(90deg, rgba(21,101,192,0.24), rgba(79,195,247,0.28))'
                                            : 'rgba(255,255,255,0.06)'
                                    },
                                    '&:before': isActive ? {
                                        content: '""',
                                        position: 'absolute',
                                        left: 0,
                                        top: 4,
                                        bottom: 4,
                                        width: 4,
                                        borderRadius: 2,
                                        background: 'linear-gradient(180deg,#1565C0,#4FC3F7)'
                                    } : undefined
                                }}
                            >
                                <ListItemIcon sx={{ minWidth: 40, color: isActive ? 'secondary.main' : 'text.secondary' }}>
                                    <it.icon fontSize='small' />
                                </ListItemIcon>
                                <ListItemText primaryTypographyProps={{ fontWeight: isActive ? 600 : 500, whiteSpace: 'normal', lineHeight: 1.25 }} primary={it.label} />
                                {it.id === 'i-reviews' && pendingCount > 0 && (
                                    <Box component="span" sx={{ ml: 'auto', mr: .5 }}>
                                        <Chip size='small' color='warning' label={pendingCount > 99 ? '99+' : String(pendingCount)} sx={{ height: 20 }} />
                                    </Box>
                                )}
                            </ListItemButton>
                        );
                    })}
                    {role === 'student' && taItems.length > 0 && (
                        <ListSubheader disableSticky sx={{ mt: 1, mb: 0.5, mx: 1.5, px: 0, fontSize: 12, fontWeight: 700, lineHeight: 1.3, whiteSpace: 'normal', color: 'text.secondary' }}>
                            {m.nav.taTools}
                        </ListSubheader>
                    )}
                    {role === 'student' && taItems.map((it) => {
                        const isActive = active === it.id;
                        return (
                            <ListItemButton
                                key={it.id}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={() => { setActive(it.id); sessionStorage.setItem('appshell.active', it.id); }}
                                sx={{
                                    position: 'relative',
                                    borderRadius: 1,
                                    mx: 1,
                                    my: 0.25,
                                    pl: 1.5,
                                    alignItems: 'center',
                                    gap: 0.5,
                                    overflow: 'hidden',
                                    transition: 'background .2s, transform .15s',
                                    ...(isActive && { background: 'linear-gradient(90deg, rgba(21,101,192,0.16), rgba(79,195,247,0.20))' }),
                                    '&:hover': { background: isActive ? 'linear-gradient(90deg, rgba(21,101,192,0.24), rgba(79,195,247,0.28))' : 'rgba(255,255,255,0.06)' },
                                    '&:before': isActive ? {
                                        content: '""',
                                        position: 'absolute',
                                        left: 0,
                                        top: 4,
                                        bottom: 4,
                                        width: 4,
                                        borderRadius: 2,
                                        background: 'linear-gradient(180deg,#1565C0,#4FC3F7)'
                                    } : undefined
                                }}
                            >
                                <ListItemIcon sx={{ minWidth: 40, color: isActive ? 'secondary.main' : 'text.secondary' }}>
                                    <it.icon fontSize='small' />
                                </ListItemIcon>
                                <ListItemText primaryTypographyProps={{ fontWeight: isActive ? 600 : 500, whiteSpace: 'normal', lineHeight: 1.25 }} primary={it.label} />
                                {it.id === 'i-reviews' && pendingCount > 0 && (
                                    <Box component="span" sx={{ ml: 'auto', mr: .5 }}>
                                        <Chip size='small' color='warning' label={pendingCount > 99 ? '99+' : String(pendingCount)} sx={{ height: 20 }} />
                                    </Box>
                                )}
                            </ListItemButton>
                        );
                    })}
                </List>
            </Drawer>

            <Box component="main" sx={{ flexGrow: 1 }}>
                <Toolbar />
                <Box key={`course-scope:${courseScopeNonce}`} sx={{ maxWidth: wideContent ? 'none' : 1040, mx: wideContent ? 0 : 'auto', width: '100%', boxSizing: 'border-box', px: 3, pt: 2, pb: 5 }}>
                    {role === 'student'
                        ? (user?.evaluator && (active === 'i-reviews' || active === 'i-class' || active === 'i-submissions')
                            ? (active === 'i-reviews' ? <InstructorReviewRequests /> : active === 'i-class' ? <ClassRoster /> : <InstructorArea active="i-submissions" />)
                            : <StudentArea active={active} />)
                        : <InstructorArea active={active} />}
                </Box>
            </Box>
        </Box>
    );
}
