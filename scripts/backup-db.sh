#!/bin/sh
# Dumps the database (PG* variables) to BACKUP_DIR and deletes old dumps.
# Restore: pg_restore --clean --if-exists -d <database> <file>
set -eu
dir="${BACKUP_DIR:-/backups}"
keep="${BACKUP_KEEP_DAYS:-14}"
mkdir -p "$dir"
file="$dir/db-$(date -u +%Y%m%d-%H%M%S).dump"
# Written under a temporary name, so a failed dump never looks complete.
pg_dump --format=custom --file="$file.partial"
mv "$file.partial" "$file"
find "$dir" -name 'db-*.dump' -mtime "+$keep" -delete
echo "Backup written: $file"
