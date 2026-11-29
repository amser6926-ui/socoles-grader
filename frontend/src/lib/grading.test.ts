import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { displayFeedback } from '../i18n/labels.ts';
import {
    attemptsForReview,
    feedbackForFailedGrade,
    graderErrorMessage,
    gradingFieldsForQuestion,
    parseGraderPayload,
    redactQuestionForStudent,
    referenceQueries,
    studentGradeInput,
    studentGraderPayload,
} from './grading.ts';

const root = path.resolve(import.meta.dirname, '../..');

function read(rel: string) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

const question = {
    modelSql: 'CREATE TABLE copy (id int);',
    modelQueries: ['CREATE TABLE copy (id int);', 'INSERT INTO copy VALUES (1);'],
    initSql: 'CREATE TABLE src (id int);',
    useDefaultGrading: true,
    gradingOptions: { syntaxSensitivity: '0 Absent' },
};

test('reference queries prefer a non-blank list and otherwise use model sql', () => {
    assert.deepEqual(referenceQueries(question.modelQueries, question.modelSql), question.modelQueries);
    assert.deepEqual(referenceQueries(['', '   '], 'CREATE TABLE card (num char(8));'), ['CREATE TABLE card (num char(8));']);
    assert.deepEqual(referenceQueries(null, ''), []);
    assert.deepEqual(referenceQueries(['  SELECT 1'], ''), ['  SELECT 1']);
});

test('mid-test grade ignores client model and init sql', () => {
    const input = studentGradeInput({
        questionId: 'q-copy',
        sql: 'CREATE TABLE copy (id int);',
        attempt: 2.9,
        model_queries: ['DROP TABLE secret'],
        modelSql: 'SECRET MODEL',
        sql_data: 'SECRET INIT',
        initSql: 'SECRET INIT',
        gradingOptions: { syntaxSensitivity: '0 Absent' },
    });
    assert.deepEqual(input, { questionId: 'q-copy', sql: 'CREATE TABLE copy (id int);', attempt: 2 });
    assert.equal(JSON.stringify(input).includes('SECRET'), false);
    const payload = studentGraderPayload({
        studentLabel: 'student@example.com',
        attempt: input.attempt,
        sql: input.sql,
        question,
    });
    assert.deepEqual(payload.model_queries, question.modelQueries);
    assert.equal(payload.sql_data, question.initSql);
    assert.equal(payload.sql_create_data, question.initSql);
    assert.equal(payload.syntax, 3);
    assert.equal(JSON.stringify(payload).includes('SECRET'), false);
    assert.equal('modelSql' in payload, false);
    assert.equal('initSql' in payload, false);
    assert.equal('gradingOptions' in payload, false);
});

test('custom grading options apply only when defaults are turned off', () => {
    const defaults = gradingFieldsForQuestion({ useDefaultGrading: true, gradingOptions: { syntaxSensitivity: '0 Absent', checkOrder: true } });
    assert.equal(defaults.syntax, 3);
    assert.equal(defaults.semantics, 8);
    assert.equal(defaults.results, 3);
    assert.equal(defaults.prop_order, 5);
    assert.equal(defaults.edit_dist, 4);
    assert.equal(defaults.tree_dist, 4);
    assert.equal(defaults.check_order, 0);
    assert.equal(defaults.auto_db, 0);
    assert.equal(defaults.num_db, 0);
    assert.equal(defaults.dbname, '');
    assert.equal(defaults.use_postgresql, true);
    const custom = gradingFieldsForQuestion({
        useDefaultGrading: false,
        gradingOptions: { syntaxSensitivity: '0 Absent', semanticsSensitivity: '2 Levels', checkOrder: true, use_postgresql: false, dbName: 'lab' },
    });
    assert.equal(custom.syntax, 0);
    assert.equal(custom.semantics, 2);
    assert.equal(custom.check_order, 1);
    assert.equal(custom.use_postgresql, false);
    assert.equal(custom.dbname, 'lab');
});

test('student question view drops model, init, and grading options', () => {
    const row = redactQuestionForStudent({
        id: 'q1',
        title: 'Логический тип',
        prompt: 'CREATE TABLE copy',
        ...question,
    });
    assert.equal(row.title, 'Логический тип');
    assert.equal(row.prompt, 'CREATE TABLE copy');
    assert.equal('modelSql' in row, false);
    assert.equal('modelQueries' in row, false);
    assert.equal('initSql' in row, false);
    assert.equal('gradingOptions' in row, false);
    assert.match(read('src/app/api/questions/[id]/route.ts'), /redactQuestionForStudent/);
});

