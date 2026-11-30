'use strict';
/**
 * Tiny template engine (no dependencies), enough for email templates.
 *
 *   {{NAME}}              value, HTML-escaped
 *   {{{NAME}}}            value, inserted as-is (use only for HTML we built ourselves)
 *   {{#NAME}}...{{/NAME}} section shown only when NAME is non-empty
 *   {{^NAME}}...{{/NAME}} section shown only when NAME is empty
 *
 * Sections cannot be nested inside a section of the same name.
 */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function render(template, ctx) {
  const has = (k) => ctx[k] !== undefined && ctx[k] !== null && String(ctx[k]).trim() !== '';

  let out = template;
  // sections (repeat so a section can contain other sections)
  for (let i = 0; i < 5; i += 1) {
    out = out
      .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, k, body) => (has(k) ? body : ''))
      .replace(/\{\{\^(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, k, body) => (has(k) ? '' : body));
  }
  // One single pass for both kinds of value, so text inserted here is never scanned again
  // (a commit message containing "{{X}}" can not inject anything).
  return out.replace(/\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/g, (_, raw, esc) =>
    raw ? String(ctx[raw] ?? '') : escapeHtml(ctx[esc])
  );
}

/** Plain-text fallback: strip tags, keep links readable. */
function htmlToText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

module.exports = { render, escapeHtml, htmlToText };
