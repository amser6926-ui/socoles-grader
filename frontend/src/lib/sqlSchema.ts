export type TableSchema = {
    name: string;
    columns: Array<{ name: string; pk: boolean }>;
    rows?: string[][];
};

const MAX_HANDOUT_ROWS = 40;

function stripComments(sql: string): string {
    return String(sql || '')
        .replace(/--.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '');
}

function unquote(name: string): string {
    return name.trim().replace(/^["`\[]|["`\]]$/g, '').replace(/["`\[\]]/g, '');
}

function parseCreateTables(sql: string): TableSchema[] {
    const out: TableSchema[] = [];
    const re = /create\s+(?:temp(?:orary)?\s+)?table\s+(?:if\s+not\s+exists\s+)?([^\s(]+)\s*\(([^;]*)\)/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(sql)) !== null) {
        const name = unquote(match[1] || '');
        const body = (match[2] || '').trim();
        const parts = body.split(/,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean);
        const pkSet = new Set<string>();
        for (const line of parts) {
            const compact = line.replace(/\s+/g, ' ').trim();
            const pkMatch = compact.match(/^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]+)\)/i);
            if (pkMatch) {
                pkMatch[1].split(',').map((s) => unquote(s).toLowerCase()).forEach((c) => pkSet.add(c));
            }
        }
        const columns: TableSchema['columns'] = [];
        for (const line of parts) {
            const compact = line.replace(/\s+/g, ' ').trim();
            if (/^(constraint|primary|foreign|unique|check|key|references)\b/i.test(compact)) continue;
            const colName = unquote(compact.split(' ')[0] || '');
            if (!colName) continue;
            columns.push({ name: colName, pk: /\bprimary\s+key\b/i.test(compact) || pkSet.has(colName.toLowerCase()) });
        }
        if (name) out.push({ name, columns, rows: [] });
    }
    return out;
}

function parseValueList(source: string, start: number): { values: string[]; end: number } | null {
    let i = start;
    while (i < source.length && /\s/.test(source[i])) i++;
    if (source[i] !== '(') return null;
    i++;
    const values: string[] = [];
    let current = '';
    let quote: "'" | '"' | null = null;
    let depth = 1;
    while (i < source.length) {
        const ch = source[i];
        if (quote) {
            if (ch === quote) {
                if (source[i + 1] === quote) {
                    current += quote;
                    i += 2;
                    continue;
                }
                quote = null;
                i++;
                continue;
            }
            current += ch;
            i++;
            continue;
        }
        if (ch === "'" || ch === '"') {
            quote = ch;
            i++;
            continue;
        }
        if (ch === '(') {
            depth++;
            current += ch;
            i++;
            continue;
        }
        if (ch === ')') {
            depth--;
            if (depth === 0) {
                values.push(current.trim());
                return { values, end: i + 1 };
            }
            current += ch;
            i++;
            continue;
        }
        if (ch === ',' && depth === 1) {
            values.push(current.trim());
            current = '';
            i++;
            continue;
        }
        current += ch;
        i++;
    }
    return null;
}

function parseInserts(sql: string): Map<string, { columns: string[] | null; rows: string[][] }> {
    const found = new Map<string, { columns: string[] | null; rows: string[][] }>();
    const re = /insert\s+into\s+([^\s(]+)\s*(?:\(([^)]*)\))?\s*values\s*/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(sql)) !== null) {
        const name = unquote(match[1] || '');
        const columns = match[2]
            ? match[2].split(',').map((s) => unquote(s)).filter(Boolean)
            : null;
        const bucket = found.get(name.toLowerCase()) || { columns, rows: [] };
        if (!bucket.columns && columns) bucket.columns = columns;
        let cursor = match.index + match[0].length;
        while (cursor < sql.length) {
            const parsed = parseValueList(sql, cursor);
            if (!parsed) break;
            bucket.rows.push(parsed.values.map((value) => value.replace(/^null$/i, '')));
            cursor = parsed.end;
            while (cursor < sql.length && /\s/.test(sql[cursor])) cursor++;
            if (sql[cursor] === ',') {
                cursor++;
                continue;
            }
            break;
        }
        found.set(name.toLowerCase(), bucket);
        re.lastIndex = cursor;
    }
    return found;
}

function placeRow(columns: string[], insertColumns: string[] | null, values: string[]): string[] {
    if (!insertColumns || insertColumns.length === 0) {
        return columns.map((_, index) => values[index] ?? '');
    }
    const row = columns.map(() => '');
    insertColumns.forEach((column, index) => {
        const at = columns.findIndex((name) => name.toLowerCase() === column.toLowerCase());
        if (at >= 0) row[at] = values[index] ?? '';
    });
    return row;
}

/** Column list plus the initial rows a paper handout would show. */
export function extractSchema(sql: string): TableSchema[] {
    try {
        const cleaned = stripComments(sql);
        const tables = parseCreateTables(cleaned);
        const inserts = parseInserts(cleaned);
        const seen = new Set(tables.map((table) => table.name.toLowerCase()));
        for (const [key, insert] of inserts) {
            if (seen.has(key)) continue;
            const columns = (insert.columns || []).map((name) => ({ name, pk: false }));
            const width = Math.max(columns.length, ...insert.rows.map((row) => row.length), 0);
            while (columns.length < width) columns.push({ name: String(columns.length + 1), pk: false });
            tables.push({ name: key, columns, rows: [] });
        }
        for (const table of tables) {
            const insert = inserts.get(table.name.toLowerCase());
            if (!insert) continue;
            const names = table.columns.map((column) => column.name);
            table.rows = insert.rows.slice(0, MAX_HANDOUT_ROWS).map((values) => placeRow(names, insert.columns, values));
        }
        return tables;
    } catch {
        return [];
    }
}
