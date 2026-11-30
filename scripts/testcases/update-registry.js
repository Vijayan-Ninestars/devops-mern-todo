#!/usr/bin/env node
'use strict';
/**
 * Test case versions.
 *
 *   node scripts/testcases/update-registry.js                    update the registry (new tests get 1.0, changed tests +0.1)
 *   node scripts/testcases/update-registry.js --note "why"       same, with the reason saved in the history
 *   node scripts/testcases/update-registry.js --major            changed tests get a MAJOR bump (1.4 -> 2.0)
 *   node scripts/testcases/update-registry.js --check            only report what is out of date (CI); exit 0
 *   node scripts/testcases/update-registry.js --check --strict   same, but exit 1 when something is out of date
 *   node scripts/testcases/update-registry.js --list             print every test case with id and version
 *
 * Shortcuts from the repo root:  npm run testcases:update   |   npm run testcases:check   |   npm run testcases:list
 * Afterwards commit test-case-registry.json together with your test changes.
 */
const { execSync } = require('child_process');
const { scanAll } = require('./scan');
const { loadRegistry, saveRegistry, sync, REGISTRY_FILE } = require('./registry');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const value = (f) => {
  const i = args.indexOf(f);
  return i > -1 ? args[i + 1] : '';
};

function gitCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

const { cases: scanned, duplicates } = scanAll();
const registry = loadRegistry();
const short = (key) => key.split('::').slice(1).join('  >  ');

if (duplicates.length) {
  console.warn('WARNING: two tests have the same file + describe + title, give them different titles:');
  duplicates.forEach((k) => console.warn('  - ' + short(k)));
}

if (has('--list')) {
  for (const [key, e] of Object.entries(registry.cases)) console.log(`${e.id}  v${e.version}  ${e.status === 'retired' ? '[retired] ' : ''}${short(key)}`);
  console.log(`\n${Object.keys(registry.cases).length} test cases in the registry`);
  process.exit(0);
}

const apply = !has('--check');
const result = sync(registry, scanned, { apply, note: value('--note'), major: has('--major'), commit: gitCommit() });

const show = (title, keys, mark) => {
  if (!keys.length) return;
  console.log(`\n${title} (${keys.length}):`);
  keys.slice(0, 40).forEach((k) => console.log(`  ${mark} ${registry.cases[k] ? registry.cases[k].id + '  ' : ''}${short(k)}`));
  if (keys.length > 40) console.log(`  ... and ${keys.length - 40} more`);
};
show(apply ? 'New test cases (version 1.0)' : 'New test cases NOT in the registry', result.created, '+');
show(apply ? 'Changed test cases (version raised)' : 'Changed test cases whose version was NOT raised', result.changed, '~');
show('Retired test cases (removed from the code)', result.retired, '-');
show('Test cases added back', result.revived, '+');
console.log(`\nUnchanged: ${result.unchanged}`);

const outOfDate = result.created.length + result.changed.length + result.retired.length + result.revived.length;
if (apply) {
  if (outOfDate) {
    saveRegistry(registry);
    console.log(`\nSaved ${REGISTRY_FILE}\nCommit it together with your test changes.`);
  } else {
    console.log('\nRegistry is already up to date. Nothing to save.');
  }
} else if (outOfDate) {
  const msg = `Test case versions are out of date (${result.created.length} new, ${result.changed.length} changed, ${result.retired.length} retired). Run: npm run testcases:update  and commit test-case-registry.json`;
  console.log(process.env.GITHUB_ACTIONS === 'true' ? `::warning::${msg}` : `\nWARNING: ${msg}`);
  if (has('--strict')) process.exit(1);
} else {
  console.log('\nAll test case versions are up to date.');
}
