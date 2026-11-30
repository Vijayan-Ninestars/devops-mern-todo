'use strict';
/**
 * Test case scanner (no dependencies).
 * Reads the test files of the repo and returns one entry per test case with a fingerprint (hash) of the
 * test's code. When the code of a test changes, its hash changes; update-registry.js then raises its version.
 *
 * Understands the usual Jest / Vitest layout:
 *   describe('modules/todos/todos.service.js', () => { describe('getById()', () => { test('does X', () => {...}) }) })
 * Any call whose name starts with "describe" (describe, describe.skip, describeDb ...) is a group,
 * and `test(` / `it(` (with .skip / .only) is a test case.
 *
 * The KEY of a test case is  "<test file>::<describe > describe>::<test title>"  and is the same key the
 * report generator builds from the JUnit XML, so reports and registry always agree.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const SOURCES = [
  { dir: 'apps/api/tests', match: /\.test\.[cm]?js$/ },
  { dir: 'apps/web/src', match: /\.(test|spec)\.[cm]?[jt]sx?$/ },
];

function walk(dir, match, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'coverage') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, match, out);
    else if (match.test(e.name)) out.push(p);
  }
  return out.sort();
}

/**
 * Blanks out comments, strings, template literals and regex literals (keeping every position), so that
 * brackets can be matched safely. Returns { masked, noComments }.
 */
function mask(text) {
  const n = text.length;
  const masked = text.split('');
  const noComments = text.split('');
  const blank = (arr, from, to) => {
    for (let k = from; k < to; k += 1) if (arr[k] !== '\n') arr[k] = ' ';
  };
  let prev = ''; // previous significant (non-space) character, to tell a regex from a division
  let i = 0;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '/' && d === '/') {
      let j = i;
      while (j < n && text[j] !== '\n') j += 1;
      blank(masked, i, j);
      blank(noComments, i, j);
      i = j;
    } else if (c === '/' && d === '*') {
      let j = text.indexOf('*/', i + 2);
      j = j === -1 ? n : j + 2;
      blank(masked, i, j);
      blank(noComments, i, j);
      i = j;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && text[j] !== c) {
        if (text[j] === '\\') j += 1;
        if (c !== '`' && text[j] === '\n') break;
        j += 1;
      }
      blank(masked, i + 1, j);
      prev = c;
      i = j + 1;
    } else if (c === '/' && d !== '>' && /[(,=:[!&|?{;]/.test(prev || '(')) {
      // a "/" after one of these characters starts a regex literal (not a division, not a JSX "/>")
      let j = i + 1;
      let inClass = false;
      while (j < n && text[j] !== '\n') {
        if (text[j] === '\\') j += 1;
        else if (text[j] === '[') inClass = true;
        else if (text[j] === ']') inClass = false;
        else if (text[j] === '/' && !inClass) break;
        j += 1;
      }
      blank(masked, i + 1, j);
      prev = '/';
      i = j + 1;
    } else {
      if (!/\s/.test(c)) prev = c;
      i += 1;
    }
  }
  return { masked: masked.join(''), noComments: noComments.join('') };
}

function matchingParen(masked, open) {
  let depth = 0;
  for (let i = open; i < masked.length; i += 1) {
    if (masked[i] === '(') depth += 1;
    else if (masked[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** First argument of a call, when it is a string literal. */
function readTitle(text, open) {
  let i = open + 1;
  while (/\s/.test(text[i])) i += 1;
  const q = text[i];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  let out = '';
  for (let j = i + 1; j < text.length; j += 1) {
    if (text[j] === '\\') {
      out += text[j + 1];
      j += 1;
    } else if (text[j] === q) return out;
    else out += text[j];
  }
  return null;
}

const hashOf = (s) => crypto.createHash('sha1').update(s.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 12);

function scanText(text, testFile) {
  const { masked, noComments } = mask(text);
  const re = /(?<![\w.$])(describe\w*(?:\.\w+)?|test(?:\.\w+)?|it(?:\.\w+)?)\s*\(/g;
  const stack = [];
  const found = [];
  let m;
  while ((m = re.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = matchingParen(masked, open);
    if (close === -1) continue;
    while (stack.length && stack[stack.length - 1].end < m.index) stack.pop();
    const title = readTitle(text, open);
    if (title === null) continue;
    if (m[1].startsWith('describe')) {
      stack.push({ title, end: close });
    } else {
      const ancestors = stack.map((s) => s.title);
      found.push({
        key: `${testFile}::${ancestors.join(' > ')}::${title}`,
        testFile,
        ancestors,
        title,
        hash: hashOf(noComments.slice(open, close + 1)),
      });
    }
  }
  return found;
}

/** Scans the whole repo. Returns a Map key -> { key, testFile, ancestors, title, hash }. */
function scanAll(root = ROOT) {
  const map = new Map();
  const duplicates = [];
  for (const { dir, match } of SOURCES) {
    for (const abs of walk(path.join(root, dir), match)) {
      const rel = path.relative(root, abs).split(path.sep).join('/');
      for (const t of scanText(fs.readFileSync(abs, 'utf8'), rel)) {
        if (map.has(t.key)) duplicates.push(t.key);
        else map.set(t.key, t);
      }
    }
  }
  return { cases: map, duplicates };
}

module.exports = { scanAll, scanText, ROOT };
