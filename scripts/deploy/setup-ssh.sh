#!/usr/bin/env bash
# Prepares SSH on the CI runner (GitHub Actions or GitLab CI).
# Needs env: SSH_PRIVATE_KEY (key text), SSH_HOST. Optional: SSH_KNOWN_HOSTS (output of `ssh-keyscan -H host`).
# Result: ~/.ssh/deploy_key and ~/.ssh/known_hosts.
set -euo pipefail

: "${SSH_PRIVATE_KEY:?SSH_PRIVATE_KEY is empty or missing}"
: "${SSH_HOST:?SSH_HOST is empty or missing}"

install -m 700 -d "$HOME/.ssh"
# printf keeps the key's newlines exactly; the key never appears in the log.
printf '%s\n' "$SSH_PRIVATE_KEY" > "$HOME/.ssh/deploy_key"
chmod 600 "$HOME/.ssh/deploy_key"

if [ -n "${SSH_KNOWN_HOSTS:-}" ]; then
  # Safest: trust only the host key you pinned in the secret (protects against man-in-the-middle).
  printf '%s\n' "$SSH_KNOWN_HOSTS" > "$HOME/.ssh/known_hosts"
else
  # Convenient: trust whatever the server presents on first contact.
  ssh-keyscan -H "$SSH_HOST" >> "$HOME/.ssh/known_hosts" 2>/dev/null
fi
chmod 644 "$HOME/.ssh/known_hosts"
echo "SSH ready for ${SSH_USER:-?}@${SSH_HOST}"
