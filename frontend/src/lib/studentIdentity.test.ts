import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseStudentKey, identityKeys } from './studentIdentity.ts';

test('new work keeps the key of an existing submission', () => {
    const parts = { personalNumber: 'ВЕ-543875', email: 'old@example.edu', name: 'Иванов Иван', canonical: 'ВЕ-543875', id: 'roster-1' };
    assert.equal(chooseStudentKey(parts, ['old@example.edu']), 'old@example.edu');
    assert.equal(chooseStudentKey(parts, []), 'ВЕ-543875');
    assert.ok(identityKeys(parts).includes('roster-1'));
});
