/** Points still available on a question after earlier tries. Unlimited attempts keep the full maximum. */

export function roundPoints(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * Attempt 1 keeps the full maximum. Each later attempt loses an equal share.
 * The last allowed attempt stays above zero.
 * Example: 2 points and 3 attempts → 2, 1.33, 0.67.
 */
export function maxPointsForAttempt(fullPoints: number, attemptsAllowed: number, attemptNumber: number): number {
    const full = Number(fullPoints);
    if (!Number.isFinite(full) || full <= 0) return 0;
    if (!Number.isFinite(attemptsAllowed) || attemptsAllowed <= 0) return roundPoints(full);
    const allowed = Math.max(1, Math.floor(attemptsAllowed));
    const attempt = Math.min(Math.max(1, Math.floor(attemptNumber) || 1), allowed);
    return roundPoints(full * (allowed - attempt + 1) / allowed);
}

/**
 * The grader score is a fraction from 0 to 1. Multiply it by the maximum for this attempt.
 * A value already larger than 1 is treated as points and only capped.
 */
export function awardedPoints(rawGrade: number | null | undefined, fullPoints: number, attemptsAllowed: number, attemptNumber: number): number {
    const cap = maxPointsForAttempt(fullPoints, attemptsAllowed, attemptNumber);
    if (rawGrade == null || !Number.isFinite(rawGrade)) return 0;
    if (rawGrade > 1 && Number(fullPoints) > 1) return roundPoints(Math.min(rawGrade, cap));
    const fraction = Math.max(0, Math.min(1, rawGrade));
    return roundPoints(fraction * cap);
}
