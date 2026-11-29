import assert from 'node:assert/strict';
import test from 'node:test';
import { displayName, normalizePersonalNumber, parseRosterText, rosterExportLine } from './rosterImport.ts';

const sample = `\uFEFF# пример
Фамилия;Имя;Отчество;Личный номер;Группа
Иванов;Иван;Иванович;ве-543875;ИС-21
Петрова;Анна;;ВЕ-100001;ИС-22
`;

test('parses a UTF-8 semicolon list and normalizes the personal number', () => {
    const parsed = parseRosterText(sample);
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0].personalNumber, 'ВЕ-543875');
    assert.equal(parsed.rows[0].patronymic, 'Иванович');
    assert.equal(parsed.rows[1].patronymic, '');
    assert.equal(parsed.rows[1].groupNumber, 'ИС-22');
    assert.equal(normalizePersonalNumber(' ве-543875 '), 'ВЕ-543875');
    assert.equal(displayName(parsed.rows[0]), 'Иванов Иван Иванович');
    assert.match(rosterExportLine({ ...parsed.rows[0], link: 'http://localhost:3000/invite/abc' }), /ВЕ-543875;ИС-21;http:\/\/localhost:3000\/invite\/abc$/);
});

test('rejects a row without a personal number and duplicate numbers', () => {
    const parsed = parseRosterText('Иванов;Иван;Иванович;;ИС-21\nИванов;Иван;Иванович;ВЕ-1;ИС-21\nПетров;Пётр;Петрович;ве-1;ИС-21\n');
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.errors.length, 2);
});
