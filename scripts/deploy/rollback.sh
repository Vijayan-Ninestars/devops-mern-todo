#!/usr/bin/env bash
# Runs ON THE SERVER. Puts the previous version (saved by deploy.sh in .previous_tag) back.
# Exit codes: 0 = rolled back and healthy, 2 = nothing to roll back to, 1 = rollback failed.
set -euo pipefail

: "${DEPLOY_DIR:?}"
PORT="${PORT:-5000}"
cd "$DEPLOY_DIR"

PREV="$(cat .previous_tag 2>/dev/null || true)"
if [ -z "$PREV" ]; then
  echo "No previous version recorded (this was the first deploy). Nothing to roll back to." >&2
  exit 2
fi

echo "Rolling back to version: $PREV"
umask 077
# Only the IMAGE_TAG line changes; every other setting stays as it was.
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$PREV/" .env

if [ -n "${REGISTRY_TOKEN:-}" ]; then
  echo "$REGISTRY_TOKEN" | docker login "${REGISTRY:-ghcr.io}" -u "${REGISTRY_USER:-token}" --password-stdin
fi
docker compose up -d --remove-orphans < /dev/null
docker logout "${REGISTRY:-ghcr.io}" >/dev/null 2>&1 || true

for i in $(seq 1 12); do
  if curl -fsS "http://localhost:${PORT}/health" > /dev/null; then
    echo "Rollback complete. Version $PREV is healthy."
    exit 0
  fi
  echo "Waiting for rolled-back app ($i/12)..."
  sleep 5
done
echo "ERROR: rolled-back version $PREV did not become healthy." >&2
docker compose logs --tail 40 app < /dev/null || true
exit 1
