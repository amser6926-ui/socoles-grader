/** UTF-8 class list. Delimiter is semicolon. Patronymic may be empty. */

export interface RosterImportRow {
    lastName: string;
    firstName: string;
    patronymic: string;
    personalNumber: string;
    groupNumber: string;
}

export interface RosterParseResult {
    rows: RosterImportRow[];
    errors: string[];
}

const HEADER_HINT = /фамил|имя|отчест|личн|групп|lastname|firstname|personal|group/i;

export function normalizePersonalNumber(raw: string): string {
    return raw.trim().replace(/\s+/g, '').toLocaleUpperCase('ru-RU');
}

export function displayName(parts: { lastName?: string | null; firstName?: string | null; patronymic?: string | null; name?: string | null }): string {
    const built = [parts.lastName, parts.firstName, parts.patronymic].map((s) => (s || '').trim()).filter(Boolean).join(' ');
    return built || (parts.name || '').trim();
}

function splitLine(line: string): string[] | null {
    if (line.includes(';')) return line.split(';').map((c) => c.trim());
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    return null;
}

export function parseRosterText(text: string): RosterParseResult {
    const src = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = src.split('\n');
    const rows: RosterImportRow[] = [];
    const errors: string[] = [];
    const seen = new Set<string>();
    let dataStarted = false;

    lines.forEach((raw, index) => {
        const lineNo = index + 1;
        const line = raw.trim();
        if (!line || line.startsWith('#')) return;
        const cells = splitLine(line);
        if (!cells) {
            errors.push(`Строка ${lineNo}: нужен разделитель «;»`);
            return;
        }
        if (!dataStarted && cells.some((c) => HEADER_HINT.test(c))) {
            dataStarted = true;
            return;
        }
        dataStarted = true;
        if (cells.length < 5) {
            errors.push(`Строка ${lineNo}: нужно 5 полей (фамилия;имя;отчество;личный номер;группа)`);
            return;
        }
        const [lastName, firstName, patronymic, personalRaw, groupNumber] = cells;
        const personalNumber = normalizePersonalNumber(personalRaw || '');
        if (!lastName || !firstName || !personalNumber || !groupNumber) {
            errors.push(`Строка ${lineNo}: фамилия, имя, личный номер и группа обязательны`);
            return;
        }
        if (seen.has(personalNumber)) {
            errors.push(`Строка ${lineNo}: личный номер ${personalNumber} повторяется в файле`);
            return;
        }
        seen.add(personalNumber);
        rows.push({
            lastName,
            firstName,
            patronymic: patronymic || '',
            personalNumber,
            groupNumber,
        });
    });

    if (!rows.length && !errors.length) errors.push('В файле нет курсантов');
    return { rows, errors };
}

export function rosterExportLine(row: RosterImportRow & { link?: string }): string {
    const cells = [row.lastName, row.firstName, row.patronymic, row.personalNumber, row.groupNumber, row.link || ''];
    return cells.join(';');
}

export const ROSTER_EXPORT_HEADER = 'Фамилия;Имя;Отчество;Личный номер;Группа;Ссылка';
