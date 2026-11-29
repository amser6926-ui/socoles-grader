/** Assignment-level attempt policy. 0 means unlimited. Finished rows are history. */

export const FINISHED_ASSIGNMENT_STATUSES = ['Submitted', 'Auto-graded', 'Needs review'] as const;

export function isFinishedAssignmentStatus(status: string | null | undefined): boolean {
    return !!status && (FINISHED_ASSIGNMENT_STATUSES as readonly string[]).includes(status);
}

/** 0 (and any negative value normalized to 0) means the student may start again without a cap. */
export function isUnlimitedAttempts(attemptsAllowed: number | null | undefined): boolean {
    const n = Number(attemptsAllowed);
    return Number.isFinite(n) && n <= 0;
}

export function normalizeAttemptsAllowed(value: unknown, fallback = 3): number {
    if (value === undefined || value === null || value === '') return fallback;
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return n < 0 ? 0 : n;
}

export function finishedAttemptCount(submissions: Array<{ status?: string | null }>): number {
    return submissions.filter((s) => isFinishedAssignmentStatus(s.status)).length;
}

/** null = unlimited. Otherwise how many finished submissions are still allowed. */
export function attemptsRemaining(attemptsAllowed: number | null | undefined, finishedCount: number): number | null {
    if (isUnlimitedAttempts(attemptsAllowed)) return null;
    const allowed = Math.floor(Number(attemptsAllowed));
    if (!Number.isFinite(allowed)) return 0;
    return Math.max(0, allowed - finishedCount);
}

/**
 * A student may open the assignment when an in-progress row exists,
 * or when finished submissions are still under the cap.
 * A cap of 1 closes the assignment after the first finished submission.
 */
export function canStartAssignmentAttempt(
    attemptsAllowed: number | null | undefined,
    finishedCount: number,
    hasInProgress: boolean,
): boolean {
    if (hasInProgress) return true;
    const left = attemptsRemaining(attemptsAllowed, finishedCount);
    return left === null || left > 0;
}
