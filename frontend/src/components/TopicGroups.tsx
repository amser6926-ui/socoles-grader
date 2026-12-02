"use client";
import { useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Box, IconButton, TextField, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import EditIcon from '@mui/icons-material/Edit';
import { m } from '@/i18n';

export function TopicGroups<T>({ groups, render, onRename }: {
    groups: { topic: string | null; items: T[] }[];
    render: (items: T[]) => React.ReactNode;
    onRename?: (from: string, to: string) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const [name, setName] = useState('');
    return (
        <Box sx={{ display: 'grid', gap: 1 }}>
            {groups.map((group) => {
                const key = group.topic || 'none';
                const label = group.topic || m.questions.topicNone;
                const editing = draft === key;
                return (
                    <Accordion key={key} defaultExpanded disableGutters>
                        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                            {editing ? (
                                <TextField
                                    size="small"
                                    value={name}
                                    autoFocus
                                    label={m.questions.renameGroup}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => setName(e.target.value)}
                                    onBlur={() => { if (group.topic && name.trim() && name.trim() !== group.topic) onRename?.(group.topic, name.trim()); setDraft(null); }}
                                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                                />
                            ) : (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                                    <Typography variant="subtitle2">{label}</Typography>
                                    <Typography variant="caption" color="text.secondary">{group.items.length}</Typography>
                                    {group.topic && onRename && (
                                        <IconButton size="small" aria-label={m.questions.renameGroup} onClick={(e) => { e.stopPropagation(); setDraft(key); setName(group.topic || ''); }}>
                                            <EditIcon fontSize="inherit" />
                                        </IconButton>
                                    )}
                                </Box>
                            )}
                        </AccordionSummary>
                        <AccordionDetails>
                            {render(group.items)}
                        </AccordionDetails>
                    </Accordion>
                );
            })}
        </Box>
    );
}
