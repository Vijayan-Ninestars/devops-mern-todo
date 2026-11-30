'use strict';
/** Self-test for the test case scanner and the version logic. Run: node --test scripts/testcases */
const test = require('node:test');
const assert = require('node:assert');
const { scanText } = require('./scan');
const { sync, bumpVersion } = require('./registry');

const FILE = 'apps/api/tests/x.test.js';

test('finds nested describe / test and builds the key file::describe > describe::title', () => {
  const found = scanText(
    `describe('a.js', () => { describe('fn()', () => { test('does X', () => { expect(1).toBe(1); }); it('does Y', () => {}); }); });`,
    FILE
  );
  assert.deepStrictEqual(found.map((f) => f.key), [`${FILE}::a.js > fn()::does X`, `${FILE}::a.js > fn()::does Y`]);
});

test('describeDb / describe.skip count as groups and test.skip as a test', () => {
  const found = scanText(`describeDb('db', () => { test.skip('later', () => {}); });`, FILE);
  assert.strictEqual(found[0].key, `${FILE}::db::later`);
});

test('a comment or a whitespace change does not change the hash, a code change does', () => {
  const h = (code) => scanText(`describe('g', () => { test('t', () => { ${code} }); });`, FILE)[0].hash;
  const base = h('expect(a).toBe(1);');
  assert.strictEqual(h('// note\n   expect(a).toBe(1);  '), base);
  assert.notStrictEqual(h('expect(a).toBe(2);'), base);
});

test('regex literals, strings with brackets and JSX self-closing tags do not confuse the scanner', () => {
  const src = `
    describe('g', () => {
      test('one', () => { expect(x).toMatch(/not (found|here)/i); render(<Form onSubmit={fn()} />); const s = "a ) b ' c"; });
      test('two', () => {});
    });`;
  assert.deepStrictEqual(scanText(src, FILE).map((f) => f.title), ['one', 'two']);
});

test('bumpVersion: minor by default, major on request', () => {
  assert.strictEqual(bumpVersion('1.0'), '1.1');
  assert.strictEqual(bumpVersion('1.9'), '1.10');
  assert.strictEqual(bumpVersion('1.4', true), '2.0');
});

test('sync: new -> 1.0, changed -> 1.1, removed -> retired, unchanged stays', () => {
  const t = (title, hash) => [`${FILE}::g::${title}`, { key: `${FILE}::g::${title}`, testFile: FILE, ancestors: ['g'], title, hash }];
  const registry = { nextId: 1, cases: {} };
  sync(registry, new Map([t('a', 'h1'), t('b', 'h1')]), { apply: true, date: '2026-01-01' });
  assert.deepStrictEqual(Object.values(registry.cases).map((c) => [c.id, c.version]), [['TC-001', '1.0'], ['TC-002', '1.0']]);

  const r = sync(registry, new Map([t('a', 'h2'), t('c', 'h1')]), { apply: true, note: 'why', date: '2026-02-02' });
  assert.deepStrictEqual([r.created.length, r.changed.length, r.retired.length], [1, 1, 1]);
  assert.strictEqual(registry.cases[`${FILE}::g::a`].version, '1.1');
  assert.strictEqual(registry.cases[`${FILE}::g::a`].history[1].change, 'why');
  assert.strictEqual(registry.cases[`${FILE}::g::b`].status, 'retired');
  assert.strictEqual(registry.cases[`${FILE}::g::c`].id, 'TC-003'); // ids are never reused
});
