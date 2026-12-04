#!/usr/bin/env bash
# Crea una base vacía, aplica la imitación de Supabase + migraciones y corre las pruebas.
# Uso: PGHOST=... PGPORT=... PGUSER=postgres test/correr_pruebas.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=avex_pruebas
psql -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d $DB -f test/stub_supabase.sql
for f in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d $DB -f "$f"; done
psql -q -v ON_ERROR_STOP=1 -d $DB -f test/pruebas.sql
