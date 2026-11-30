#!/usr/bin/env node
'use strict';
/**
 * Pipeline email notifier (GitHub Actions + GitLab CI + local preview).
 *
 * Usage:
 *   node send-email.js --template <name> [--dry-run] [--out <dir>]
 *   (or set NOTIFY_TEMPLATE / NOTIFY_DRY_RUN)
 *
 * SMTP settings come ONLY from environment variables (CI secrets/variables):
 *   MAIL_HOST MAIL_PORT MAIL_USERNAME MAIL_PASSWORD MAIL_FROM MAIL_TO MAIL_CC
 *   optional: MAIL_SECURE (true|false, default: true only for port 465)
 *             MAIL_REQUIRE_TLS (default true for non-465 ports)
 *
 * Content comes from NOTIFY_* variables and the CI platform's built-in variables, see lib/context.js.
 * A failed email never fails the pipeline unless NOTIFY_STRICT=true.
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const { render, htmlToText } = require('./lib/render');
const { buildContext, readJson } = require('./lib/context');
const { buildMasker, logTailHtml, testSummaryHtml, testCasesHtml, functionsHtml, versionNoteHtml, failedTestsHtml } = require('./lib/format');
const registry = require('./lib/templates');

const STATUS_STYLE = registry.STATUS_STYLE;
const TEMPLATE_DIR = path.join(__dirname, 'templates');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--template') args.template = argv[(i += 1)];
    else if (a === '--out') args.out = argv[(i += 1)];
  }
  return args;
}

function parseList(value) {
  const seen = new Set();
  return String(value || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s))
    .filter((s) => {
      const k = s.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

function warn(msg) {
  // ::warning:: renders as an annotation in GitHub; harmless text elsewhere.
  console.warn(process.env.GITHUB_ACTIONS === 'true' ? `::warning::${msg}` : `WARNING: ${msg}`);
}

function resolveStatus(name, ctx, summary, env) {
  const forced = (env.NOTIFY_STATUS || '').toLowerCase();
  if (STATUS_STYLE[forced]) return forced;
  // No results at all means a stage broke before the tests could run, so that is red too.
  if (name === 'test-report') return !summary || summary.total === 0 || summary.failed > 0 ? 'failure' : 'success';
  if (name === 'rollback') return ctx.ROLLBACK_RESULT === 'failed' ? 'failure' : 'warning';
  return registry[name].status;
}

function buildEmail(name, env = process.env) {
  if (!registry[name]) throw new Error(`Unknown template "${name}". Available: ${Object.keys(registry).filter((k) => k !== 'STATUS_STYLE').join(', ')}`);
  const mask = buildMasker(env);

  const attachInfo = collectAttachments(env);
  const ctx = buildContext(env);
  const summary = readJson(env.NOTIFY_SUMMARY_FILE);
  const status = resolveStatus(name, ctx, summary, env);
  const style = STATUS_STYLE[status];

  // Mask every plain value (secrets must never reach an inbox), then add the pre-built HTML blocks.
  for (const k of Object.keys(ctx)) if (typeof ctx[k] === 'string') ctx[k] = mask(ctx[k]);

  Object.assign(ctx, {
    STATUS: status,
    STATUS_COLOR: style.color,
    STATUS_SOFT: style.soft,
    STATUS_ICON: style.icon,
    STATUS_LABEL: style.label,
    ATTEMPT_NOTE: Number(ctx.RUN_ATTEMPT) > 1 ? `Re-run, attempt ${ctx.RUN_ATTEMPT}` : '',
    TEST_SUMMARY_HTML: testSummaryHtml(summary),
    TEST_CASES_HTML: testCasesHtml(summary),
    FUNCTIONS_HTML: functionsHtml(summary),
    VERSION_NOTE_HTML: versionNoteHtml(summary),
    ATTACHMENTS_HTML: attachmentsHtml(attachInfo),
    FAILED_TESTS_HTML: failedTestsHtml(summary, mask),
    LOG_TAIL_HTML: logTailHtml(env.NOTIFY_LOG_FILE, Number(env.NOTIFY_LOG_LINES) || 60, mask),
  });
  ctx.HEADLINE = render(registry[name].headline, ctx);
  ctx.BODY_HTML = render(fs.readFileSync(path.join(TEMPLATE_DIR, `${name}.html`), 'utf8'), ctx);

  const html = render(fs.readFileSync(path.join(TEMPLATE_DIR, 'layout.html'), 'utf8'), ctx);
  const subject =
    `${style.emoji} [${ctx.ENVIRONMENT}] ${ctx.PROJECT_NAME} - ${ctx.HEADLINE} - ${ctx.BRANCH}@${ctx.COMMIT}` +
    (ctx.ATTEMPT_NOTE ? ` (attempt ${ctx.RUN_ATTEMPT})` : '');

  return { ctx, status, subject, html, text: htmlToText(html), attachments: attachInfo.files.map(({ filename, path: p }) => ({ filename, path: p })) };
}

/** Files to attach, plus a list of problems (missing / too big) so the email itself can say what happened. */
function collectAttachments(env) {
  const wanted = String(env.NOTIFY_ATTACHMENTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const files = [];
  const problems = [];
  for (const f of wanted) {
    const name = path.basename(f);
    if (!fs.existsSync(f)) {
      warn(`attachment not found, skipped: ${f}`);
      problems.push(`${name} (the file was not created by the pipeline)`);
      continue;
    }
    const size = fs.statSync(f).size;
    if (size > 5 * 1024 * 1024) {
      warn(`attachment larger than 5 MB, skipped: ${f}`);
      problems.push(`${name} (larger than 5 MB)`);
      continue;
    }
    files.push({ filename: name, path: f, size });
  }
  return { files, problems };
}

function attachmentsHtml({ files, problems }) {
  if (!files.length && !problems.length) return '';
  const kb = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const ok = files.length
    ? `<div style="margin:12px 0 0;padding:10px 12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;font:13px Arial,sans-serif;color:#166534;">` +
      `<strong>Attached files:</strong> ` +
      files.map((f) => `${render('{{N}}', { N: f.filename })} (${kb(f.size)})`).join(' &nbsp;|&nbsp; ') +
      `</div>`
    : '';
  const bad = problems.length
    ? `<div style="margin:8px 0 0;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font:13px Arial,sans-serif;color:#92400e;">` +
      `<strong>Not attached:</strong> ${problems.map((p) => render('{{P}}', { P: p })).join('; ')}. ` +
      `Open the pipeline run and download the <em>test-report</em> artifact instead.</div>`
    : '';
  return ok + bad;
}

function createTransport(env, dryRun) {
  if (dryRun) return nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  const port = Number(env.MAIL_PORT || 587);
  const secure = env.MAIL_SECURE ? env.MAIL_SECURE === 'true' : port === 465;
  return nodemailer.createTransport({
    host: env.MAIL_HOST,
    port,
    secure,
    requireTLS: !secure && env.MAIL_REQUIRE_TLS !== 'false',
    auth: env.MAIL_USERNAME ? { user: env.MAIL_USERNAME, pass: env.MAIL_PASSWORD } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
}

async function sendWithRetry(transport, message, tries = 3) {
  let lastErr;
  for (let i = 1; i <= tries; i += 1) {
    try {
      return await transport.sendMail(message);
    } catch (err) {
      lastErr = err;
      if (i < tries) await new Promise((r) => setTimeout(r, i * 2000));
    }
  }
  throw lastErr;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const env = process.env;
  const name = args.template || env.NOTIFY_TEMPLATE;
  const dryRun = args.dryRun || env.NOTIFY_DRY_RUN === 'true';
  if (!name) throw new Error('No template given. Use --template <name> or NOTIFY_TEMPLATE.');

  const to = parseList(env.MAIL_TO);
  const cc = parseList(env.MAIL_CC).filter((a) => !to.map((t) => t.toLowerCase()).includes(a.toLowerCase()));
  if (!to.length) {
    warn('MAIL_TO is empty or invalid; email not sent.');
    return;
  }
  if (!dryRun && (!env.MAIL_HOST || !env.MAIL_USERNAME || !env.MAIL_PASSWORD)) {
    warn('SMTP is not configured (MAIL_HOST / MAIL_USERNAME / MAIL_PASSWORD); email not sent.');
    return;
  }

  const { ctx, status, subject, html, text, attachments } = buildEmail(name, env);
  const from = env.MAIL_FROM || env.MAIL_USERNAME || 'ci@localhost';
  const domain = (from.match(/@([^>\s]+)/) || [])[1] || 'localhost';
  const threadId = `<pipeline-${ctx.RUN_ID}@${domain}>`;

  const message = {
    from,
    to,
    cc: cc.length ? cc : undefined,
    subject,
    html,
    text,
    attachments,
    // Same References header -> mail clients group every email of one pipeline run in one thread.
    inReplyTo: threadId,
    references: [threadId],
    headers: {
      'X-Pipeline-Id': String(ctx.RUN_ID),
      'X-Pipeline-Stage': ctx.STAGE,
      'X-Pipeline-Status': status,
      'X-Pipeline-Environment': ctx.ENVIRONMENT,
      'X-Auto-Response-Suppress': 'All',
    },
  };

  const info = await sendWithRetry(createTransport(env, dryRun), message);

  if (dryRun) {
    const out = path.resolve(args.out || env.NOTIFY_OUT_DIR || 'notify-out');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, `${name}.html`), html);
    fs.writeFileSync(path.join(out, `${name}.eml`), info.message);
    console.log(`[dry-run] ${name}: ${subject}\n          -> ${path.join(out, name + '.html')}`);
  } else {
    console.log(`Email sent: "${subject}" -> to ${to.join(', ')}${cc.length ? ` cc ${cc.join(', ')}` : ''}`);
    console.log(`Attachments sent: ${attachments.length ? attachments.map((a) => a.filename).join(', ') : 'none'}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    const msg = `Email notification failed: ${err.message}`;
    if (process.env.NOTIFY_STRICT === 'true') {
      console.error(msg);
      process.exit(1);
    }
    warn(msg);
    process.exit(0); // never break the pipeline because of an email problem
  });
}

module.exports = { buildEmail, parseList };
