#!/bin/sh
# Runs the access tests against a throwaway local PostgreSQL database.
# Usage: PGHOST=... PGPORT=... sh supabase/tests/run.sh   (needs createdb rights; drops and recreates ct_test)
set -e
cd "$(dirname "$0")"
for suite in "access_rules_test.sql:001 002" "features_test.sql:001 002 003" "access_rules_test.sql:001 002 003"; do
  file=${suite%%:*}; args="-f stub.sql"
  for n in ${suite#*:}; do args="$args -f $(ls ../migrations/${n}_*.sql)"; done
  psql -q -X -d postgres -c "drop database if exists ct_test" -c "create database ct_test"
  echo "== $file with migrations ${suite#*:}"
  psql -q -X -d ct_test -v ON_ERROR_STOP=1 $args -f "$file"
done
psql -q -X -d postgres -c "drop database ct_test"
