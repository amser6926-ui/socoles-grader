/** Accepts 2,00 and 2.00. An empty string is not a number. */
export function parseLocaleNumber(raw: string): number {
    const text = String(raw ?? '').trim().replace(/\s+/g, '').replace(',', '.');
    if (!text || text === '.' || text === '-' || text === '-.') return NaN;
    const n = Number(text);
    return Number.isFinite(n) ? n : NaN;
}
