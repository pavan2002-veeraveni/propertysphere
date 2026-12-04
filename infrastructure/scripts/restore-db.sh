#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE="${1:?Usage: restore-db.sh <path-to-backup.sql.gz>}"
echo "Restoring PostgreSQL from ${BACKUP_FILE}..."
gunzip -c "${BACKUP_FILE}" | psql "${DATABASE_URL:?DATABASE_URL must be set}"
echo "Restore completed."
