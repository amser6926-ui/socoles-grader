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

test('a perfect fraction is the attempt cap, and a partial fraction is scaled once', () => {
    assert.equal(maxPointsForAttempt(1, 3, 2), 0.67);
    assert.equal(awardedPoints(1, 1, 3, 2), 0.67);
    assert.equal(awardedPoints(0.31, 1, 3, 2), 0.21);
    assert.equal(awardedPoints(1, 2, 0, 5), 2);
});
