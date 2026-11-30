#!/bin/sh
# GitLab CI wrapper around send-email.js (POSIX sh: works in alpine and debian images).
#
#   sh scripts/notify/gitlab-notify.sh              -> use in `after_script`: picks the template from CI_JOB_STATUS
#   sh scripts/notify/gitlab-notify.sh ci-started   -> send exactly this template
#
# Job variables that steer it (all optional):
#   NOTIFY_ENABLED=false         turn emails off (used for merge-request pipelines)
#   NOTIFY_STAGE                 stage name shown in the email
#   NOTIFY_TEMPLATE_OK/_FAIL     templates for success / failure (default build-success / build-failure)
#   NOTIFY_STAGE_EMAILS=false    skip the e-mail when the job succeeded (failures are always sent)
#   NOTIFY_LOG_FILE, NOTIFY_ATTACHMENTS, NOTIFY_SUMMARY_FILE, NOTIFY_MESSAGE ... see lib/context.js
# A problem in here never fails the job.
set -u

[ "${NOTIFY_ENABLED:-true}" = "false" ] && exit 0

explicit="${1:-}"
if [ -n "$explicit" ]; then
  template="$explicit"
else
  case "${CI_JOB_STATUS:-}" in
    success)
      [ "${NOTIFY_STAGE_EMAILS:-true}" = "false" ] && exit 0
      template="${NOTIFY_TEMPLATE_OK:-build-success}" ;;
    failed)
      template="${NOTIFY_TEMPLATE_FAIL:-build-failure}" ;;
    *) exit 0 ;;   # canceled / skipped: stay quiet
  esac
fi

# Values written by the deploy job (see .gitlab-ci.yml), if present.
[ -f logs/rollback.result ] && NOTIFY_ROLLBACK_RESULT="$(cat logs/rollback.result)" && export NOTIFY_ROLLBACK_RESULT
[ -f logs/previous_version ] && NOTIFY_PREVIOUS_VERSION="$(cat logs/previous_version)" && export NOTIFY_PREVIOUS_VERSION
[ -n "${NOTIFY_LOG_FILE:-}" ] || { [ -f "logs/${CI_JOB_NAME:-job}.log" ] && NOTIFY_LOG_FILE="logs/${CI_JOB_NAME}.log" && export NOTIFY_LOG_FILE; }

if ! command -v node >/dev/null 2>&1; then
  echo "WARNING: node is not available in this image; email skipped." >&2
  exit 0
fi

npm ci --prefix scripts/notify --no-audit --no-fund --loglevel=error || { echo "WARNING: could not install notifier dependencies" >&2; exit 0; }
NOTIFY_TEMPLATE="$template" node scripts/notify/send-email.js || true
exit 0
