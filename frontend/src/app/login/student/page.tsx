"use client";
import React, { useState } from 'react';
import { Box, Button, Card, CardContent, CardHeader, MenuItem, TextField, Typography } from '@mui/material';
import MuiLink from '@mui/material/Link';
import NextLink from 'next/link';
import Logo from '@/components/Logo';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/AuthProvider';
import { m, uiError } from '@/i18n';

export default function StudentLoginPage() {
    const { setUser } = useAuth();
    const router = useRouter();
    const [personalNumber, setPersonalNumber] = useState('');
    const [password, setPassword] = useState('');
    const [instructorId, setInstructorId] = useState('');
    const [choices, setChoices] = useState<Array<{ instructorId: string; courseName?: string | null }>>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function submit(event?: React.FormEvent) {
        event?.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/student/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ personalNumber, password, instructorId: instructorId || undefined }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 400 && Array.isArray(data?.choices) && data.choices.length > 1) {
                setChoices(data.choices);
                setError(uiError(data?.error, m.errors.generic));
                return;
            }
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
            setError(uiError(e, m.errors.generic));
        } finally {
            setLoading(false);
        }
    }

    return (
        <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 3, background: (t) => `radial-gradient(900px 480px at 80% -10%, rgba(29, 78, 216, 0.08), transparent 60%), ${t.palette.background.default}` }}>
            <Card sx={{ width: '100%', maxWidth: 460 }} variant="outlined">
                <CardHeader
                    sx={{ p: 0 }}
                    title={
                        <Box sx={{ background: 'linear-gradient(90deg,#191654,#43C6AC)', color: 'primary.contrastText', textAlign: 'center', py: 1.25, px: 2 }}>
                            <Box sx={{ display: 'grid', placeItems: 'center' }}>
                                <Logo height={48} />
                                <Typography variant="h6" sx={{ fontWeight: 700, mt: 0.5 }}>{m.auth.student}</Typography>
                            </Box>
                        </Box>
                    }
                />
                <CardContent sx={{ p: 3 }}>
                    <Box component="form" onSubmit={submit} sx={{ display: 'grid', gap: 1.5 }}>
                        <TextField label={m.auth.personalNumber} value={personalNumber} onChange={(e) => setPersonalNumber(e.target.value)} autoComplete="username" required fullWidth size="small" />
                        <TextField label={m.auth.password} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required fullWidth size="small" />
                        {choices.length > 1 && (
                            <TextField select label={m.auth.course} value={instructorId} onChange={(e) => setInstructorId(e.target.value)} size="small" fullWidth>
                                {choices.map((c) => <MenuItem key={c.instructorId} value={c.instructorId}>{c.courseName || c.instructorId}</MenuItem>)}
                            </TextField>
                        )}
                        {error && <Typography variant="caption" color="error">{error}</Typography>}
                        <Button type="submit" variant="contained" disabled={loading}>{loading ? m.auth.signingIn : m.auth.signIn}</Button>
                    </Box>
                </CardContent>
            </Card>
            <Box sx={{ mt: 1.5, textAlign: 'center' }}>
                <MuiLink component={NextLink} href="/" color="text.secondary" underline="hover" sx={{ fontSize: '0.875rem' }}>{m.auth.backToRoles}</MuiLink>
            </Box>
        </Box>
    );
}
