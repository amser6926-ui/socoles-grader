import assert from 'node:assert/strict';
import test from 'node:test';
import { groupQuestionsByTopic, isKnownTopic, QUESTION_TOPICS } from './questionTopics.ts';

test('questions stay visible until a topic is chosen, then group in the planned order', () => {
    const groups = groupQuestionsByTopic([
        { title: 'Удаление таблицы', topic: null },
        { title: 'Простая таблица', topic: 'CREATE / ALTER / DROP' },
        { title: 'Выборка', topic: 'SELECT' },
        { title: 'Чужое', topic: 'не тема' },
    ]);
    assert.deepEqual(groups.map((g) => g.topic), ['CREATE / ALTER / DROP', 'SELECT', null]);
    assert.equal(groups[0].items[0].title, 'Простая таблица');
    assert.equal(groups[2].items.length, 2);
    assert.equal(isKnownTopic('GRANT / REVOKE'), true);
    assert.equal(isKnownTopic(''), true);
    assert.equal(isKnownTopic('другое'), false);
    assert.equal(QUESTION_TOPICS.length, 4);
});
