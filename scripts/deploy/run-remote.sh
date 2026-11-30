#!/usr/bin/env bash
# Runs one of the scripts in this folder ON THE SERVER over SSH.
#   usage: run-remote.sh deploy.sh | rollback.sh
# Needs env: SSH_USER SSH_HOST (and ~/.ssh/deploy_key from setup-ssh.sh).
# The values the remote script needs are sent through STDIN, not on the command line,
# so passwords never show up in `ps` on the server or in the runner log.
set -euo pipefail

script="${1:?usage: run-remote.sh <script-name>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Variables forwarded to the server (add a name here if a script needs a new one).
VARS=(DEPLOY_DIR PORT DB_USER DB_PASSWORD DB_NAME IMAGE_REPO IMAGE_TAG REGISTRY REGISTRY_USER REGISTRY_TOKEN NODE_ENV)

{
  for v in "${VARS[@]}"; do
    printf 'export %s=%q\n' "$v" "${!v-}"   # %q = shell-safe quoting (handles spaces, $, quotes)
  done
  cat "$here/$script"
} | ssh -i "$HOME/.ssh/deploy_key" -o BatchMode=yes -o StrictHostKeyChecking=yes \
        -o ServerAliveInterval=15 "${SSH_USER:?}@${SSH_HOST:?}" 'bash -s'
