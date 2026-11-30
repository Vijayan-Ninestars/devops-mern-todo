'use strict';
/**
 * Registry of email templates.
 *   status    : success | failure | warning | info   -> colour and icon in layout.html
 *   headline  : big title in the email (may use {{VARS}})
 * The body of each email is templates/<name>.html, wrapped by templates/layout.html.
 */
module.exports = {
  'ci-started': { status: 'info', headline: 'CI pipeline started' },
  'build-success': { status: 'success', headline: '{{STAGE}} succeeded' },
  'build-failure': { status: 'failure', headline: '{{STAGE}} failed' },
  'test-report': { status: 'success', headline: 'Test execution report' },
  'cd-started': { status: 'info', headline: '{{STAGE}} started' },
  'deploy-success': { status: 'success', headline: 'Deployment successful' },
  'deploy-failure': { status: 'failure', headline: 'Deployment failed' },
  rollback: { status: 'warning', headline: 'Rollback {{ROLLBACK_RESULT}}' },
};

module.exports.STATUS_STYLE = {
  success: { color: '#15803d', soft: '#f0fdf4', icon: '&#10004;', label: 'SUCCESS', emoji: '✅' },
  failure: { color: '#b42318', soft: '#fef2f2', icon: '&#10006;', label: 'FAILED', emoji: '❌' },
  warning: { color: '#b45309', soft: '#fffbeb', icon: '&#9888;', label: 'WARNING', emoji: '⚠️' },
  info: { color: '#1d4ed8', soft: '#eff6ff', icon: '&#8505;', label: 'IN PROGRESS', emoji: 'ℹ️' },
};
