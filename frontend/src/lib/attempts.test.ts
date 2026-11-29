import assert from 'node:assert/strict';
import test from 'node:test';
import {
    attemptsRemaining,
    canStartAssignmentAttempt,
    finishedAttemptCount,
    isUnlimitedAttempts,
    normalizeAttemptsAllowed,
} from './attempts.ts';

test('a finished submission does not spend the last retry', () => {
    const rows = [
        { status: 'Auto-graded' },
        { status: 'In Progress' },
        { status: 'Needs review' },
    ];
    assert.equal(finishedAttemptCount(rows), 2);
    assert.equal(canStartAssignmentAttempt(3, 2, false), true);
    assert.equal(canStartAssignmentAttempt(2, 2, false), false);
    assert.equal(canStartAssignmentAttempt(1, 1, false), false);
    assert.equal(canStartAssignmentAttempt(1, 1, true), true);
});

test('zero attempts means unlimited and history is not a lock', () => {
    assert.equal(isUnlimitedAttempts(0), true);
    assert.equal(attemptsRemaining(0, 40), null);
    assert.equal(canStartAssignmentAttempt(0, 40, false), true);
    assert.equal(normalizeAttemptsAllowed(0, 3), 0);
    assert.equal(normalizeAttemptsAllowed(-4, 3), 0);
    assert.equal(normalizeAttemptsAllowed('2', 3), 2);
    assert.equal(normalizeAttemptsAllowed(undefined, 3), 3);
});
