import assert from 'node:assert/strict';
import test from 'node:test';
import { extractSchema } from './sqlSchema.ts';
import { storedGradeFromPoints } from './localeNumber.ts';

test('schema handout keeps inserted rows, including commas inside text', () => {
    const schema = extractSchema(`
        CREATE TABLE rtp (nom_vch text primary key, disloc text, radar_type text, form_year int, post_count int);
        INSERT INTO rtp (nom_vch, disloc, radar_type, form_year, post_count) VALUES
        ('в/ч-1', 'Москва, север', 'Гамма-С1', 1990, 3),
        ('в/ч-2', 'Тула', 'Десна', 1988, 2);
        CREATE TABLE rtp_post (post_id int, nom_vch text, post_name text, height_m int);
        INSERT INTO rtp_post VALUES (1, 'в/ч-1', 'Север', 12);
    `);
    const rtp = schema.find((table) => table.name === 'rtp');
    const post = schema.find((table) => table.name === 'rtp_post');
    assert.equal(rtp?.rows.length, 2);
    assert.deepEqual(rtp?.rows[0], ['в/ч-1', 'Москва, север', 'Гамма-С1', '1990', '3']);
    assert.equal(rtp?.columns[0].pk, true);
    assert.deepEqual(post?.rows[0], ['1', 'в/ч-1', 'Север', '12']);
});

test('CREATE TABLE IF NOT EXISTS is visible in the schema tab', () => {
    const schema = extractSchema(`
        CREATE TABLE IF NOT EXISTS rtp (id int primary key, name text);
        create table zrp (code varchar(8), qty int);
        CREATE TABLE unit_short (id int, title text);
    `);
    assert.deepEqual(schema.map((table) => table.name), ['rtp', 'zrp', 'unit_short']);
    assert.equal(schema[0].columns[0].pk, true);
    assert.equal(schema[1].columns[0].name, 'code');
});

test('a typed point score is stored as a fraction of the question maximum', () => {
    assert.equal(storedGradeFromPoints(2, 6), 2 / 6);
    assert.equal(storedGradeFromPoints(2, 2), 1);
    assert.equal(storedGradeFromPoints(Number('2,00'.replace(',', '.')), 6), 2 / 6);
    assert.equal(storedGradeFromPoints(2, 0), null);
});
