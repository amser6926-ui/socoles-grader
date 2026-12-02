/** A ready table of columns, as on a paper handout. Not a substitute for the question text. */

export interface ColumnSpecRow {
    name: string;
    type: string;
    constraint: string;
}

export interface ColumnSpec {
    tableName: string;
    columns: ColumnSpecRow[];
}

function clip(value: unknown, max: number): string {
    return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

export function cleanColumnSpec(value: unknown): ColumnSpec | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const raw = value as { tableName?: unknown; columns?: unknown };
    const tableName = clip(raw.tableName, 80);
    const source = Array.isArray(raw.columns) ? raw.columns.slice(0, 40) : [];
    const columns: ColumnSpecRow[] = [];
    for (const item of source) {
        if (!item || typeof item !== 'object') continue;
        const row = item as { name?: unknown; type?: unknown; constraint?: unknown };
        const next = { name: clip(row.name, 80), type: clip(row.type, 80), constraint: clip(row.constraint, 160) };
        if (next.name || next.type || next.constraint) columns.push(next);
    }
    if (!tableName && !columns.length) return null;
    return { tableName, columns };
}
