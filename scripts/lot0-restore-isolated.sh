#!/bin/bash
# Restaure une sauvegarde uniquement vers phoenix_lot0_restore. Jamais vers la production.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP="${1:?chemin de sauvegarde requis}"
TARGET_URL="${RESTORE_DATABASE_URL:-postgresql://phoenix:phoenix@localhost:5432/phoenix_lot0_restore}"

cd "$ROOT/backend"
DATABASE_URL="$TARGET_URL" node scripts/assert-local-db.js

if [[ "$TARGET_URL" != *"phoenix_lot0_restore"* ]]; then
  echo "Arrêt : la restauration de ce lot n'accepte que phoenix_lot0_restore" >&2
  exit 1
fi

test -s "$BACKUP/db.dump"
test -f "$BACKUP/uploads.tar.gz"
( cd "$BACKUP" && sha256sum -c SHA256SUMS )

PGPASSWORD="${PGPASSWORD:-phoenix}" pg_restore -h localhost -p 5432 -U phoenix -d phoenix_lot0_restore --clean --if-exists --no-owner "$BACKUP/db.dump"
RESTORE_DIR="$ROOT/tmp/lot0-restore-uploads"
rm -rf "$RESTORE_DIR"
mkdir -p "$RESTORE_DIR"
tar -C "$RESTORE_DIR" -xzf "$BACKUP/uploads.tar.gz"
echo "Restauration isolée terminée vers phoenix_lot0_restore"
