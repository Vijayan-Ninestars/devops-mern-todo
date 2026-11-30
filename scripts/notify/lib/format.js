'use strict';
const fs = require('fs');
const { escapeHtml } = require('./render');

const SENSITIVE_NAME = /(PASS(WORD)?|TOKEN|SECRET|PRIVATE|CREDENTIAL|API_?KEY|ACCESS_?KEY)/i;

/**
 * Builds a function that hides secrets in any text that goes into an email.
 * It masks (1) the VALUE of every environment variable whose name looks sensitive and
 * (2) common secret shapes (private keys, GitHub / AWS tokens, password=... pairs).
 */
function buildMasker(env = process.env) {
  const values = Object.entries(env)
    .filter(([k, v]) => SENSITIVE_NAME.test(k) && typeof v === 'string' && v.length >= 4)
    .map(([, v]) => v)
    .sort((a, b) => b.length - a.length);

  return (text) => {
    let out = String(text ?? '');
    for (const v of values) out = out.split(v).join('***');
    return out
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '***PRIVATE KEY***')
      .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '***')
      .replace(/\bAKIA[0-9A-Z]{16}\b/g, '***')
      .replace(/\b(password|passwd|pwd|token|secret|api[_-]?key)\s*[=:]\s*\S+/gi, '$1=***');
  };
}

const stripAnsi = (s) => String(s).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');

function humanDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m ${s % 60}s`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

/** Last N lines of a log file as a safe <pre> block (escaped + secrets masked). */
function logTailHtml(file, lines, mask) {
  if (!file || !fs.existsSync(file)) return '';
  const raw = stripAnsi(fs.readFileSync(file, 'utf8')).split(/\r?\n/);
  const tail = raw.slice(-lines).join('\n').trim();
  if (!tail) return '';
  return (
    '<pre style="margin:0;padding:12px 14px;background:#0f172a;color:#e2e8f0;border-radius:6px;' +
    'font:12px/1.5 Consolas,Menlo,monospace;white-space:pre-wrap;word-break:break-word;">' +
    escapeHtml(mask(tail)) +
    '</pre>'
  );
}

const pill = (label, value, color) =>
  `<td align="center" style="padding:10px 6px;background:#ffffff;border:1px solid #e2e8f0;border-radius:6px;">` +
  `<div style="font:700 22px Arial,sans-serif;color:${color};">${value}</div>` +
  `<div style="font:11px Arial,sans-serif;color:#64748b;text-transform:uppercase;letter-spacing:.5px;">${label}</div></td>`;

/** HTML summary table for the test-report email, built from summary.json. */
function testSummaryHtml(summary) {
  if (!summary) return '';
  const color = summary.failed > 0 ? '#b42318' : '#15803d';
  const rows = (summary.suites || [])
    .map(
      (s) =>
        `<tr><td style="padding:6px 8px;border-top:1px solid #e2e8f0;">${escapeHtml(s.name)}</td>` +
        `<td align="right" style="padding:6px 8px;border-top:1px solid #e2e8f0;">${s.total}</td>` +
        `<td align="right" style="padding:6px 8px;border-top:1px solid #e2e8f0;color:#15803d;">${s.passed}</td>` +
        `<td align="right" style="padding:6px 8px;border-top:1px solid #e2e8f0;color:${s.failed ? '#b42318' : '#64748b'};">${s.failed}</td>` +
        `<td align="right" style="padding:6px 8px;border-top:1px solid #e2e8f0;color:#b45309;">${s.skipped}</td>` +
        `<td align="right" style="padding:6px 8px;border-top:1px solid #e2e8f0;">${humanDuration(s.durationSec)}</td></tr>`
    )
    .join('');
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin:0 -6px;"><tr>` +
    pill('Total', summary.total, '#0f172a') +
    pill('Passed', summary.passed, '#15803d') +
    pill('Failed', summary.failed, summary.failed ? '#b42318' : '#64748b') +
    pill('Skipped', summary.skipped, '#b45309') +
    pill('Duration', humanDuration(summary.durationSec), color) +
    `</tr></table>` +
    (rows
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font:13px Arial,sans-serif;">` +
        `<tr style="background:#f1f5f9;color:#475569;font-size:11px;text-transform:uppercase;">` +
        `<th align="left" style="padding:6px 8px;">Suite</th><th align="right" style="padding:6px 8px;">Total</th>` +
        `<th align="right" style="padding:6px 8px;">Pass</th><th align="right" style="padding:6px 8px;">Fail</th>` +
        `<th align="right" style="padding:6px 8px;">Skip</th><th align="right" style="padding:6px 8px;">Time</th></tr>` +
        rows +
        `</table>`
      : '')
  );
}

