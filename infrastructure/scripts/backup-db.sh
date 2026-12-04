#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./database/backups}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILE="${BACKUP_DIR}/propertysphere_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
echo "Creating PostgreSQL backup at ${FILE}..."
pg_dump "${DATABASE_URL:?DATABASE_URL must be set}" | gzip > "${FILE}"
echo "Backup completed: ${FILE}"
