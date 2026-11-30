#!/usr/bin/env bash
# Runs ON THE SERVER (sent by run-remote.sh). Deploys the image given by IMAGE_REPO:IMAGE_TAG.
# Steps: remember the current version -> write .env -> pull -> up -> health check.
set -euo pipefail

: "${DEPLOY_DIR:?}" "${IMAGE_REPO:?}" "${IMAGE_TAG:?}" "${DB_NAME:?}"
if [ -z "${DB_PASSWORD:-}" ]; then
  echo "ERROR: DB_PASSWORD secret is empty or missing. Add it to the CI secrets for this environment." >&2
  exit 1
fi
PORT="${PORT:-5000}"
DB_USER="${DB_USER:-postgres}"

cd "$DEPLOY_DIR"
umask 077

# 1) Remember which version is running now, so rollback.sh can go back to it.
PREV=""
if [ -f .env ]; then PREV="$(grep -E '^IMAGE_TAG=' .env | head -n1 | cut -d= -f2- || true)"; fi
printf '%s' "$PREV" > .previous_tag
echo "Previous version: ${PREV:-none (first deploy)}  ->  New version: $IMAGE_TAG"

# 2) The single backend env file, generated from CI secrets.
cat > .env <<ENVFILE
NODE_ENV=${NODE_ENV:-production}
PORT=$PORT
DB_HOST=db
DB_PORT=5432
DB_USER=$DB_USER
DB_PASSWORD=$DB_PASSWORD
DB_NAME=$DB_NAME
IMAGE_REPO=$IMAGE_REPO
IMAGE_TAG=$IMAGE_TAG
ENVFILE

# 3) Pull and start. < /dev/null stops docker from reading the script from stdin.
if [ -n "${REGISTRY_TOKEN:-}" ]; then
  echo "$REGISTRY_TOKEN" | docker login "${REGISTRY:-ghcr.io}" -u "${REGISTRY_USER:-token}" --password-stdin
fi
docker compose pull < /dev/null
docker compose up -d --remove-orphans < /dev/null
docker logout "${REGISTRY:-ghcr.io}" >/dev/null 2>&1 || true

# 4) Health check from the server itself (no firewall rule for the CI runner is needed).
for i in $(seq 1 12); do
  if curl -fsS "http://localhost:${PORT}/health" > /dev/null; then
    echo "Health check passed (attempt $i). Deployed $IMAGE_REPO:$IMAGE_TAG"
    docker image prune -f > /dev/null
    exit 0
  fi
  echo "Waiting for app ($i/12)..."
  sleep 5
done

echo "ERROR: health check failed after 12 attempts." >&2
docker compose ps < /dev/null || true
docker compose logs --tail 40 app < /dev/null || true
exit 1