/** Small version label: v1.1 (grey), amber when the test changed or is new and its version was not raised yet. */
function versionBadge(c) {
  if (c.versionState === 'new') return `<span style="font:700 10px Arial,sans-serif;color:#92400e;background:#fef3c7;padding:2px 6px;border-radius:10px;">NEW</span>`;
  if (c.versionState === 'unknown') return '<span style="color:#94a3b8;">-</span>';
  const changed = c.versionState === 'modified';
  return `<span style="font:700 11px Arial,sans-serif;color:${changed ? '#92400e' : '#334155'};background:${changed ? '#fef3c7' : '#e2e8f0'};padding:2px 6px;border-radius:10px;">v${escapeHtml(c.version)}${changed ? '*' : ''}</span>`;
}

/** Yellow note when tests changed but their versions were not raised (registry out of date). */
function versionNoteHtml(summary) {
  const v = summary && summary.versions;
  if (!v) return '';
  if (v.upToDate) {
    return `<p style="margin:12px 0 0;font:12px Arial,sans-serif;color:#166534;">&#10004; All ${v.registered} test cases are versioned and up to date.</p>`;
  }
  return (
    `<div style="margin:12px 0 0;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font:13px Arial,sans-serif;color:#92400e;">` +
    `<strong>Test case versions need updating:</strong> ${v.new} new, ${v.modified} changed (marked *) and ${v.retired} removed test case(s) are not versioned yet. ` +
    `Run <code>npm run testcases:update</code> and commit <code>test-case-registry.json</code>.</div>`
  );
}

/** Table of test cases for the email body: failed first, then skipped, then passed (max `limit` rows). */
function testCasesHtml(summary, limit = 60) {
  const cases = (summary && summary.cases) || [];
  if (!cases.length) return '';
  const rank = { failed: 0, skipped: 1, passed: 2 };
  const sorted = cases
    .map((c, i) => ({ ...c, i }))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.i - b.i);
  const shown = sorted.slice(0, limit);
  const badge = (s) => {
    const m = { passed: ['#dcfce7', '#166534', 'PASSED'], failed: ['#fee2e2', '#991b1b', 'FAILED'], skipped: ['#fef3c7', '#92400e', 'SKIPPED'] }[s] || ['#e2e8f0', '#334155', s];
    return `<span style="display:inline-block;min-width:58px;text-align:center;padding:2px 6px;border-radius:10px;background:${m[0]};color:${m[1]};font:700 10px Arial,sans-serif;">${m[2]}</span>`;
  };
  const td = 'padding:6px 8px;border-top:1px solid #e2e8f0;vertical-align:top;';
  const rows = shown
    .map(
      (c) =>
        `<tr><td style="${td}font-family:Consolas,Menlo,monospace;color:#64748b;white-space:nowrap;">${escapeHtml(c.id)}</td>` +
        `<td style="${td}white-space:nowrap;" align="center">${versionBadge(c)}</td>` +
        `<td style="${td}"><strong>${escapeHtml(c.fn)}</strong><div style="font:10px Arial,sans-serif;color:#64748b;">${escapeHtml(c.source)}</div></td>` +
        `<td style="${td}">${escapeHtml(c.name)}</td>` +
        `<td style="${td}" align="center">${badge(c.status)}</td>` +
        `<td style="${td}" align="right">${Number(c.time).toFixed(2)}s</td></tr>`
    )
    .join('');
  const more =
    cases.length > shown.length
      ? `<p style="margin:8px 0 0;font:12px Arial,sans-serif;color:#64748b;">Showing ${shown.length} of ${cases.length} test cases (failed first). The attached Excel file lists all of them.</p>`
      : '';
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font:12px Arial,sans-serif;border:1px solid #e2e8f0;">` +
    `<tr style="background:#f1f5f9;color:#475569;font-size:11px;text-transform:uppercase;"><th align="left" style="padding:6px 8px;">TC ID</th><th style="padding:6px 8px;">Ver.</th><th align="left" style="padding:6px 8px;">Function (source file)</th>` +
    `<th align="left" style="padding:6px 8px;">Test case</th><th style="padding:6px 8px;">Status</th><th align="right" style="padding:6px 8px;">Time</th></tr>` +
    rows +
    `</table>` +
    more
  );
}

