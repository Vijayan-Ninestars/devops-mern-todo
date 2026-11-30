#!/usr/bin/env node
'use strict';
/**
 * Test report generator.
 * Reads every JUnit XML file under --input and writes
 *   <output>/test-report.html   professional single-file report (also attached to the email)
 *   <output>/summary.json       machine-readable totals used by the email templates
 *   <output>/junit-merged.xml   one merged JUnit file (handy for tools that want a single file)
 *   <output>/test-report.xlsx   Excel report, one row per test case (also attached to the email)
 *
 * Usage: node generate-test-report.js --input reports --output reports/test-report
 * Meta shown in the report comes from env: NOTIFY_BUILD_VERSION, NOTIFY_ENVIRONMENT, NOTIFY_PIPELINE_URL ...
 * (it falls back to GitHub / GitLab built-in variables).
 */
const fs = require('fs');
const path = require('path');
const { XMLParser } = require('fast-xml-parser');   // installed by: npm ci --prefix scripts/reports
const { writeExcel, testType } = require('./excel-report');
const { scanAll } = require('../testcases/scan');
const { loadRegistry, sync } = require('../testcases/registry');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
}

const NAME = arg('name', 'test-report');                       // base file name: <name>.html / <name>.xlsx
const TITLE = arg('title', 'Test Execution Report');           // heading inside the HTML and Excel report
const INPUT = path.resolve(arg('input', 'reports'));
const OUTPUT = path.resolve(arg('output', path.join(INPUT, 'test-report')));

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (p.startsWith(OUTPUT)) return []; // never read our own output
    return e.isDirectory() ? walk(p) : p.toLowerCase().endsWith('.xml') && e.name !== 'junit-merged.xml' ? [p] : [];
  });
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  isArray: (name) => ['testsuite', 'testcase', 'failure', 'error', 'skipped'].includes(name),
});

const text = (node) => (typeof node === 'string' ? node : node && node['#text']) || '';
const failureMessage = (node) => {
  const n = Array.isArray(node) ? node[0] : node;
  if (!n) return '';
  if (typeof n === 'string') return n;
  return [n['@_message'], text(n)].filter(Boolean).join('\n');
};

function collectCases(suiteNode, out) {
  for (const tc of suiteNode.testcase || []) out.push(tc);
  for (const child of suiteNode.testsuite || []) collectCases(child, out);
}

/**
 * Works out WHAT a test case checks, from the way the test file is written.
 *   Jest (jest-junit, ancestor separator " > ", file attribute):
 *       describe('<source file>') > describe('<function>()') > test('<case>')
 *   Vitest: classname is the test file path, name is "describe > ... > case"
 * Returns { source, fn, title, testFile }.
 */
function classify(tc, label) {
  const classname = tc['@_classname'] || '';
  const name = tc['@_name'] || '(unnamed)';
  const isWeb = /web/i.test(label);
  const SRC = /\.[cm]?[jt]sx?(\s|$)/;

  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(classname)) {
    const parts = name.split(' > ');
    const title = parts.pop();
    return {
      ancestors: [...parts],
      testFile: 'apps/web/' + classname,
      source: 'apps/web/' + classname.replace(/\.(test|spec)(\.[cm]?[jt]sx?)$/, '$2'),
      fn: parts.join(' > ') || '(whole file)',
      title,
    };
  }

  const testFile = tc['@_file'] ? 'apps/api/' + String(tc['@_file']).split('\\').join('/').replace(/^\.?\//, '') : '';
  const parts = classname.split(' > ').filter(Boolean);
  if (parts.length && SRC.test(parts[0])) {
    const src = parts[0].replace(/\s*\(.*\)\s*$/, '');
    const full = /^(apps|src)\//.test(src) ? src : (isWeb ? 'apps/web/' : 'apps/api/src/') + src;
    return { ancestors: parts, testFile, source: full, fn: parts.slice(1).join(' > ') || '(whole file)', title: name };
  }
  const guess = testFile ? testFile.split('/').pop().replace(/\.(test|spec)(\.[cm]?[jt]sx?)$/, '$2') : '(unknown)';
  return { ancestors: parts, testFile, source: guess, fn: parts.join(' > ') || '(general)', title: name };
}

