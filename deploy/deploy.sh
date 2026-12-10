#!/usr/bin/env bash
# Runs an image CI already built on the server: deploy/deploy.sh user@server COMMIT_SHA
# GitHub Actions calls this on every push to main. To run it by hand (a rollback, say), set
# REGISTRY_USER and REGISTRY_TOKEN to a GitHub token with read:packages.
# Copies only the config the server needs; the code arrives in the image. The server's .env is
# never touched.
set -euo pipefail
host="${1:?usage: deploy.sh user@server COMMIT_SHA}"
tag="${2:?usage: deploy.sh user@server COMMIT_SHA}"
: "${REGISTRY_USER:?set REGISTRY_USER}" "${REGISTRY_TOKEN:?set REGISTRY_TOKEN}"
[[ "$tag" =~ ^[0-9a-f]{40}$ ]] || { echo "COMMIT_SHA must be a full 40-character commit SHA"; exit 1; }
[[ "$REGISTRY_USER" =~ ^[A-Za-z0-9-]+$ ]] || { echo "REGISTRY_USER is not a GitHub username"; exit 1; }
cd "$(git rev-parse --show-toplevel)"

tar -c docker-compose.yml docker-compose.prod.yml deploy/Caddyfile infra/db-init.sh |
  ssh "$host" 'mkdir -p ~/what-i-know && tar -x -C ~/what-i-know'

# The token goes over stdin straight into docker login, and is logged out again on exit.
printf '%s' "$REGISTRY_TOKEN" | ssh "$host" "set -euo pipefail; cd ~/what-i-know
  grep -q '^ANTHROPIC_API_KEY=.' .env && grep -q '^VOYAGE_API_KEY=.' .env ||
    { echo 'Add ANTHROPIC_API_KEY and VOYAGE_API_KEY to ~/what-i-know/.env first.'; exit 1; }
  echo 'APP_TAG=$tag' > tag.env
  docker login ghcr.io -u '$REGISTRY_USER' --password-stdin >/dev/null
  trap 'docker logout ghcr.io >/dev/null' EXIT
  compose() { docker compose --env-file .env --env-file tag.env -f docker-compose.yml -f docker-compose.prod.yml \"\$@\"; }
  compose pull --quiet api worker web
  compose up -d --no-build --remove-orphans
  # Images unused for 3 days go; recent ones stay for a quick rollback.
  docker image prune -af --filter until=72h >/dev/null"
echo "Deployed ${tag:0:7} to $host."
