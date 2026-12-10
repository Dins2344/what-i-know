# One image for web, api and worker; docker-compose.yml picks the command.
FROM node:24-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
ENV API_URL=http://api:4000
RUN pnpm --filter @app/web build
# Last, so a new commit doesn't invalidate the layers above. Reported by /api/health.
ARG COMMIT=dev
ENV COMMIT=$COMMIT
