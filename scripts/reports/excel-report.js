'use strict';
/**
 * Writes the Excel test report (test-report.xlsx):
 *   Sheet 1  "Summary"      overall result, build information, totals, results per test type
 *   Sheet 2  "By Function"  one row per function (source file + function) with passed / failed counts and a result
 *   Sheet 3  "Test Cases"   ONE ROW PER TEST CASE: id, type, module, test case, status, time, failure details
 *                           (filter buttons on every column, header row frozen, status colour-coded)
 *   Sheet 4  "Failed Tests" only the failed test cases with their error text (or "No failed tests")
 */
const ExcelJS = require('exceljs');

const C = {
  navy: 'FF0B1F33', teal: 'FF0F766E', white: 'FFFFFFFF', ink: 'FF1E293B', line: 'FFE2E8F0', head: 'FFF1F5F9',
  passBg: 'FFDCFCE7', passFg: 'FF166534', failBg: 'FFFEE2E2', failFg: 'FF991B1B', skipBg: 'FFFEF3C7', skipFg: 'FF92400E',
};
const STATUS = {
  passed: { text: 'PASSED', bg: C.passBg, fg: C.passFg },
  failed: { text: 'FAILED', bg: C.failBg, fg: C.failFg },
  skipped: { text: 'SKIPPED', bg: C.skipBg, fg: C.skipFg },
};

const border = { top: { style: 'thin', color: { argb: C.line } }, left: { style: 'thin', color: { argb: C.line } }, bottom: { style: 'thin', color: { argb: C.line } }, right: { style: 'thin', color: { argb: C.line } } };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** "api-unit.xml" style labels -> a clear test type for the reader. */
function testType(label) {
  const l = String(label).toLowerCase();
  const area = l.includes('web') ? 'Frontend (Web)' : l.includes('api') ? 'Backend (API)' : null;
  const kind = l.includes('integration') ? 'Integration' : l.includes('unit') ? 'Unit' : null;
  return area && kind ? `${area} - ${kind}` : label;
}

function styleHeader(row, color = C.navy) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: C.white }, name: 'Calibri', size: 11 };
    cell.fill = fill(color);
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = border;
  });
  row.height = 22;
}

function statusCell(cell, status) {
  const s = STATUS[status] || STATUS.skipped;
  cell.value = s.text;
  cell.fill = fill(s.bg);
  cell.font = { bold: true, color: { argb: s.fg }, name: 'Calibri' };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
}

