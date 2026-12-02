import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanColumnSpec } from './columnSpec.ts';

test('a handout table keeps name, type, and constraint and drops empty rows', () => {
    const spec = cleanColumnSpec({
        tableName: ' вч ',
        columns: [
            { name: 'НВЧ', type: 'Текст', constraint: 'первичный ключ' },
            { name: '', type: '', constraint: '' },
            { name: 'КОЛИЧ', type: 'Целое число', constraint: 'по умолчанию 100' },
        ],
    });
    assert.equal(spec?.tableName, 'вч');
    assert.equal(spec?.columns.length, 2);
    assert.equal(spec?.columns[1].constraint, 'по умолчанию 100');
    assert.equal(cleanColumnSpec(null), null);
});
