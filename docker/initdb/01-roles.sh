#!/usr/bin/env bash
# Runs once, on an empty data volume, as the container superuser.
#
# Creates two least-privilege roles:
#   app_owner -> runs migrations and owns every table
#   app_user  -> what Express connects as; DML only, no DDL
#
# Passwords arrive from `.env.docker` via the container environment. They are
# never written to disk by this script.
set -euo pipefail

: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_APP_OWNER_PASSWORD:?POSTGRES_APP_OWNER_PASSWORD is required}"
: "${POSTGRES_APP_USER_PASSWORD:?POSTGRES_APP_USER_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  -v owner_password="$POSTGRES_APP_OWNER_PASSWORD" \
  -v app_password="$POSTGRES_APP_USER_PASSWORD" \
  -v db_name="$POSTGRES_DB" <<'SQL'
-- Roles ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
    CREATE ROLE app_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

ALTER ROLE app_owner WITH PASSWORD :'owner_password';
ALTER ROLE app_user  WITH PASSWORD :'app_password';

-- Database ownership ---------------------------------------------------------
-- app_owner owns the database so it can run migrations (DDL) without being a
-- superuser. app_user only gets CONNECT.
ALTER DATABASE :"db_name" OWNER TO app_owner;
REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db_name" TO app_owner, app_user;

-- Schema privileges ----------------------------------------------------------
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO app_owner;
GRANT USAGE ON SCHEMA public TO app_user;

-- Future objects created by app_owner are automatically usable by app_user.
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user;

-- app_user must never be able to create objects in public.
REVOKE CREATE ON SCHEMA public FROM app_user;
SQL

echo "initdb: app_owner and app_user created"