/** "Which function passed or failed": one row per function (source file + function), failed functions first. */
function functionsHtml(summary) {
  const fns = (summary && summary.functions) || [];
  if (!fns.length) return '';
  const order = { FAILED: 0, SKIPPED: 1, PASSED: 2 };
  const sorted = fns.map((f, i) => ({ ...f, i })).sort((a, b) => order[a.result] - order[b.result] || a.i - b.i);
  const m = { PASSED: ['#dcfce7', '#166534'], FAILED: ['#fee2e2', '#991b1b'], SKIPPED: ['#fef3c7', '#92400e'] };
  const td = 'padding:6px 8px;border-top:1px solid #e2e8f0;vertical-align:top;';
  const rows = sorted
    .slice(0, 80)
    .map(
      (f) =>
        `<tr><td style="${td}"><strong>${escapeHtml(f.fn)}</strong><div style="font:10px Arial,sans-serif;color:#64748b;">${escapeHtml(f.source)}</div></td>` +
        `<td style="${td}" align="center">${f.passed}/${f.total}</td>` +
        `<td style="${td}" align="center"><span style="display:inline-block;min-width:58px;text-align:center;padding:2px 6px;border-radius:10px;background:${m[f.result][0]};color:${m[f.result][1]};font:700 10px Arial,sans-serif;">${f.result}</span></td></tr>`
    )
    .join('');
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font:12px Arial,sans-serif;border:1px solid #e2e8f0;">` +
    `<tr style="background:#f1f5f9;color:#475569;font-size:11px;text-transform:uppercase;"><th align="left" style="padding:6px 8px;">Function (source file)</th>` +
    `<th style="padding:6px 8px;">Passed</th><th style="padding:6px 8px;">Result</th></tr>` +
    rows +
    `</table>`
  );
}

/** Failed test details (max 15 shown, messages truncated and masked). */
function failedTestsHtml(summary, mask) {
  const failures = (summary && summary.failures) || [];
  if (!failures.length) return '';
  const items = failures
    .slice(0, 15)
    .map(
      (f) =>
        `<div style="margin:0 0 10px;padding:10px 12px;background:#fef2f2;border-left:4px solid #b42318;border-radius:4px;">` +
        `<div style="font:700 13px Arial,sans-serif;color:#7f1d1d;">${escapeHtml(f.name)}</div>` +
        `<div style="font:11px Arial,sans-serif;color:#991b1b;margin:2px 0 6px;">${escapeHtml(f.suite)}</div>` +
        `<pre style="margin:0;font:12px/1.4 Consolas,Menlo,monospace;color:#450a0a;white-space:pre-wrap;word-break:break-word;">${escapeHtml(
          mask(String(f.message || '').slice(0, 600))
        )}</pre></div>`
    )
    .join('');
  const more = failures.length > 15 ? `<p style="font:12px Arial;color:#64748b;">...and ${failures.length - 15} more (see the attached report).</p>` : '';
  return items + more;
}

module.exports = { buildMasker, stripAnsi, humanDuration, logTailHtml, testSummaryHtml, testCasesHtml, functionsHtml, versionNoteHtml, failedTestsHtml };
