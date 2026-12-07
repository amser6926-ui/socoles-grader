'use client';
import { Box, Card, CardContent, CardHeader, Typography } from '@mui/material';
import { m } from '@/i18n';

export type ResultMatrix = string[][];

const TYPE_LABEL: Record<string, string> = {
    SelectStmt: 'SELECT',
    InsertStmt: 'INSERT',
    UpdateStmt: 'UPDATE',
    DeleteStmt: 'DELETE',
    GrantStmt: 'GRANT',
    GrantRoleStmt: 'GRANT',
    CreateRoleStmt: 'CREATE ROLE',
    AlterRoleStmt: 'ALTER ROLE',
    CreateStmt: 'CREATE',
    DropStmt: 'DROP',
};

function typeLabel(value: string) {
    if (!value) return '';
    return TYPE_LABEL[value] || value.replace(/Stmt$/, '');
}

function isDiff(rows: ResultMatrix) {
    const ops = new Set(['added', 'removed', 'table_dropped', 'table_created', 'column_added', 'column_removed', 'created']);
    return rows.some((row) => row.length >= 2 && ops.has(String(row[1] || '')));
}

function GridTable({ rows }: { rows: ResultMatrix }) {
    if (!rows.length) return <Typography variant="caption" color="text.secondary">{m.playerExtra.noRows}</Typography>;
    const width = Math.max(...rows.map((row) => row.length), 1);
    return (
        <Box sx={{ overflow: 'auto', maxHeight: 280 }}>
            <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}>
                <tbody>
                    {rows.map((row, i) => (
                        <Box component="tr" key={i}>
                            {Array.from({ length: width }, (_, c) => (
                                <Box component="td" key={c} sx={{ border: '1px solid', borderColor: 'divider', px: 0.75, py: 0.25, whiteSpace: 'nowrap' }}>
                                    {row[c] ?? ''}
                                </Box>
                            ))}
                        </Box>
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

export default function ResultPanes({ studentRows, modelRows, studentType, modelType }: {
    studentRows?: ResultMatrix;
    modelRows?: ResultMatrix;
    studentType?: string;
    modelType?: string;
}) {
    const left = studentRows || [];
    const right = modelRows || [];
    if (!left.length && !right.length && !studentType && !modelType) return null;
    const expected = typeLabel(modelType || '');
    const got = typeLabel(studentType || '');
    const mismatch = !!(expected && got && expected !== got);
    const dml = ['INSERT', 'UPDATE', 'DELETE'].includes(expected);
    const expectedText = mismatch && dml && got === 'SELECT' ? 'DELETE/INSERT/UPDATE' : expected;
    if (mismatch) {
        return (
            <Card variant="outlined" sx={{ borderColor: 'error.main', borderWidth: 2 }}>
                <CardHeader title={m.playerExtra.wrongTypeTitle} titleTypographyProps={{ variant: 'subtitle1', color: 'error', fontWeight: 700 }} sx={{ py: 1 }} />
                <CardContent sx={{ pt: 0 }}>
                    <Typography variant="body1" color="error" sx={{ fontWeight: 700 }}>{m.playerExtra.wrongType(expectedText, got)}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{m.playerExtra.wrongTypeHide}</Typography>
                </CardContent>
            </Card>
        );
    }
    return (
        <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { md: '1fr 1fr' } }}>
            <Card variant="outlined">
                <CardHeader title={m.playerExtra.yourResult} titleTypographyProps={{ variant: 'subtitle2' }} sx={{ py: 1 }} />
                <CardContent sx={{ pt: 0 }}>
                    {mismatch && <Typography variant="body2" color="error" sx={{ mb: 1 }}>{m.playerExtra.wrongType(expectedText, got)}</Typography>}
                    {isDiff(left) ? <GridTable rows={left} /> : <GridTable rows={left} />}
                </CardContent>
            </Card>
            <Card variant="outlined">
                <CardHeader title={m.playerExtra.referenceResult} titleTypographyProps={{ variant: 'subtitle2' }} sx={{ py: 1 }} />
                <CardContent sx={{ pt: 0 }}>
                    <GridTable rows={right} />
                </CardContent>
            </Card>
        </Box>
    );
}
