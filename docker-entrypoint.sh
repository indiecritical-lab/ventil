#!/bin/sh
set -e

# Files the server creates (database, copies, receipts) are readable by its user only.
umask 077

# When started as root (the default), make the mounted data directory writable,
# then drop privileges to PUID:PGID (default: the image's "node" user, 1000:1000).
if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  DATA_DIR="$(dirname "${DATABASE_PATH:-/app/data/ventil.db}")"
  mkdir -p "$DATA_DIR"
  chown -R "$PUID:$PGID" "$DATA_DIR"
  # The database, its copies and the receipts are for the server's user only.
  chmod -R go-rwx "$DATA_DIR" 2>/dev/null || true
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups "$@"
fi

exec "$@"
