# Production, CI/CD and secrets

Live at https://whatiknow.dctech.space on one Oracle Cloud Arm server (SSH alias `whatiknow`).

## How a deploy happens

- **A push to `main` deploys to production.** CI tests, an Arm runner builds the image to GHCR, the server pulls it, and the run fails unless `/api/health` reports the new commit. Push only when the user asks.
- The server never builds. It runs `ghcr.io/dins2344/what-i-know:<commit>` through `docker-compose.prod.yml`.
- A change to CI, Docker or `deploy/` isn't done until a real run is watched to green.

## Network

- Only Caddy publishes ports (80, 443). Never give another service `ports:` in production: Docker's published ports bypass the host firewall.

## Secrets

- App secrets (API keys, database passwords, auth secret) live only in the server's `~/what-i-know/.env`. Never put them in GitHub, workflows, the repo, logs or chat. GitHub holds only `DEPLOY_SSH_KEY`.
- To check a secret, check its length or prefix, never its value.

## Workflows

- Use only GitHub's own actions plus plain `docker` and `ssh`.
- Pass secrets through `env:`, never `${{ }}` inside a script. Validate `workflow_dispatch` inputs before using them.

## The server

- Ask before anything destructive on the server: deleting rows, `down -v`, removing volumes, pruning in-use images.
- Remove any test accounts you create there.
