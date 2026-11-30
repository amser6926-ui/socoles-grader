import assert from 'node:assert/strict';
import test from 'node:test';
import { awardedPoints, maxPointsForAttempt } from './attemptPoints.ts';

test('later attempts keep a shrinking but positive maximum', () => {
    assert.equal(maxPointsForAttempt(2, 3, 1), 2);
    assert.equal(maxPointsForAttempt(2, 3, 2), 1.33);
    assert.equal(maxPointsForAttempt(2, 3, 3), 0.67);
    assert.equal(awardedPoints(1, 2, 3, 2), 1.33);
    assert.equal(awardedPoints(null, 2, 3, 1), 0);
    assert.equal(maxPointsForAttempt(2, 0, 4), 2);
});
