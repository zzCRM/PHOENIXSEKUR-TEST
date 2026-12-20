# Lot 6 — centre de supervision opérationnelle

Ce document n’autorise aucun déploiement, aucune publication mobile et aucune activation PTI.

## Architecture

Le worker `backend/src/worker.js` est indépendant de l’interface. Les obligations critiques sont persistées dans PostgreSQL (`worker_jobs`, `worker_executions`, `worker_heartbeats`). Les timers en mémoire ne portent pas ces obligations.

Le serveur reste l’autorité. La détection lit l’état produit par `clockingService`, `roundService` et `logbookService`. Elle ne crée pas de moteur concurrent et ne clôture pas une prestation réelle.

Santé externe : `GET /health/worker`. Un worker silencieux depuis plus de 90 secondes est déclaré indisponible.

## Héritage des politiques

Poste, puis site, puis agence, puis société, puis défaut. Une politique contradictoire est refusée côté serveur.

## Notifications

Canaux : interne, e-mail, APNs, FCM, SMS préparé. Aucun envoi vers un destinataire réel. Les certificats de test absents bloquent APNs/FCM. Aucun crédit SMS.

Acceptation fournisseur et livraison téléphone restent distinctes.

## Lot 7

`GET /api/supervision/pti-bridge` expose uniquement les interfaces techniques. Chute, immobilité, SOS et appels de secours restent désactivés.
