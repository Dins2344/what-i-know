#!/bin/sh
# Runs once, on first start of an empty Postgres volume.
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<SQL
CREATE EXTENSION IF NOT EXISTS vector;
CREATE ROLE app_user  LOGIN PASSWORD '$APP_DB_PASSWORD'  NOBYPASSRLS;
CREATE ROLE auth_user LOGIN PASSWORD '$AUTH_DB_PASSWORD' NOBYPASSRLS;
-- pg-boss owns its own schema and nothing else; job payloads hold IDs only.
CREATE ROLE queue_user LOGIN PASSWORD '$QUEUE_DB_PASSWORD' NOBYPASSRLS;
CREATE SCHEMA pgboss AUTHORIZATION queue_user;
GRANT USAGE ON SCHEMA public TO app_user, auth_user;
SQL
