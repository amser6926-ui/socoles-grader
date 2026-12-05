'use client';
import { useEffect, useState } from 'react';
import { Box, Button, Card, CardContent, Typography } from '@mui/material';
import { useAuth } from '@/features/auth/AuthProvider';
import { m } from '@/i18n';

type Material = { id: string; topic: string; title: string; body: string; filename?: string | null; hasFile?: boolean };

export default function MaterialsView({ canEdit = false }: { canEdit?: boolean }) {
    const { authFetch } = useAuth();
    const [rows, setRows] = useState<Material[]>([]);
    const [title, setTitle] = useState('');
    const [topic, setTopic] = useState('');
    const [body, setBody] = useState('');
    const [note, setNote] = useState('');

    async function load() {
        const res = await authFetch('/api/materials');
        if (!res.ok) return;
        const data = await res.json();
        setRows(Array.isArray(data) ? data : []);
    }
    useEffect(() => { void load(); }, [authFetch]);

    async function openFile(id: string, filename: string) {
        const res = await authFetch(`/api/materials?id=${encodeURIComponent(id)}`);
        if (!res.ok) return;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename || 'material';
        link.click();
        URL.revokeObjectURL(url);
    }

    async function addMaterial() {
        if (!title.trim()) return;
        const res = await authFetch('/api/materials', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: title.trim(), topic: topic.trim(), body }),
        });
        if (!res.ok) return;
        setTitle(''); setTopic(''); setBody('');
        setNote(m.materials.saved);
        await load();
    }

    const fileInput = async (file: File | null) => {
        if (!file || !title.trim()) return;
        const contentBase64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = () => reject(new Error('read'));
            reader.readAsDataURL(file);
        });
        const res = await authFetch('/api/materials', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: title.trim(), topic: topic.trim(), body, filename: file.name, mime: file.type || 'application/pdf', contentBase64 }),
        });
        if (res.ok) { setNote(m.materials.saved); await load(); }
    };

    return (
        <Box sx={{ display: 'grid', gap: 1.5 }}>
            <Typography variant="body2" color="text.secondary">{m.materials.help}</Typography>
            {canEdit && (
                <Card variant="outlined">
                    <CardContent sx={{ display: 'grid', gap: 1 }}>
                        <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={m.materials.topic} />
                        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={m.common.title} />
                        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={m.materials.body} rows={4} />
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                            <Button size="small" variant="contained" onClick={() => void addMaterial()}>{m.materials.add}</Button>
                            <Button size="small" component="label">{m.materials.file}
                                <input hidden type="file" accept="application/pdf,.pdf,.md,text/markdown,text/plain" onChange={(e) => { const file = e.target.files?.[0] || null; e.target.value = ''; void fileInput(file); }} />
                            </Button>
                        </Box>
                        {note && <Typography variant="caption">{note}</Typography>}
                    </CardContent>
                </Card>
            )}
            {!rows.length && <Typography variant="body2" color="text.secondary">{m.materials.empty}</Typography>}
            {rows.map((row) => (
                <Card key={row.id} variant="outlined">
                    <CardContent>
                        <Typography variant="caption" color="text.secondary">{row.topic || m.questions.topicNone}</Typography>
                        <Typography variant="subtitle2">{row.title}</Typography>
                        {!!row.body && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mt: 1 }}>{row.body}</Typography>}
                        {row.hasFile && <Button size="small" sx={{ mt: 1 }} onClick={() => void openFile(row.id, row.filename || row.title)}>{m.materials.open}</Button>}
                    </CardContent>
                </Card>
            ))}
        </Box>
    );
}
