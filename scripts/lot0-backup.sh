#!/bin/bash
# Sauvegarde locale PostgreSQL + fichiers. Refuse toute base non locale.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend"
node scripts/assert-local-db.js

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${1:-$ROOT/tmp/lot0-backup-$STAMP}"
mkdir -p "$OUT"

# Extraire les paramètres sans afficher le mot de passe
eval "$(node --input-type=module -e '
import { parseDatabaseUrl } from "./src/lib/localDbGuard.js";
const i = parseDatabaseUrl(process.env.DATABASE_URL);
console.log(`DB_HOST=${JSON.stringify(i.host)}`);
console.log(`DB_PORT=${JSON.stringify(i.port)}`);
console.log(`DB_NAME=${JSON.stringify(i.database)}`);
console.log(`DB_USER=${JSON.stringify(i.user)}`);
')"

PGPASSWORD="${PGPASSWORD:-phoenix}" pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --no-owner --format=custom -f "$OUT/db.dump"
if [ -d "$ROOT/backend/uploads" ]; then
  tar -C "$ROOT/backend" -czf "$OUT/uploads.tar.gz" uploads
else
  tar -czf "$OUT/uploads.tar.gz" --files-from /dev/null
fi

test -s "$OUT/db.dump"
pg_restore -l "$OUT/db.dump" > "$OUT/db.list"
test -s "$OUT/db.list"
tar -tzf "$OUT/uploads.tar.gz" > "$OUT/uploads.list"
sha256sum "$OUT/db.dump" "$OUT/uploads.tar.gz" > "$OUT/SHA256SUMS"
echo "Sauvegarde vérifiée : $OUT"