test('grader failures keep a readable message', () => {
    const message = graderErrorMessage(500, 'Internal Server Error: vector::_M_range_check\n');
    assert.equal(message, 'Grader error (500): Internal Server Error: vector::_M_range_check');
    assert.equal(graderErrorMessage(500, '   '), 'Grader error (500)');
    assert.deepEqual(feedbackForFailedGrade([], message), [message]);
    assert.deepEqual(feedbackForFailedGrade(['RESULTS: Correct! Well done.'], message), ['RESULTS: Correct! Well done.']);
    assert.match(displayFeedback(message), /Ошибка автопроверки \(500\)/);
    assert.match(displayFeedback(message), /vector::_M_range_check/);
    assert.equal(displayFeedback('This question has no model query.'), 'У вопроса нет эталонного запроса.');
    assert.equal(displayFeedback('The grader returned no score.'), 'Автопроверка не вернула оценку.');
});

test('grader payload reads Grade, feedback, and rubric, including a zero', () => {
    const parsed = parseGraderPayload([{
        Grade: '2.00',
        Feedback: ' RESULTS: Correct! Well done. ',
        Rubric: { syntax: 1, semantics: 1, results: 1 },
    }]);
    assert.equal(parsed.grade, 2);
    assert.deepEqual(parsed.feedback, [' RESULTS: Correct! Well done. ']);
    assert.equal(parsed.rubric?.results, 1);
    assert.equal(parseGraderPayload([{ Grade: 0, Feedback: '' }]).grade, 0);
    assert.equal(parseGraderPayload({}).grade, null);
});

test('review shows the saved answer when attempt history is empty', () => {
    const saved = {
        id: 'qs-1',
        sql: 'CREATE TABLE copy (id int);',
        grade: 2,
        feedback: ['RESULTS: Correct! Well done.'],
        rubric: { syntax: 1, semantics: 1, results: 1, absent: {} },
        status: 'Auto-graded',
        attempt: 0,
        questionId: 'q-copy',
    };
    const attempts = attemptsForReview([], saved);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].sql, saved.sql);
    assert.equal(attempts[0].grade, 2);
    assert.deepEqual(attempts[0].feedback, saved.feedback);
    assert.equal(attempts[0].attempt, 1);
    assert.equal(attemptsForReview([], { id: 'empty', sql: '   ', grade: null, feedback: [] }).length, 0);
    assert.equal(attemptsForReview([], { id: 'qs-2', sql: 'CREATE TABLE card (num char(8));', grade: '2.00' as unknown as number }).at(0)?.grade, 2);
});

test('review keeps history that already matches and appends a newer saved grade', () => {
    const saved = { id: 'qs-1', sql: 'CREATE TABLE card (num char(8));', grade: 2, feedback: ['ok'], attempt: 1 };
    const same = attemptsForReview([{ id: 'a1', sql: saved.sql, grade: 2, feedback: ['ok'], attempt: 1 }], saved);
    assert.equal(same.length, 1);
    const stale = attemptsForReview([{ id: 'a1', sql: 'SELECT 1', grade: 0, feedback: ['old'], attempt: 1 }], saved);
    assert.equal(stale.length, 2);
    assert.equal(stale[1].sql, saved.sql);
    assert.equal(stale[1].grade, 2);
    assert.equal(stale[1].attempt, 2);
});

test('student grade route and review screens use the fixed paths', () => {
    const route = read('src/app/api/student-grade/route.ts');
    assert.match(route, /studentGraderPayload/);
    assert.match(route, /studentGradeInput/);
    assert.match(route, /studentMayUseQuestion/);
    assert.match(route, /redact|grade: parsed.grade/);
    assert.doesNotMatch(route, /model_queries:\s*(body|input|payload)/);
    assert.match(read('src/features/student/StudentAssignmentPlayer.tsx'), /\/api\/student-grade/);
    assert.match(read('src/features/student/StudentAssignmentPlayer.tsx'), /includes\('unavailable or timed out'\)/);
    assert.match(read('src/features/student/StudentSubmissionReview.tsx'), /attemptsForReview/);
    assert.match(read('src/features/instructor/InstructorSubmissionPlayer.tsx'), /attemptsForReview/);
    assert.match(read('src/app/api/grade-submission/route.ts'), /graderErrorMessage/);
    assert.match(read('src/app/api/grade-submission/route.ts'), /Do not increment attempt or create history/);
});
