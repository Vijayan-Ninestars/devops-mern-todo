'use strict';
/**
 * Test case registry: test-case-registry.json (committed to git).
 * Gives every test case a permanent ID (TC-001 ...) and a version (1.0, 1.1, 2.0 ...), and keeps the history.
 *
 *   {
 *     "schema": 1, "nextId": 100,
 *     "cases": {
 *       "<key>": { "id": "TC-001", "version": "1.1", "hash": "...", "title": "...", "testFile": "...", "ancestors": [...],
 *                  "status": "active" | "retired", "createdAt": "2026-11-30", "updatedAt": "2026-12-02",
 *                  "history": [ { "version": "1.0", "date": "...", "commit": "...", "change": "Created" }, ... ] }
 *     }
 *   }
 */
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./scan');

const REGISTRY_FILE = path.join(ROOT, 'test-case-registry.json');

function loadRegistry(file = REGISTRY_FILE) {
  if (!fs.existsSync(file)) return { schema: 1, nextId: 1, cases: {} };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function saveRegistry(registry, file = REGISTRY_FILE) {
  // keep the file stable and easy to review in git: entries ordered by id
  const ordered = Object.entries(registry.cases).sort((a, b) => a[1].id.localeCompare(b[1].id));
  const out = { schema: 1, nextId: registry.nextId, cases: Object.fromEntries(ordered) };
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
}

const pad = (n) => `TC-${String(n).padStart(3, '0')}`;

/** 1.0 -> 1.1 (content changed) or 1.4 -> 2.0 (major). */
function bumpVersion(version, major = false) {
  const [a, b] = String(version).split('.').map((x) => Number(x) || 0);
  return major ? `${a + 1}.0` : `${a}.${b + 1}`;
}

/**
 * Compares the scanned tests with the registry.
 * Returns the lists and (when apply = true) updates `registry` in memory.
 */
function sync(registry, scanned, { apply = false, note = '', major = false, commit = '', date = new Date().toISOString().slice(0, 10) } = {}) {
  const result = { created: [], changed: [], retired: [], revived: [], unchanged: 0 };

  for (const [key, t] of scanned) {
    const entry = registry.cases[key];
    if (!entry) {
      result.created.push(key);
      if (apply) {
        registry.cases[key] = {
          id: pad(registry.nextId++),
          version: '1.0',
          hash: t.hash,
          title: t.title,
          testFile: t.testFile,
          ancestors: t.ancestors,
          status: 'active',
          createdAt: date,
          updatedAt: date,
          history: [{ version: '1.0', date, commit, change: note || 'Created' }],
        };
      }
    } else if (entry.hash !== t.hash) {
      result.changed.push(key);
      if (apply) {
        entry.version = bumpVersion(entry.version, major);
        entry.hash = t.hash;
        entry.updatedAt = date;
        entry.status = 'active';
        entry.history.push({ version: entry.version, date, commit, change: note || 'Test changed' });
      }
    } else if (entry.status === 'retired') {
      result.revived.push(key);
      if (apply) {
        entry.status = 'active';
        entry.updatedAt = date;
        entry.history.push({ version: entry.version, date, commit, change: note || 'Test added back' });
      }
    } else {
      result.unchanged += 1;
    }
  }

  for (const [key, entry] of Object.entries(registry.cases)) {
    if (!scanned.has(key) && entry.status !== 'retired') {
      result.retired.push(key);
      if (apply) {
        entry.status = 'retired';
        entry.updatedAt = date;
        entry.history.push({ version: entry.version, date, commit, change: note || 'Retired (test removed)' });
      }
    }
  }
  return result;
}

module.exports = { loadRegistry, saveRegistry, bumpVersion, sync, REGISTRY_FILE };
