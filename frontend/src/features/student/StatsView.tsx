'use client';
import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography } from '@mui/material';
import { useAuth } from '@/features/auth/AuthProvider';
import { m } from '@/i18n';

type TopicRow = { topic: string; answers: number; full: number };
type GroupRow = { group: string; students: number; finished: number };

export default function StatsView({ instructor = false }: { instructor?: boolean }) {
    const { authFetch } = useAuth();
    const [attempts, setAttempts] = useState(0);
    const [topics, setTopics] = useState<TopicRow[]>([]);
    const [groups, setGroups] = useState<GroupRow[]>([]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const res = await authFetch('/api/progress');
            if (!res.ok) return;
            const data = await res.json();
            if (cancelled) return;
            if (instructor) setGroups(Array.isArray(data.groups) ? data.groups : []);
            else {
                setAttempts(Number(data.attempts) || 0);
                setTopics(Array.isArray(data.topics) ? data.topics : []);
            }
        })();
        return () => { cancelled = true; };
    }, [authFetch, instructor]);

    if (instructor) {
        return (
            <Box sx={{ display: 'grid', gap: 1 }}>
                <Typography variant="subtitle2">{m.stats.groups}</Typography>
                {!groups.length && <Typography variant="body2" color="text.secondary">{m.stats.empty}</Typography>}
                {groups.map((row) => (
                    <Card key={row.group} variant="outlined">
                        <CardContent>
                            <Typography variant="subtitle2">{m.reviews.group(row.group)}</Typography>
                            <Typography variant="body2">{m.stats.students}: {row.students}</Typography>
                            <Typography variant="body2">{m.stats.finished}: {row.finished}</Typography>
                        </CardContent>
                    </Card>
                ))}
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'grid', gap: 1 }}>
            <Typography variant="body2">{m.stats.attempts}: {attempts}</Typography>
            {!topics.length && <Typography variant="body2" color="text.secondary">{m.stats.empty}</Typography>}
            {topics.map((row) => (
                <Card key={row.topic} variant="outlined">
                    <CardContent>
                        <Typography variant="subtitle2">{row.topic}</Typography>
                        <Typography variant="body2">{m.stats.answers}: {row.answers}</Typography>
                        <Typography variant="body2">{m.stats.full}: {row.full}</Typography>
                    </CardContent>
                </Card>
            ))}
        </Box>
    );
}