function parseFile(file) {
  const doc = parser.parse(fs.readFileSync(file, 'utf8'));
  const root = doc.testsuites || doc;
  const suites = root.testsuite || [];
  const cases = [];
  suites.forEach((s) => collectCases(s, cases));

  const label = path
    .basename(file, '.xml')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  const results = cases.map((tc) => {
    const failed = (tc.failure && tc.failure.length) || (tc.error && tc.error.length);
    const skipped = tc.skipped && tc.skipped.length;
    const c = classify(tc, label);
    return {
      suite: label,
      source: c.source,
      fn: c.fn,
      testFile: c.testFile,
      key: `${c.testFile}::${c.ancestors.join(' > ')}::${c.title}`, // same key as scripts/testcases/scan.js
      group: c.fn, // kept for older code paths
      name: c.title,
      time: Number(tc['@_time'] || 0),
      status: failed ? 'failed' : skipped ? 'skipped' : 'passed',
      message: failed ? failureMessage(tc.failure && tc.failure.length ? tc.failure : tc.error) : '',
    };
  });
  return { label, file, results };
}

async function main() {
  const files = walk(INPUT);
  const groups = files.map(parseFile).filter((g) => g.results.length);

  const all = groups.flatMap((g) => g.results);
  const sum = (arr, f) => arr.reduce((a, r) => a + f(r), 0);
  const summary = {
    generatedAt: new Date().toISOString(),
    total: all.length,
    passed: all.filter((r) => r.status === 'passed').length,
    failed: all.filter((r) => r.status === 'failed').length,
    skipped: all.filter((r) => r.status === 'skipped').length,
    durationSec: Math.round(sum(all, (r) => r.time) * 100) / 100,
    suites: groups.map((g) => ({
      name: g.label,
      total: g.results.length,
      passed: g.results.filter((r) => r.status === 'passed').length,
      failed: g.results.filter((r) => r.status === 'failed').length,
      skipped: g.results.filter((r) => r.status === 'skipped').length,
      durationSec: Math.round(sum(g.results, (r) => r.time) * 100) / 100,
    })),
    failures: all.filter((r) => r.status === 'failed').map((r) => ({ suite: r.suite, name: `${r.fn} > ${r.name}`.slice(0, 300), source: r.source, message: r.message })),
  };

  // Every test case, numbered exactly like the Excel sheet (TC-001, TC-002, ...). Used by the email body.
  // Permanent ID + version of every test case come from test-case-registry.json (see scripts/testcases).
  // versionState: current = registry matches the code | modified = code changed but version not raised
  //               new = test not in the registry yet   | unknown = test could not be matched
  const registry = loadRegistry();
  const { cases: scanned } = scanAll();
  let seq = 0;
  summary.cases = groups.flatMap((g) =>
    g.results.map((r) => {
      seq += 1;
      const entry = registry.cases[r.key];
      const now = scanned.get(r.key);
      let versionState = 'unknown';
      if (entry) versionState = now && now.hash !== entry.hash ? 'modified' : 'current';
      else if (now) versionState = 'new';
      return {
        id: entry ? entry.id : `NEW-${String(seq).padStart(3, '0')}`,
        version: entry ? entry.version : '-',
        versionState,
        type: testType(g.label),
        source: r.source,
        fn: r.fn,
        testFile: r.testFile,
        name: r.name,
        status: r.status,
        time: r.time,
      };
    })
  );
  const drift = sync(JSON.parse(JSON.stringify(registry)), scanned); // what is out of date (nothing is written)
  summary.versions = {
    registered: Object.keys(registry.cases).length,
    new: drift.created.length,
    modified: drift.changed.length,
    retired: drift.retired.length,
    upToDate: drift.created.length + drift.changed.length + drift.retired.length === 0,
  };
  // every version of every test case, for the "Version History" sheet
  summary.versionHistory = Object.values(registry.cases).flatMap((e) =>
    e.history.map((h) => ({
      id: e.id,
      version: h.version,
      date: h.date,
      commit: h.commit || '',
      change: h.change,
      fn: (e.ancestors || []).slice(1).join(' > ') || (e.ancestors || []).join(' > '),
      source: (e.ancestors || [])[0] || '',
      name: e.title,
      testFile: e.testFile,
      status: e.status,
      current: e.version === h.version,
    }))
  );

  // Roll-up: one row per function (source file + function) with its pass / fail counts.
  const byFn = new Map();
  for (const c of summary.cases) {
    const key = `${c.type}|${c.source}|${c.fn}`;
    if (!byFn.has(key)) byFn.set(key, { type: c.type, source: c.source, fn: c.fn, total: 0, passed: 0, failed: 0, skipped: 0 });
    const f = byFn.get(key);
    f.total += 1;
    f[c.status] += 1;
  }
  summary.functions = [...byFn.values()].map((f) => ({ ...f, result: f.failed ? 'FAILED' : f.passed ? 'PASSED' : 'SKIPPED' }));

  const env = process.env;
  const meta = {
    Project: env.NOTIFY_PROJECT || env.GITHUB_REPOSITORY || env.CI_PROJECT_PATH || '-',
    Environment: env.NOTIFY_ENVIRONMENT || env.CI_ENVIRONMENT_NAME || '-',
    'Build version': env.NOTIFY_BUILD_VERSION || env.BUILD_VERSION || '-',
    Branch: env.GITHUB_REF_NAME || env.CI_COMMIT_REF_NAME || env.NOTIFY_BRANCH || '-',
    'Commit ID': env.GITHUB_SHA || env.CI_COMMIT_SHA || env.NOTIFY_COMMIT_FULL || '-',
    'Pipeline run': env.GITHUB_RUN_ID || env.CI_PIPELINE_ID || '-',
    Generated: summary.generatedAt.replace('T', ' ').replace(/\.\d+Z$/, ' UTC'),
  };
  summary.meta = meta;

  fs.mkdirSync(OUTPUT, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT, 'summary.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(OUTPUT, `${NAME}.html`), renderHtml(summary, groups, meta));
  fs.writeFileSync(path.join(OUTPUT, 'junit-merged.xml'), mergedJunit(summary, groups));
  try {
    await writeExcel(path.join(OUTPUT, `${NAME}.xlsx`), summary, groups, meta, TITLE);
  } catch (err) {
    // The Excel file is a bonus: never lose the HTML report because of it.
    console.warn((process.env.GITHUB_ACTIONS === 'true' ? '::error::' : 'ERROR: ') + 'Could not write the Excel report (test-report.xlsx): ' + err.message);
  }

  console.log(
    `Test report: ${summary.total} tests, ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped ` +
      `(${summary.durationSec}s) from ${groups.length} file(s) -> ${path.join(OUTPUT, NAME + '.html')}`
  );
  console.log('Files written: ' + fs.readdirSync(OUTPUT).map((f) => `${f} (${fs.statSync(path.join(OUTPUT, f)).size} bytes)`).join(', '));
  // The email step decides how to react; this script only fails when it could not read anything useful.
  if (!summary.total) console.warn('WARNING: no test results found under ' + INPUT);
}

function mergedJunit(summary, groups) {
  const suites = groups
    .map(
      (g) =>
        `  <testsuite name="${esc(g.label)}" tests="${g.results.length}" failures="${g.results.filter((r) => r.status === 'failed').length}" skipped="${g.results.filter((r) => r.status === 'skipped').length}" time="${sum2(g.results)}">\n` +
        g.results
          .map((r) => {
            const body = r.status === 'failed' ? `<failure message="${esc(r.message.split('\n')[0])}">${esc(r.message)}</failure>` : r.status === 'skipped' ? '<skipped/>' : '';
            return `    <testcase classname="${esc(r.source + ' > ' + r.fn)}" name="${esc(r.name)}" time="${r.time}">${body}</testcase>`;
          })
          .join('\n') +
        `\n  </testsuite>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites tests="${summary.total}" failures="${summary.failed}" skipped="${summary.skipped}" time="${summary.durationSec}">\n${suites}\n</testsuites>\n`;
}
const sum2 = (arr) => Math.round(arr.reduce((a, r) => a + r.time, 0) * 100) / 100;

function renderHtml(s, groups, meta) {
  const caseByKey = new Map(s.cases.map((c, i) => [i, c]));
  let idx = 0;
  const verOf = (r) => {
    const c = caseByKey.get(r.__i);
    return c ? (c.version === '-' ? 'not versioned' : 'v' + c.version + (c.versionState === 'modified' ? ' (changed)' : '')) : '';
  };
  groups.forEach((g) => g.results.forEach((r) => { r.__i = idx++; }));
  const ok = s.failed === 0 && s.total > 0;
  const color = s.total === 0 ? '#b45309' : ok ? '#15803d' : '#b42318';
  const label = s.total === 0 ? 'NO RESULTS' : ok ? 'ALL TESTS PASSED' : `${s.failed} TEST(S) FAILED`;
  const passRate = s.total ? Math.round((s.passed / s.total) * 100) : 0;

  const card = (t, v, c) => `<div class="card"><div class="v" style="color:${c}">${v}</div><div class="t">${t}</div></div>`;
  const metaRows = Object.entries(meta).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');

  const suiteRows = s.suites
    .map((x) => `<tr><td>${esc(x.name)}</td><td class="n">${x.total}</td><td class="n g">${x.passed}</td><td class="n ${x.failed ? 'r' : ''}">${x.failed}</td><td class="n a">${x.skipped}</td><td class="n">${x.durationSec}s</td></tr>`)
    .join('');

  const failures = s.failures.length
    ? `<h2>Failed test cases (${s.failures.length})</h2>` +
      s.failures.map((f) => `<div class="fail"><div class="fn">${esc(f.name)}</div><div class="fs">${esc(f.suite)}</div><pre>${esc(String(f.message).slice(0, 4000))}</pre></div>`).join('')
    : '';

  const fnRows = (s.functions || [])
    .map(
      (f) =>
        `<tr><td>${esc(f.source)}</td><td><strong>${esc(f.fn)}</strong></td><td class="n">${f.total}</td><td class="n g">${f.passed}</td><td class="n ${f.failed ? 'r' : ''}">${f.failed}</td><td class="n a">${f.skipped}</td>` +
        `<td><span class="b ${f.result.toLowerCase()}">${f.result}</span></td></tr>`
    )
    .join('');
  const fnTable = fnRows
    ? `<h2>Results by function</h2><table><tr><th>Source file</th><th>Function / feature</th><th class="n">Cases</th><th class="n">Passed</th><th class="n">Failed</th><th class="n">Skipped</th><th>Result</th></tr>${fnRows}</table>`
    : '';

  const details = groups
    .map(
      (g) =>
        `<details><summary>${esc(g.label)} <span>(${g.results.length} tests)</span></summary><table class="list"><tr><th>Status</th><th>Version</th><th>Source file</th><th>Function</th><th>Test case</th><th class="n">Time</th></tr>` +
        g.results
          .map((r) => `<tr class="${r.status}"><td><span class="b ${r.status}">${r.status}</span></td><td>${esc(verOf(r))}</td><td>${esc(r.source)}</td><td>${esc(r.fn)}</td><td>${esc(r.name)}</td><td class="n">${r.time}s</td></tr>`)
          .join('') +
        `</table></details>`
    )
    .join('');

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(TITLE)} - ${esc(meta.Project)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f1f5f9;font:14px/1.5 Arial,Helvetica,sans-serif;color:#1e293b}
.wrap{max-width:980px;margin:0 auto;padding:24px 16px}
.hero{background:${color};color:#fff;border-radius:10px;padding:22px 26px}
.hero small{letter-spacing:1.2px;font-weight:700;opacity:.85}.hero h1{margin:4px 0 0;font-size:26px}
.bar{height:10px;background:rgba(255,255,255,.3);border-radius:6px;margin-top:14px;overflow:hidden}.bar i{display:block;height:100%;width:${passRate}%;background:#fff}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin:16px 0}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:14px;text-align:center}.card .v{font-size:28px;font-weight:700}.card .t{font-size:11px;letter-spacing:.6px;text-transform:uppercase;color:#64748b}
h2{font-size:17px;margin:26px 0 10px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden}
th,td{padding:8px 12px;text-align:left;border-top:1px solid #e2e8f0;font-size:13px}th{background:#f8fafc;color:#475569}
.n{text-align:right}.g{color:#15803d}.r{color:#b42318;font-weight:700}.a{color:#b45309}
.meta th{width:200px}
.fail{background:#fef2f2;border-left:4px solid #b42318;border-radius:4px;padding:10px 14px;margin:0 0 10px}.fn{font-weight:700;color:#7f1d1d}.fs{font-size:12px;color:#991b1b;margin-bottom:6px}
pre{margin:0;white-space:pre-wrap;word-break:break-word;font:12px/1.5 Consolas,Menlo,monospace;color:#450a0a}
details{background:#fff;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 10px}summary{cursor:pointer;padding:10px 14px;font-weight:700}summary span{font-weight:400;color:#64748b}
.list{border:0;border-radius:0}.b{display:inline-block;min-width:62px;text-align:center;padding:1px 8px;border-radius:10px;font-size:11px;font-weight:700;color:#fff}.b.passed{background:#15803d}.b.failed{background:#b42318}.b.skipped{background:#b45309}
footer{margin-top:24px;font-size:12px;color:#94a3b8;text-align:center}
</style></head><body><div class="wrap">
<div class="hero"><small>${esc(TITLE.toUpperCase())}</small><h1>${label}</h1><div>${esc(meta.Project)} &middot; ${esc(meta.Environment)} &middot; ${esc(meta.Branch)}</div><div class="bar"><i></i></div></div>
<div class="cards">${card('Total', s.total, '#0f172a')}${card('Passed', s.passed, '#15803d')}${card('Failed', s.failed, s.failed ? '#b42318' : '#64748b')}${card('Skipped', s.skipped, '#b45309')}${card('Duration', s.durationSec + 's', '#0f172a')}${card('Pass rate', passRate + '%', color)}</div>
<h2>Build information</h2><table class="meta">${metaRows}</table>
<h2>Results by suite</h2><table><tr><th>Suite</th><th class="n">Total</th><th class="n">Passed</th><th class="n">Failed</th><th class="n">Skipped</th><th class="n">Time</th></tr>${suiteRows}</table>
${fnTable}
${failures}
<h2>All test cases</h2>${details}
<footer>Generated automatically by the CI/CD pipeline &middot; ${esc(meta.Generated)}</footer>
</div></body></html>`;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
