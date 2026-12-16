#!/bin/sh
set -eu

# Keep the two private volumes paired. Only initialize a key on a fresh database.
if [ ! -s "$POSTGRES_PASSWORD_FILE" ]; then
  if [ -e "$PGDATA/PG_VERSION" ]; then
    echo 'Missing database key. Restore the paired key volume.' >&2
    exit 1
  fi
  (
    umask 077
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$POSTGRES_PASSWORD_FILE.new"
    test "$(wc -c < "$POSTGRES_PASSWORD_FILE.new")" -eq 64
    # The distroless HAPI process runs with group 65532.
    chown postgres:65532 "$POSTGRES_PASSWORD_FILE.new"
    chmod 0440 "$POSTGRES_PASSWORD_FILE.new"
    mv "$POSTGRES_PASSWORD_FILE.new" "$POSTGRES_PASSWORD_FILE"
  )
fi

exec /usr/local/bin/docker-entrypoint.sh postgres
