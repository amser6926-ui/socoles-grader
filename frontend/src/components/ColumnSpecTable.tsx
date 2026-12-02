"use client";
import { Box, Button, IconButton, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import type { ColumnSpec } from '@/lib/columnSpec';
import { m } from '@/i18n';

export function ColumnSpecView({ spec }: { spec: ColumnSpec | null | undefined }) {
    if (!spec || !spec.columns.length) return null;
    return (
        <Box sx={{ my: 1, overflowX: 'auto' }}>
            {!!spec.tableName && <Typography variant="subtitle2" sx={{ mb: .5 }}>{spec.tableName}</Typography>}
            <Table size="small" sx={{ border: '1px solid', borderColor: 'divider', '& td, & th': { border: '1px solid', borderColor: 'divider', py: .5, px: 1 } }}>
                <TableHead>
                    <TableRow>
                        <TableCell>{m.questions.colName}</TableCell>
                        <TableCell>{m.questions.colType}</TableCell>
                        <TableCell>{m.questions.colConstraint}</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {spec.columns.map((row, index) => (
                        <TableRow key={`${row.name}-${index}`}>
                            <TableCell>{row.name}</TableCell>
                            <TableCell>{row.type}</TableCell>
                            <TableCell>{row.constraint}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </Box>
    );
}

export function ColumnSpecEditor({ value, onChange }: { value: ColumnSpec; onChange: (next: ColumnSpec) => void }) {
    function updateRow(index: number, patch: Partial<ColumnSpec['columns'][number]>) {
        onChange({ ...value, columns: value.columns.map((row, i) => i === index ? { ...row, ...patch } : row) });
    }
    return (
        <Box sx={{ display: 'grid', gap: 1 }}>
            <Typography variant="subtitle2">{m.questions.columnTable}</Typography>
            <Typography variant="caption" color="text.secondary">{m.questions.columnTableHelp}</Typography>
            <TextField size="small" label={m.questions.tableName} value={value.tableName} onChange={(e) => onChange({ ...value, tableName: e.target.value })} sx={{ maxWidth: 280 }} />
            <Table size="small">
                <TableHead>
                    <TableRow>
                        <TableCell>{m.questions.colName}</TableCell>
                        <TableCell>{m.questions.colType}</TableCell>
                        <TableCell>{m.questions.colConstraint}</TableCell>
                        <TableCell width={48} />
                    </TableRow>
                </TableHead>
                <TableBody>
                    {value.columns.map((row, index) => (
                        <TableRow key={index}>
                            <TableCell><TextField size="small" value={row.name} onChange={(e) => updateRow(index, { name: e.target.value })} fullWidth /></TableCell>
                            <TableCell><TextField size="small" value={row.type} onChange={(e) => updateRow(index, { type: e.target.value })} fullWidth /></TableCell>
                            <TableCell><TextField size="small" value={row.constraint} onChange={(e) => updateRow(index, { constraint: e.target.value })} fullWidth /></TableCell>
                            <TableCell>
                                <IconButton size="small" aria-label={m.common.delete} onClick={() => onChange({ ...value, columns: value.columns.filter((_, i) => i !== index) })}>
                                    <DeleteIcon fontSize="small" />
                                </IconButton>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            <Button size="small" startIcon={<AddIcon />} sx={{ justifySelf: 'start' }} onClick={() => onChange({ ...value, columns: [...value.columns, { name: '', type: '', constraint: '' }] })}>{m.questions.addColumn}</Button>
        </Box>
    );
}
