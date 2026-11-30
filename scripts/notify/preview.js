#!/usr/bin/env node
'use strict';
/**
 * Renders all 8 email templates with sample data so you can open them in a browser
 * (nothing is sent). Usage:  cd scripts/notify && npm run preview
 * Output: notify-out/<template>.html and .eml   (open the .html files)
 *
 * To include a real test summary: generate one first (see docs) and set NOTIFY_SUMMARY_FILE.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const out = path.resolve(process.env.NOTIFY_OUT_DIR || path.join(__dirname, '..', '..', 'notify-out'));
fs.mkdirSync(out, { recursive: true });

const sampleLog = path.join(out, 'sample.log');
fs.writeFileSync(
  sampleLog,
  [
    '> mern-todo-api@1.0.0 test',
    '> jest --runInBand',
    '',
    ' FAIL  tests/todos.api.test.js',
    '  /api/todos > POST creates a todo',
    '    expect(received).toBe(expected)  // Object.is equality',
    '    Expected: 201',
    '    Received: 500',
    '    DB_PASSWORD=hunter2hunter2 (this is masked in the email)',
    'Test Suites: 1 failed, 2 passed, 3 total',
  ].join('\n')
);

const base = {
  ...process.env,
  NOTIFY_DRY_RUN: 'true',
  NOTIFY_OUT_DIR: out,
  NOTIFY_PROJECT: 'acme/todo-app',
  NOTIFY_DEVELOPER: 'Jane Developer',
  NOTIFY_BRANCH: 'staging',
  NOTIFY_COMMIT_FULL: '3f9c2ab71d0e4c5f8a6b9d1e2f3a4b5c6d7e8f90',
  NOTIFY_COMMIT_MESSAGE: 'Add description validation',
  NOTIFY_RUN_ID: '1234567890',
  NOTIFY_PIPELINE_URL: 'https://github.com/acme/todo-app/actions/runs/1234567890',
  NOTIFY_ENVIRONMENT: 'staging',
  NOTIFY_BUILD_VERSION: 'b42-3f9c2ab',
  DB_PASSWORD: 'hunter2hunter2',
  MAIL_TO: 'team@example.com, lead@example.com',
  MAIL_CC: 'manager@example.com',
  MAIL_FROM: 'CI/CD <ci@example.com>',
  NOTIFY_LOG_FILE: sampleLog,
  NOTIFY_DURATION: '1m 12s',
};
// the preview must not think it is running inside a real pipeline
delete base.GITHUB_ACTIONS;
delete base.GITLAB_CI;

const summaryFile = process.env.NOTIFY_SUMMARY_FILE || path.join(__dirname, '..', '..', 'reports', 'test-report', 'summary.json');
const cases = [
  { NOTIFY_TEMPLATE: 'ci-started', NOTIFY_STAGE: 'CI pipeline' },
  { NOTIFY_TEMPLATE: 'build-success', NOTIFY_STAGE: 'Dependency installation', NOTIFY_MESSAGE: 'Installed API and web dependencies from the lock files.' },
  { NOTIFY_TEMPLATE: 'build-failure', NOTIFY_STAGE: 'Unit tests', NOTIFY_MESSAGE: 'Step "Run API unit tests" exited with code 1.' },
  { NOTIFY_TEMPLATE: 'test-report', NOTIFY_STAGE: 'Test report', NOTIFY_SUMMARY_FILE: summaryFile, NOTIFY_TEST_REPORT_URL: 'https://github.com/acme/todo-app/actions/runs/1234567890#artifacts', NOTIFY_ATTACHMENTS: [path.join(path.dirname(summaryFile), 'test-report.xlsx'), path.join(path.dirname(summaryFile), 'test-report.html')].join(',') },
  { NOTIFY_TEMPLATE: 'cd-started', NOTIFY_STAGE: 'Deployment pipeline', NOTIFY_IMAGE: 'ghcr.io/acme/todo-app:3f9c2ab71d0e', NOTIFY_APPROVAL_NOTE: 'Production deploys wait for a reviewer to approve in GitHub (Environments).' },
  { NOTIFY_TEMPLATE: 'deploy-success', NOTIFY_STAGE: 'AWS EC2 deployment', NOTIFY_IMAGE: 'ghcr.io/acme/todo-app:3f9c2ab71d0e', NOTIFY_PREVIOUS_VERSION: '9a8b7c6d5e4f', NOTIFY_APP_URL: 'http://203.0.113.10:5001' },
  { NOTIFY_TEMPLATE: 'deploy-failure', NOTIFY_STAGE: 'AWS EC2 deployment', NOTIFY_ROLLBACK_RESULT: 'completed', NOTIFY_MESSAGE: 'Health check failed after 12 attempts.' },
  { NOTIFY_TEMPLATE: 'rollback', NOTIFY_STAGE: 'Rollback', NOTIFY_ROLLBACK_RESULT: 'completed', NOTIFY_PREVIOUS_VERSION: '9a8b7c6d5e4f', NOTIFY_MESSAGE: 'The previous image was started again and its health check passed.' },
];

let failed = 0;
for (const c of cases) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'send-email.js')], { env: { ...base, ...c }, encoding: 'utf8' });
  process.stdout.write(r.stdout);
  if (r.status !== 0 || /WARNING/.test(r.stderr)) {
    failed += 1;
    process.stderr.write(r.stderr);
  }
}
console.log(failed ? `\n${failed} template(s) had problems` : `\nAll ${cases.length} templates rendered into ${out}`);
process.exit(failed ? 1 : 0);
