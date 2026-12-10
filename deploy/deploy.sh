#!/usr/bin/env bash
# Ships the committed code (HEAD) to the server and rebuilds there. Run from the repo:
#   deploy/deploy.sh ubuntu@SERVER
# Uncommitted changes are not deployed. The server's .env is never touched.
set -euo pipefail
host="${1:?usage: deploy.sh user@server}"
cd "$(git rev-parse --show-toplevel)"
git diff --quiet HEAD || echo "Note: uncommitted changes are not deployed."

git archive --format=tar HEAD | ssh "$host" 'mkdir -p ~/what-i-know && tar -x -C ~/what-i-know'
ssh "$host" 'cd ~/what-i-know && grep -q "^ANTHROPIC_API_KEY=." .env && grep -q "^VOYAGE_API_KEY=." .env ||
  { echo "Add ANTHROPIC_API_KEY and VOYAGE_API_KEY to ~/what-i-know/.env first."; exit 1; }
  docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d --remove-orphans &&
  docker image prune -f >/dev/null'
echo "Deployed $(git rev-parse --short HEAD)."
