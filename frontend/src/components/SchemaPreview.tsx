"use client";
import React from 'react';
import { Box, Typography } from '@mui/material';
import { extractSchema, type TableSchema } from '@/lib/sqlSchema';
import { m } from '@/i18n';

function TableGrid({ table }: { table: TableSchema }) {
    const columns = table.columns;
    return (
        <Box sx={{ display: 'grid', gap: .5 }}>
            <Typography variant="caption" sx={{ fontWeight: 700 }}>{table.name}</Typography>
            <Box sx={{ overflow: 'auto', maxWidth: '100%' }}>
                <Box component="table" sx={{ borderCollapse: 'collapse', fontFamily: 'ui-monospace,monospace', fontSize: 12 }}>
                    <Box component="thead">
                        <Box component="tr">
                            {columns.map((column) => (
                                <Box
                                    component="th"
                                    key={column.name}
                                    sx={{
                                        border: '1px solid',
                                        borderColor: 'divider',
                                        px: .75,
                                        py: .25,
                                        textAlign: 'left',
                                        fontWeight: 600,
                                        whiteSpace: 'nowrap',
                                        textDecoration: column.pk ? 'underline' : 'none',
                                        textDecorationColor: 'success.main',
                                        textDecorationThickness: '2px',
                                    }}
                                >
                                    {column.name}
                                </Box>
                            ))}
                        </Box>
                    </Box>
                    <Box component="tbody">
                        {(table.rows || []).map((row, index) => (
                            <Box component="tr" key={index}>
                                {columns.map((column, cell) => (
                                    <Box component="td" key={column.name} sx={{ border: '1px solid', borderColor: 'divider', px: .75, py: .25, whiteSpace: 'nowrap' }}>
                                        {row[cell] ?? ''}
                                    </Box>
                                ))}
                            </Box>
                        ))}
                    </Box>
                </Box>
            </Box>
            {!(table.rows || []).length && <Typography variant="caption" color="text.secondary">{m.common.schemaNoRows}</Typography>}
        </Box>
    );
}

export default function SchemaPreview({ sql = '', tables, emptyText = m.datasets.noCreate }: { sql?: string; tables?: TableSchema[]; emptyText?: string }) {
    const schema = tables && tables.length ? tables : extractSchema(sql);
    if (!schema.length) return <Typography variant="caption" color="text.secondary">{emptyText}</Typography>;
    return (
        <Box sx={{ mt: .5, display: 'grid', gap: 1.5 }}>
            {schema.map((table) => <TableGrid key={table.name} table={table} />)}
        </Box>
    );
}