async function writeExcel(file, summary, groups, meta, reportTitle = 'Test Execution Report') {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'CI/CD pipeline';
  wb.created = new Date();

  // -------------------------------------------------------------- Sheet 1: Summary
  const ws = wb.addWorksheet('Summary', { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 26 }, { width: 22 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 }];

  ws.mergeCells('A1:G1');
  const title = ws.getCell('A1');
  title.value = reportTitle;
  title.font = { bold: true, size: 20, color: { argb: C.white }, name: 'Cambria' };
  title.fill = fill(C.navy);
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 38;

  const ok = summary.total > 0 && summary.failed === 0;
  ws.mergeCells('A2:G2');
  const verdict = ws.getCell('A2');
  verdict.value = summary.total === 0 ? 'NO TEST RESULTS FOUND' : ok ? 'RESULT: ALL TEST CASES PASSED' : `RESULT: ${summary.failed} TEST CASE(S) FAILED`;
  verdict.font = { bold: true, size: 14, color: { argb: ok ? C.passFg : C.failFg } };
  verdict.fill = fill(ok ? C.passBg : C.failBg);
  verdict.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 28;

  let r = 4;
  ws.getCell(`A${r}`).value = 'Build information';
  ws.getCell(`A${r}`).font = { bold: true, size: 12, color: { argb: C.teal } };
  r += 1;
  Object.entries(meta).forEach(([k, v]) => {
    ws.getCell(`A${r}`).value = k;
    ws.getCell(`A${r}`).font = { bold: true };
    ws.getCell(`A${r}`).fill = fill(C.head);
    ws.mergeCells(`B${r}:G${r}`);
    ws.getCell(`B${r}`).value = String(v);
    ['A', 'B'].forEach((c) => (ws.getCell(`${c}${r}`).border = border));
    r += 1;
  });

  r += 1;
  ws.getCell(`A${r}`).value = 'Totals';
  ws.getCell(`A${r}`).font = { bold: true, size: 12, color: { argb: C.teal } };
  r += 1;
  const totalsHeader = ws.getRow(r);
  ['Total', 'Passed', 'Failed', 'Skipped', 'Pass rate', 'Duration (s)'].forEach((h, i) => (totalsHeader.getCell(i + 1).value = h));
  styleHeader(totalsHeader);
  r += 1;
  const passRate = summary.total ? summary.passed / summary.total : 0;
  const totals = ws.getRow(r);
  [summary.total, summary.passed, summary.failed, summary.skipped, passRate, summary.durationSec].forEach((v, i) => {
    const c = totals.getCell(i + 1);
    c.value = v;
    c.border = border;
    c.alignment = { horizontal: 'center' };
    c.font = { bold: true, size: 13 };
  });
  totals.getCell(2).fill = fill(C.passBg);
  totals.getCell(3).fill = fill(summary.failed ? C.failBg : C.head);
  totals.getCell(4).fill = fill(C.skipBg);
  totals.getCell(5).numFmt = '0%';
  totals.height = 24;

  r += 2;
  ws.getCell(`A${r}`).value = 'Results by test type';
  ws.getCell(`A${r}`).font = { bold: true, size: 12, color: { argb: C.teal } };
  r += 1;
  const typeHeader = ws.getRow(r);
  ['Test type', 'Source file', 'Total', 'Passed', 'Failed', 'Skipped', 'Duration (s)'].forEach((h, i) => (typeHeader.getCell(i + 1).value = h));
  styleHeader(typeHeader);
  groups.forEach((g, i) => {
    r += 1;
    const s = summary.suites[i];
    const row = ws.getRow(r);
    [testType(g.label), `${g.label}.xml`.replace(/ /g, '-').toLowerCase(), s.total, s.passed, s.failed, s.skipped, s.durationSec].forEach((v, k) => {
      const c = row.getCell(k + 1);
      c.value = v;
      c.border = border;
      if (k >= 2) c.alignment = { horizontal: 'center' };
    });
    if (s.failed) row.getCell(5).fill = fill(C.failBg);
  });

  // -------------------------------------------------------------- Sheet 2: By Function
  const bf = wb.addWorksheet('By Function', { views: [{ state: 'frozen', ySplit: 1 }] });
  bf.columns = [
    { header: 'Test type', key: 'type', width: 26 },
    { header: 'Source file (code under test)', key: 'source', width: 52 },
    { header: 'Function / feature', key: 'fn', width: 36 },
    { header: 'Test cases', key: 'total', width: 12 },
    { header: 'Passed', key: 'passed', width: 10 },
    { header: 'Failed', key: 'failed', width: 10 },
    { header: 'Skipped', key: 'skipped', width: 10 },
    { header: 'Result', key: 'result', width: 12 },
  ];
  styleHeader(bf.getRow(1));
  (summary.functions || []).forEach((f) => {
    const row = bf.addRow(f);
    row.eachCell((c) => {
      c.border = border;
      c.alignment = { vertical: 'top', wrapText: true };
    });
    ['total', 'passed', 'failed', 'skipped'].forEach((k) => (row.getCell(k).alignment = { horizontal: 'center', vertical: 'top' }));
    statusCell(row.getCell('result'), f.result.toLowerCase());
  });
  bf.autoFilter = { from: 'A1', to: `H${Math.max(1, (summary.functions || []).length + 1)}` };

  // -------------------------------------------------------------- Sheet 3: Test Cases (one row per test)
  const tc = wb.addWorksheet('Test Cases', { views: [{ state: 'frozen', ySplit: 1 }] });
  tc.columns = [
    { header: 'TC ID', key: 'id', width: 10 },
    { header: 'Test type', key: 'type', width: 26 },
    { header: 'Source file (code under test)', key: 'source', width: 46 },
    { header: 'Function / feature', key: 'fn', width: 30 },
    { header: 'Test case (what is checked)', key: 'name', width: 58 },
    { header: 'Test file', key: 'testFile', width: 40 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Duration (s)', key: 'time', width: 13 },
    { header: 'Failure details', key: 'message', width: 70 },
  ];
  styleHeader(tc.getRow(1));

  let n = 0;
  groups.forEach((g) => {
    g.results.forEach((t) => {
      n += 1;
      const row = tc.addRow({
        id: `TC-${String(n).padStart(3, '0')}`,
        type: testType(g.label),
        source: t.source,
        fn: t.fn,
        name: t.name,
        testFile: t.testFile,
        status: '',
        time: t.time,
        message: t.status === 'failed' ? String(t.message).slice(0, 2000) : '',
      });
      statusCell(row.getCell('status'), t.status);
      row.getCell('time').numFmt = '0.000';
      row.eachCell((c) => {
        c.border = border;
        if (!c.alignment) c.alignment = { vertical: 'top', wrapText: true };
      });
      ['id', 'time'].forEach((k) => (row.getCell(k).alignment = { horizontal: 'center', vertical: 'top' }));
      row.getCell('status').alignment = { horizontal: 'center', vertical: 'top' };
      if (t.status === 'failed') row.getCell('message').font = { color: { argb: C.failFg } };
    });
  });
  tc.autoFilter = { from: 'A1', to: `I${Math.max(1, n + 1)}` };

  // -------------------------------------------------------------- Sheet 4: Failed Tests
  const fl = wb.addWorksheet('Failed Tests', { views: [{ state: 'frozen', ySplit: 1 }] });
  fl.columns = [
    { header: 'TC ID', key: 'id', width: 10 },
    { header: 'Test type', key: 'type', width: 26 },
    { header: 'Source file', key: 'source', width: 46 },
    { header: 'Function / feature', key: 'fn', width: 30 },
    { header: 'Test case', key: 'name', width: 56 },
    { header: 'Error message and stack', key: 'message', width: 100 },
  ];
  styleHeader(fl.getRow(1), 'FF991B1B');
  let k = 0;
  let failedRows = 0;
  groups.forEach((g) =>
    g.results.forEach((t) => {
      k += 1;
      if (t.status !== 'failed') return;
      failedRows += 1;
      const row = fl.addRow({ id: `TC-${String(k).padStart(3, '0')}`, type: testType(g.label), source: t.source, fn: t.fn, name: t.name, message: String(t.message).slice(0, 4000) });
      row.eachCell((c) => {
        c.border = border;
        c.alignment = { vertical: 'top', wrapText: true };
      });
      row.getCell('message').font = { name: 'Consolas', size: 10, color: { argb: C.failFg } };
    })
  );
  if (!failedRows) {
    const row = fl.addRow({ id: '', type: '', source: '', fn: '', name: 'No failed tests', message: 'All executed test cases passed.' });
    row.getCell('name').font = { bold: true, color: { argb: C.passFg } };
    row.getCell('name').fill = fill(C.passBg);
  }

  await wb.xlsx.writeFile(file);
}

module.exports = { writeExcel, testType };
