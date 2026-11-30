'use strict';
/**
 * Builds the variables used by the templates. It auto-detects GitHub Actions or GitLab CI
 * from their built-in variables, and every value can be overridden with a NOTIFY_* variable.
 */
const fs = require('fs');
const { humanDuration } = require('./format');

// first non-empty value; `false` is skipped too, so `isGithub && env.X` falls through to the next candidate
const first = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== false && String(v).trim() !== '') ?? '';

function detectPlatform(env) {
  if (env.GITHUB_ACTIONS === 'true') return 'github';
  if (env.GITLAB_CI === 'true') return 'gitlab';
  return 'local';
}

function buildContext(env = process.env) {
  const platform = detectPlatform(env);
  const gh = platform === 'github';
  const gl = platform === 'gitlab';

  const commitFull = first(env.NOTIFY_COMMIT_FULL, gh && env.GITHUB_SHA, gl && env.CI_COMMIT_SHA, 'unknown');
  const runId = first(env.NOTIFY_RUN_ID, gh && env.GITHUB_RUN_ID, gl && env.CI_PIPELINE_ID, 'local');
  const attempt = first(gh && env.GITHUB_RUN_ATTEMPT, '1');
  const pipelineUrl = first(
    env.NOTIFY_PIPELINE_URL,
    gh && `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
    gl && env.CI_PIPELINE_URL
  );

  // How long the current stage ran (the workflow stores STAGE_START=<epoch seconds> at job start).
  let duration = first(env.NOTIFY_DURATION);
  if (!duration && env.STAGE_START && /^\d+$/.test(env.STAGE_START)) {
    duration = humanDuration(Math.floor(Date.now() / 1000) - Number(env.STAGE_START));
  }

  if (!duration && env.CI_JOB_STARTED_AT) {
    const started = Date.parse(env.CI_JOB_STARTED_AT);
    if (!Number.isNaN(started)) duration = humanDuration(Math.floor((Date.now() - started) / 1000));
  }

  return {
    platform,
    PROJECT_NAME: first(env.NOTIFY_PROJECT, gh && env.GITHUB_REPOSITORY, gl && env.CI_PROJECT_PATH, 'project'),
    DEVELOPER: first(env.NOTIFY_DEVELOPER, gh && env.GITHUB_ACTOR, gl && env.GITLAB_USER_NAME, 'unknown'),
    BRANCH: first(env.NOTIFY_BRANCH, gh && env.GITHUB_REF_NAME, gl && env.CI_COMMIT_REF_NAME, 'unknown'),
    COMMIT: String(commitFull).slice(0, 7),
    COMMIT_FULL: commitFull,
    COMMIT_MESSAGE: String(first(env.NOTIFY_COMMIT_MESSAGE, gl && env.CI_COMMIT_TITLE)).split('\n')[0].slice(0, 200),
    RUN_ID: runId,
    RUN_ATTEMPT: attempt,
    PIPELINE_URL: pipelineUrl,
    ENVIRONMENT: first(env.NOTIFY_ENVIRONMENT, gl && env.CI_ENVIRONMENT_NAME, 'ci'),
    BUILD_VERSION: first(env.NOTIFY_BUILD_VERSION, env.BUILD_VERSION, 'n/a'),
    STAGE: first(env.NOTIFY_STAGE, 'Pipeline'),
    DURATION: duration,
    TIMESTAMP: new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'),
    TEST_REPORT_URL: first(env.NOTIFY_TEST_REPORT_URL),
    APP_URL: first(env.NOTIFY_APP_URL),
    IMAGE: first(env.NOTIFY_IMAGE),
    PREVIOUS_VERSION: first(env.NOTIFY_PREVIOUS_VERSION),
    ROLLBACK_RESULT: first(env.NOTIFY_ROLLBACK_RESULT),
    APPROVAL_NOTE: first(env.NOTIFY_APPROVAL_NOTE),
    MESSAGE: first(env.NOTIFY_MESSAGE),
  };
}

function readJson(file) {
  try {
    return file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

module.exports = { buildContext, readJson, detectPlatform };
