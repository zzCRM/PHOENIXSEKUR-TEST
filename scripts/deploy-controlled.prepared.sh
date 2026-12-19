#!/bin/bash
# Procédure préparée. Ce script refuse de s'exécuter sans confirmation explicite.
# Le lot 0 ne déclenche aucun déploiement.
set -euo pipefail
if [ "${PHOENIX_DEPLOY_CONFIRM:-}" != "I_AUTHORIZE_PRODUCTION_DEPLOY" ]; then
  echo "Déploiement non déclenché. Confirmation absente."
  exit 1
fi
echo "Ce script est une préparation. Le lot 0 s'arrête ici."
exit 1
