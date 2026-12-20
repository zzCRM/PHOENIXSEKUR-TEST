# Rapport de fin de lot 6 — supervision opérationnelle

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement, aucune publication mobile et aucune activation PTI.

Légende : **implémenté**, **testé**, **préparé**, **simulé**, **NON TESTÉ**.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot6-supervision-operationnelle-0ef1`
- Départ : `1c7921b97a52f5c56f70ced6f249b40906dabf42` sur `cursor/lot5-mobile-agent-0ef1`
- PR 20 non fusionnée
- Aucun push sur `main`

## 2. Commit final

- Commit de code : `5140a87081b58f4bba087f4e85dccac5fdb46afe`
- HEAD documentaire dont la CI est consignée ci-dessous : `b97f5928e1b1e47f78111175dfb2003fbdb8288c`
- Commit final de la branche : HEAD publié de `cursor/lot6-supervision-operationnelle-0ef1`, y compris la consignation de cette CI.

## 3. Fichiers modifiés

Backend : worker, détection, alertes, notifications, astreintes, rapports, migration `8_lot6_supervision`, routes `/api/supervision` et `/health/worker`.
Application web : `/supervision`.
Application mobile : renouvellement de session, heartbeat, expiration visible de la file hors connexion.
Documentation : `docs/LOT6-SUPERVISION.md`, `docs/LOT6-ESSAIS.md`, ce rapport.

## 4. Corrections préalables

Vérifiées sur le code et les tests locaux, sans essai physique :

- Renouvellement sécurisé `POST /api/mobile/refresh` : **implémenté et testé**
- Révocation des jetons : **testé**
- Stockage sécurisé natif : **implémenté**, usage physique **NON TESTÉ**
- Plugin GPS Capacitor 8 (`@capacitor-community/background-geolocation` 1.3.2) : **préparé**, compilation Android **testée**
- File hors connexion : expiration visible, plus de perte silencieuse : **implémenté et testé**
- Réconciliation après clôture administrative : **implémenté**
- Arrêt GPS hors période autorisée : **testé** au lot 5, conservé
- Isolation interentreprises, permissions, audits atomiques, routes génériques, contraintes SQL : **testés** dans les suites précédentes et le lot 6

## 5. Architecture du worker

**Implémenté et testé.** Processus `backend/src/worker.js`, indépendant de l’interface.
File PostgreSQL `worker_jobs`, `FOR UPDATE SKIP LOCKED`, reprise des jobs bloqués, réessais avec temporisation, historique `worker_executions`, heartbeat, santé `GET /health/worker` (indisponible après 90 s).
Les timers en mémoire du scheduler de rapports historique ne portent pas les obligations critiques du lot 6.
Supervision externe : un appel périodique à `/health/worker` détecte l’arrêt du worker.

## 6. Modèles relationnels

**Implémenté.** `SupervisionPolicy`, `AlertRule`, `OperationalAlert`, `AlertEvent`, `AlertAssignment`, `AlertAcknowledgement`, `AlertEscalation`, `NotificationDelivery`, `OnCallSchedule`, `WorkerJob`, `WorkerExecution`, `WorkerHeartbeat`, `DeviceHeartbeat`, `OperationalSnapshot`, `RandomRoundPlan`, `SupervisionReportSchedule`.
Les vacations reçoivent `status`, `timezone`, `cancelledAt`, `replacementOfId`.

## 7. Contraintes PostgreSQL

**Implémenté et testé.** Unicité d’anomalie active, unicité `(company_id, anomaly_key, generation)`, clés d’idempotence worker et notifications, clés étrangères société, index de statut, site et échéance.
Migration additive. Aucune donnée historique supprimée. Aucun `prisma db push`.

## 8. Détection des retards et absences

**Implémenté et testé.** Seuils et tolérance configurables. Pending et dérogation en attente ne sont pas une présence. Vacation annulée ignorée. Transition retard → absence sur la même clé d’anomalie, historique conservé. Vacation de nuit et fuseau `Europe/Paris` **testés**.

## 9. Couverture des postes

**Implémenté et testé.** Comparaison effectif attendu / sessions confirmées. Poste découvert, sous-effectif, relève manquante. Pause non comptée sauf politique. Le nombre d’agents planifiés n’est pas assimilé à une présence.

## 10. Supervision GPS

**Implémenté et testé.** Réutilise les points du lot 3. États distincts : dans la zone, hors zone, incertaine, obsolète, inconnue. Une position ancienne n’est pas présentée comme actuelle. Absence de signal ≠ preuve d’absence physique. Collecte refusée hors service.

## 11. État des appareils

**Implémenté et testé.** Heartbeat : communication, version, permissions, GPS, batterie, synchronisation, événements en attente. Cause inconnue affichée comme telle. Pas de collecte hors service.

## 12. Supervision des rondes

**Implémenté et testé.** Ronde non commencée, incomplète, durée, abandon, anomalie. Lecture de l’état des rondes. Aucune mutation silencieuse d’une ronde clôturée. Les écritures restent dans `roundService`.

## 13. Rondes aléatoires

**Implémenté et testé.** Fenêtre, fréquence, génération serveur, affectation via `roundService`. Futures rondes aléatoires masquées à l’agent. Imprévisibilité absolue non garantie.

## 14. Machine d’états des alertes

**Implémenté et testé.** Détectée, ouverte, notifiée, acquittée, en cours, escaladée, résolue, clôturée, annulée avec motif. Acquittement ≠ résolution. Historique conservé. Réapparition = nouvelle génération.

## 15. Déduplication

**Implémenté et testé** sur PostgreSQL. Une alerte active par `anomaly_key`. Index unique partiel. Deux détections successives ne créent pas de doublon.

## 16. Astreintes

**Implémenté.** Rôles : responsable de site, superviseur, exploitation, agence, astreinte, secours interne. Absence de destinataire = anomalie visible. Aucun appel aux services publics.

## 17. Escalades

**Implémenté et testé.** Escalade automatique après délai. Historique conservé.

## 18. Notifications

**Implémenté et testé.** File durable. Interne, e-mail fictif, APNs/FCM bloqués sans certificats, SMS préparé sans envoi. Acceptation fournisseur ≠ livraison téléphone. Destinataires réels refusés. Aucun crédit SMS.

## 19. Centre de supervision

**Implémenté et vérifié dans le navigateur.** `/supervision` : compteurs demandés, filtres société/agence/client/site/poste/agent/type/gravité/statut/période, état du worker, traitement des alertes.

## 20. Cartographie

**Implémenté et vérifié.** Sites, périmètre, distinction récente/obsolète, aucune position hors service. Consultation GPS journalisée. Pas de partage automatique client.

## 21. Main courante automatique

**Implémenté et testé** via `logbookService.recordAutomaticEvent` et clés source stables.

## 22. Rapports

**Implémenté et testé.** Quotidien, couverture, anomalies, rondes, retards/absences, incidents, alertes non traitées. PDF et XLSX. Planification configurable. Destinataires fictifs seulement. Export agent refusé.

## 23. Tests de concurrence

**Testé.** Deux workers, `SKIP LOCKED`.

## 24. Tests de redémarrage

**Testé.** Jobs `running` expirés récupérés. Reprise après échec simulé. Redémarrage du processus worker local effectué pour recharger le code.

## 25. Tests interentreprises

**Testé.** Un administrateur B ne lit pas les alertes de A. Un agent n’accède pas au centre.

## 26. Résultats de charge réellement mesurés

Mesures locales d’un instantané, 1 point par agent sauf le palier 100 (2 points) :

| Palier | Points | Durée totale | Détection |
| --- | --- | --- | --- |
| 100 agents | 200 | 220 ms | 158 ms |
| 1 000 agents | 1 000 | 1 314 ms | 1 096 ms |
| 5 000 agents | 5 000 | 6 410 ms | 5 351 ms |
| 10 000 agents | 10 000 | 12 434 ms | 10 398 ms |

1 440 000 positions/jour : **non stockées**. Capacité commerciale **non démontrée**. Partitionnement, agrégation et rétention restent à décider avant tout volume réel.

## 27. Résultats exacts des suites

- Backend : 178/178
- Frontend : 44/44, build Vite réussi
- Mobile : 5/5, build Vite réussi
- Lot 6 supervision : inclus dans les 178
- Charge : 4/4

## 28. Résultats CI

Le workflow `.github/workflows/ci-test.yml` est indépendant du déploiement OVH. Il n’utilise aucun secret de production. Base CI : `phoenix_ci`.

Commit de code `5140a87081b58f4bba087f4e85dccac5fdb46afe`, exécutions réelles réussies le 20 décembre 2026 vers 18:47–18:48 (heure de Paris) :

- run pull request `50658736248`, job `156316528878` : migrations 0 à 8, backend 178/178, frontend 44/44, mobile-agent 5/5, builds frontend et mobile succès ;
- run push `50658721261`, job `156316481106` : mêmes résultats.

HEAD `f3644b78405fd4d91cc50d8acbdb7f11ad90e8b2`, exécutions réelles réussies le 20 décembre 2026 vers 18:51–18:52 (heure de Paris) :

- run push `50659097389`, job `156317650348` : migrations 0 à 8, backend 178/178, frontend 44/44, mobile-agent 5/5, builds frontend et mobile succès ;
- run pull request `50659106350`, job `156317678604` : mêmes résultats.

HEAD `b97f5928e1b1e47f78111175dfb2003fbdb8288c`, exécutions réelles réussies le 20 décembre 2026 vers 18:54–18:55 (heure de Paris) :

- run push `50659471733`, job `156318784566` : migrations 0 à 8, backend 178/178, frontend 44/44, mobile-agent 5/5, builds frontend et mobile succès ;
- run pull request `50659477076`, job `156318801273` : mêmes résultats.

La CI de test du lot 6 est validée sur ce HEAD. Cette validation n’autorise aucun déploiement.

## 29. Préparation de la recette mobile

Voir `docs/LOT6-ESSAIS.md`.
APK debug compilé. SHA-256 `0c6f5b645b252120b083ec5336f51dc8d0ad5399fd404c90ea897c28285262b0`.
Essais physiques **NON TESTÉ**. iOS **NON TESTÉ**. Environnement de recette non déployé.

## 30. Risques résiduels

- Volume GPS quotidien non démontré
- Push sans certificats de test
- AIPD non réalisée
- Durées de conservation à déterminer
- Recette physique non exécutée
- Lot 7 non développé
- Détection des rondes lit l’état persisté ; les mutations restent dans `roundService`

## 31. Décision motivée

**GO local** pour le développement du lot 6. La CI du commit de code et du HEAD `b97f592` est réussie.
**NO GO production.**
**NO GO activation PTI.**
Aucun GO local n’autorise un déploiement, une fusion sur `main` ou une publication mobile.

Le développement du lot 6 s’arrête ici. Toute suite exige une autorisation explicite.
