#!/bin/sh
set -e
echo "=== Phoenix Sekur API — démarrage ==="
echo "DATABASE_URL=${DATABASE_URL%%@*}@***"

PROD=0
if [ "$NODE_ENV" = "production" ] || [ "$PHOENIX_ENV" = "production" ]; then
  PROD=1
fi
case "${DOMAIN:-} ${APP_URL:-} ${COOKIE_DOMAIN:-} ${DATABASE_URL:-}" in
  *phoenixsekur.com*|*phoenixsekur*) PROD=1 ;;
esac

if [ "$PROD" = "1" ]; then
  echo "→ production : prisma migrate deploy (db push interdit)"
  npx prisma migrate deploy
  if [ "$PHOENIX_RUN_STARTUP_FIXES" = "1" ]; then
    echo "→ scripts correctifs demandés explicitement"
    node scripts/seed-admin.js
    node scripts/fix-company-admin-roles.js
    node scripts/migrate-platform-isolation.js
  else
    echo "→ scripts correctifs non exécutés (PHOENIX_RUN_STARTUP_FIXES absent)"
  fi
else
  echo "→ hors production : prisma db push local uniquement"
  npx prisma db push
  echo "→ seed admin..."
  node scripts/seed-admin.js 2>/dev/null || true
  echo "→ correction rôles admin société..."
  node scripts/fix-company-admin-roles.js 2>/dev/null || true
  echo "→ isolation multi-tenant (plateforme)..."
  node scripts/migrate-platform-isolation.js 2>/dev/null || true
fi

echo "→ démarrage serveur..."
exec node src/index.js
