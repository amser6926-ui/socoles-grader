'use client';
import Grid from '@mui/material/Grid';
import { Card, CardHeader, CardContent, TextField, Alert, Box } from '@mui/material';
import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth/AuthProvider';
import { displayName } from '@/lib/rosterImport';
import { m } from '@/i18n';

export default function StudentProfile() {
    const { user, authFetch } = useAuth();
    const [fullName, setFullName] = useState('');
    const [personalNumber, setPersonalNumber] = useState('');
    const [groupNumber, setGroupNumber] = useState('');
    const [err, setErr] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await authFetch('/api/student/me');
                if (!res.ok) return;
                const info = await res.json();
                if (cancelled) return;
                setFullName(displayName(info) || info.name || user?.name || '');
                setPersonalNumber(info.personalNumber || '');
                setGroupNumber(info.groupNumber || '');
            } catch {
                setErr(m.errors.generic);
            }
        })();
        return () => { cancelled = true; };
    }, [authFetch, user?.name]);

    return (
        <Box sx={{ display: 'grid', gap: 2 }}>
            <Grid container spacing={2}>
                <Grid size={12}>
                    <Card>
                        <CardHeader title={m.profile.title} subheader={m.profile.sub} />
                        <CardContent>
                            {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
                            <Grid container spacing={2}>
                                <Grid size={{ xs: 12, md: 6 }}>
                                    <TextField label={m.profile.fullName} size="small" value={fullName} disabled variant="outlined" fullWidth />
                                </Grid>
                                <Grid size={{ xs: 12, md: 3 }}>
                                    <TextField label={m.profile.personalNumber} size="small" value={personalNumber} disabled variant="outlined" fullWidth />
                                </Grid>
                                <Grid size={{ xs: 12, md: 3 }}>
                                    <TextField label={m.profile.group} size="small" value={groupNumber} disabled variant="outlined" fullWidth />
                                </Grid>
                            </Grid>
                        </CardContent>
                    </Card>
                </Grid>
            </Grid>
        </Box>
    );
}
