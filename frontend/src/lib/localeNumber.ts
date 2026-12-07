/** Accepts 2,00 and 2.00. An empty string is not a number. */
export function parseLocaleNumber(raw: string): number {
    const text = String(raw ?? '').trim().replace(/\s+/g, '').replace(',', '.');
    if (!text || text === '.' || text === '-' || text === '-.') return NaN;
    const n = Number(text);
    return Number.isFinite(n) ? n : NaN;
}

/**
 * The checker stores a fraction from 0 to 1. The regrade field is the point score
 * the instructor typed, so 2 on a 6-point question is stored as 2/6.
 */
export function storedGradeFromPoints(entered: number, maxPoints: number): number | null {
    if (!Number.isFinite(entered) || entered < 0) return null;
    if (maxPoints > 0) return Math.min(1, entered / maxPoints);
    return entered <= 1 ? entered : null;
}
