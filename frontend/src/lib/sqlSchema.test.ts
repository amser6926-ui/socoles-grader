import assert from 'node:assert/strict';
import test from 'node:test';
import { extractSchema } from './sqlSchema.ts';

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
