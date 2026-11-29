"use client";
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Card, CardContent, CardHeader, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import { useAuth } from '@/features/auth/AuthProvider';
import { displayName } from '@/lib/rosterImport';
import { m, uiError } from '@/i18n';

export default function InviteAcceptPage({ params }: { params: Promise<{ token: string }> | { token: string } }) {
    const router = useRouter();
    const { setUser } = useAuth();
    const [token, setToken] = useState('');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [inviteOk, setInviteOk] = useState(false);
    const [err, setErr] = useState('');
    const [courseName, setCourseName] = useState('');
    const [who, setWho] = useState('');
    const [personalNumber, setPersonalNumber] = useState('');
    const [groupNumber, setGroupNumber] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');

    useEffect(() => {
        const value = params as { token?: string } | Promise<{ token: string }>;
        if (value && typeof (value as Promise<{ token: string }>).then === 'function') {
            (value as Promise<{ token: string }>).then((v) => setToken(v?.token || '')).catch(() => setToken(''));
        } else {
            setToken((value as { token?: string })?.token || '');
        }
    }, [params]);

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const res = await fetch(`/api/invites/${encodeURIComponent(token)}`);
                const data = await res.json();
                if (!res.ok) throw new Error(uiError(data?.error, m.errors.generic));
                if (cancelled) return;
                setCourseName(data.courseName || '');
                setPersonalNumber(data.personalNumber || '');
                setGroupNumber(data.groupNumber || '');
                setWho(displayName(data) || data.name || '');
                if (data.used_at) { setErr(m.invite.used); setInviteOk(false); }
                else if (data.expires_at && new Date(data.expires_at) < new Date()) { setErr(m.invite.expired); setInviteOk(false); }
                else setInviteOk(true);
            } catch (e: unknown) {
                if (!cancelled) { setErr(uiError(e, m.errors.generic)); setInviteOk(false); }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [token]);

    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (!inviteOk) return;
        setBusy(true);
        setErr('');
        try {
            const res = await fetch('/api/student/signup-from-invite', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, password, confirm }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(uiError(data?.error, m.errors.generic));
            const student = data.student || {};
            localStorage.setItem('sqlgrader.student', JSON.stringify({
                token: data.token,
                id: student.id,
                name: student.name,
                personalNumber: student.personalNumber,
                instructorId: student.instructorId,
            }));
            setUser({ name: student.name || student.personalNumber, role: 'student', token: data.token, instructorId: student.instructorId });
            router.replace('/');
        } catch (e: unknown) {
            setErr(uiError(e, m.errors.generic));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 3 }}>
            <Card sx={{ width: '100%', maxWidth: 520 }} variant="outlined">
                <CardHeader title={m.invite.join(courseName || m.common.course)} subheader={courseName ? m.invite.accepting(courseName) : m.invite.createLater} />
                {(busy || loading) && <LinearProgress />}
                <CardContent>
                    {!!err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
                    <Stack component="form" spacing={1.5} onSubmit={submit}>
                        <TextField label={m.profile.fullName} value={who} disabled size="small" fullWidth />
                        <TextField label={m.profile.personalNumber} value={personalNumber} disabled size="small" fullWidth />
                        <TextField label={m.profile.group} value={groupNumber} disabled size="small" fullWidth />
                        <Typography variant="caption" color="text.secondary">{m.invite.passwordHelp}</Typography>
                        <TextField label={m.auth.password} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={!inviteOk || busy} size="small" autoComplete="new-password" />
                        <TextField label={m.auth.confirmPassword} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required disabled={!inviteOk || busy} size="small" autoComplete="new-password" />
                        <Button type="submit" variant="contained" disabled={!inviteOk || busy}>{m.invite.setPassword}</Button>
                    </Stack>
                </CardContent>
            </Card>
        </Box>
    );
}
