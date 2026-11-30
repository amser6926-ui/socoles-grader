import assert from 'node:assert/strict';
import test from 'node:test';
import { groupLinkedByVariant, variantPublicNumber } from './variantGroups.ts';

test('assignment questions show which variant they already belong to', () => {
    const variants = [
        { id: 'b', label: 'B', title: 'Вариант B' },
        { id: 'a', label: 'A', title: 'Вариант A' },
    ];
    const groups = groupLinkedByVariant([
        { title: 'Логический тип', variantId: 'a', position: 2 },
        { title: 'Простая таблица', variantId: 'b', position: 0 },
        { title: 'Количество кафедр', variantId: null, position: 1 },
        { title: 'Ещё A', variantId: 'a', position: 0 },
    ], variants);
    assert.deepEqual(groups.map((g) => g.label), ['Вариант A', 'Вариант B', '']);
    assert.deepEqual(groups[0].items.map((q) => q.title), ['Ещё A', 'Логический тип']);
    assert.deepEqual(groups[1].items.map((q) => q.title), ['Простая таблица']);
    assert.equal(groups[2].items[0].title, 'Количество кафедр');
});

test('stored A and B are shown as variants 1 and 2', () => {
    assert.equal(variantPublicNumber('A'), '1');
    assert.equal(variantPublicNumber('b'), '2');
    assert.equal(variantPublicNumber(null), null);
});

test('a bank without variants stays one list', () => {
    const groups = groupLinkedByVariant([{ title: 'Один', variantId: null, position: 0 }], []);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].label, null);
});
