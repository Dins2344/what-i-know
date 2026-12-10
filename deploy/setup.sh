#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server (Oracle Cloud Arm or any other). Run from your
# machine:  ssh ubuntu@SERVER 'bash -s -- whatiknow.dctech.space' < deploy/setup.sh
# Installs Docker, opens ports 80 and 443, and writes ~/what-i-know/.env with generated
# passwords. API keys are left blank: add them on the server, never in the repo or a chat.
set -euo pipefail
domain="${1:?usage: setup.sh DOMAIN}"
app="$HOME/what-i-know"

if ! command -v docker >/dev/null; then
  # Docker's own apt repository: Ubuntu's docker-compose package is too old for !reset.
  sudo apt-get update -q
  sudo apt-get install -yq ca-certificates curl
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" |
    sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -q
  sudo apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  sudo usermod -aG docker "$USER"
fi

# Oracle's Ubuntu images reject everything but SSH in iptables, separately from the cloud
# security list. Allow web traffic and keep the rule across reboots.
if ! sudo iptables -C INPUT -p tcp -m multiport --dports 80,443 -m state --state NEW -j ACCEPT 2>/dev/null; then
  sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -m state --state NEW -j ACCEPT
  if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save; fi
fi

mkdir -p "$app"
if [ ! -f "$app/.env" ]; then
  secret() { openssl rand -hex 24; }
  umask 077
  cat > "$app/.env" <<ENV
DOMAIN=$domain
BETTER_AUTH_URL=https://$domain
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
POSTGRES_PASSWORD=$(secret)
APP_DB_PASSWORD=$(secret)
AUTH_DB_PASSWORD=$(secret)
QUEUE_DB_PASSWORD=$(secret)
API_PORT=4000
# Fill these in: nano ~/what-i-know/.env
ANTHROPIC_API_KEY=
VOYAGE_API_KEY=
ENV
  echo "Wrote $app/.env. Add ANTHROPIC_API_KEY and VOYAGE_API_KEY to it before deploying."
fi
echo "Setup done. Log out and back in once so the docker group applies."
