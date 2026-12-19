#!/bin/bash
# Essais de migration uniquement sur une base locale autorisée.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend"
node scripts/assert-local-db.js
echo "→ prisma migrate deploy sur la base locale vérifiée"
npx prisma migrate deploy
echo "→ comparaison schéma déclaré / base"
DIFF="$(npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script)"
echo "$DIFF"
if ! echo "$DIFF" | grep -q "empty migration"; then
  echo "Écart de schéma détecté" >&2
  exit 1
fi
echo "Migration locale alignée"
