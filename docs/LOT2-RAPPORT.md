# Rapport de fin de lot 2 — moteur de prise de service

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot2-moteur-prise-service-0ef1`
- Départ : `f7fd17dce2567ae85bdcf94b2055c07bd32af7e0` sur `cursor/lot1-fondation-relationnelle-0ef1`
- `origin/main` vérifié : `6ff3e3cae494278d138acb0ff01129d980737711`
- PR 6, 12, 13 et 14 ouvertes et non fusionnées
- Aucun push sur `main`

## 2. Commit final

- Commit de code du lot : `ecd3792dcadfafc6455d3a985c6df23f3b9293e1`
- Correctif CI validé : `7dc9397e3876ca1f8bbb224588fc01d6fd2cb848`
- Commit final de la branche : HEAD publié de `cursor/lot2-moteur-prise-service-0ef1`, y compris cette mise à jour du rapport.

## 3. Fichiers modifiés

Modifiés :

- `backend/prisma/schema.prisma`
- `backend/src/index.js`
- `backend/src/lib/access.js`
- `backend/src/lib/access.test.js`
- `backend/src/lib/historicalRecovery.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/routes/entities.js`
- `base44-export/src/components/agent/FinDeServicePhoto.jsx`
- `base44-export/src/components/agent/PriseDeServiceNFC.jsx`
- `base44-export/src/components/agent/ServiceChrono.jsx`
- `base44-export/src/components/agent/ServiceEnCours.jsx`
- `base44-export/src/pages/EspaceAgent.jsx`

Créés :

- `.github/workflows/ci-test.yml`
- `backend/prisma/migrations/3_lot2_clocking/migration.sql`
- `backend/src/lib/clockingPolicy.js`
- `backend/src/lib/clockingPolicy.test.js`
- `backend/src/lib/clockingProofs.js`
- `backend/src/lib/clockingService.js`
- `backend/src/lib/clockingTime.js`
- `backend/src/lib/clockingTime.test.js`
- `backend/src/lot2.clocking.test.js`
- `backend/src/lot2.recovery.test.js`
- `backend/src/routes/clocking.js`
- `base44-export/src/api/clockingClient.js`
- `base44-export/src/lib/clockingUiCompat.test.js`
- `docs/LOT2-MOTEUR.md`
- `docs/LOT2-RAPPORT.md`

## 4. Corrections préalables

Contrôles réalisés sur `phoenix_lot1` avant le moteur :

- l’unicité du lot 1 ne couvrait que `status = 'open'` ;
- le contrôle de statut n’incluait ni `paused` ni `derogation_pending` ;
- les clés étrangères composites du lot 1 étaient présentes ;
- la main courante restait append-only, avec conservation de l’original ;
- le CRUD générique autorisait encore l’écriture de `PriseDeService` ;
- le rattachement agent de l’écran utilisait encore le nom.

Corrections locales, sans `prisma db push` :

- migration `3_lot2_clocking` : unicité des états actifs `pending`, `derogation_pending`, `open`, `paused` ;
- clés composites session → site et session → poste ;
- écriture générique `PriseDeService` refusée, y compris pour un administrateur ;
- rattachement agent par `user_id` puis e-mail exact, jamais par nom.

Les migrations SQL personnalisées des lots 0 et 1 sont conservées. La migration du lot 2 a été appliquée sur une base vide et sur une base déjà au schéma du lot 1.

Après la première exécution GitHub, une course CI a été corrigée localement :

- `runHistoricalRecovery()` n’utilise plus `prisma.company.upsert()` ; il crée la société observée seulement si elle est absente et ignore un conflit d’unicité concurrent ;
- les tests backend CI tournent avec `--test-concurrency=1` sur PostgreSQL isolé `phoenix_ci`.

Aucun `prisma db push` n’a été utilisé.

## 5. Architecture du moteur

`clockingService` centralise :

- préparation et validation de la prise ;
- début et fin de pause ;
- fin de service ;
- demande, validation et refus de dérogation ;
- correction administrative tracée.

Le module de passation n’est pas développé. Une session clôturée reste consultable et n’est pas rouverte.

## 6. Routes API

- `GET /api/clocking/current`
- `POST /api/clocking/start`
- `POST /api/clocking/:id/pause/start`
- `POST /api/clocking/:id/pause/end`
- `POST /api/clocking/:id/end`
- `POST /api/clocking/:id/derogation`
- `POST /api/clocking/:id/correction`

Toutes ces routes exigent une authentification, la société du jeton et les droits de l’acteur.

## 7. Machine d’états

États : `pending`, `refused`, `derogation_pending`, `open`, `paused`, `closed`.

- une pause ne commence que sur un service ouvert ;
- une fin pendant une pause est refusée ;
- une session clôturée ne se rouvre pas ;
- une dérogation en attente n’est pas confirmée ;
- une correction conserve l’événement original.

## 8. Matrice des permissions

| Acteur | Prise / pause / fin | Dérogation | Correction | CRUD `PriseDeService` |
| --- | --- | --- | --- | --- |
| Agent lié | ses propres services | demande seulement | non | refusé |
| Superviseur / admin de la société | oui | décision | oui | refusé |
| Autre société | 404 | 404 | 404 | refusé |

## 9. Règles de prise de service

Le moteur vérifie l’utilisateur, la fiche agent unique et active, la société, l’agence si elle est portée, le site, le poste, la vacation ou la mission, l’affectation, les qualifications, les horaires, l’absence d’autre service actif, la politique et les preuves.

Un `agent_id` transmis par le navigateur doit correspondre à la fiche liée. Aucun rattachement par nom.

Héritage : site puis poste. Le mode libre ne retire pas une preuve obligatoire. Le poste ne peut pas affaiblir une exigence obligatoire du site sans autorisation explicite des deux côtés.

## 10. Source de vérité

`ServiceSession`, `ServicePause`, `ServiceProof` et `ServiceCorrection` sont la source de vérité des nouvelles opérations.

La projection `prise_de_service` est écrite dans la même transaction. Les écrans de supervision continuent de lire cette projection.

## 11. Gestion des anciennes données

Les lignes historiques sont conservées. La reprise locale signale services ouverts, pauses, agents absents ou non identifiés, sociétés absentes, horodatages incomplets, sites d’une autre société et doublons. Aucun rattachement n’est inventé. Aucune reprise de production.

Un ancien service ouvert sans `session_id` bloque une nouvelle prise.

## 12. Adaptation des écrans

- `EspaceAgent` rattache la fiche par `user_id` ou e-mail exact et affiche attente, dérogation et refus.
- `PriseDeServiceNFC`, `ServiceEnCours` et `FinDeServicePhoto` appellent le moteur.
- Le succès n’est affiché qu’après confirmation serveur.
- Une demande hors connexion reste non confirmée.
- Les écrans de supervision lisent la projection contrôlée.

## 13. Tests de concurrence

Sur PostgreSQL local `phoenix_lot2` :

- deux prises simultanées : une seule acceptée ;
- deuxième prise pendant un service ouvert ou une pause : refusée ;
- deux pauses simultanées : une seule acceptée par l’index unique ;
- requête répétée après coupure : même réponse idempotente.

## 14. Tests interentreprises

- correction par un administrateur d’une autre société : 404 ;
- suites du lot 1 toujours vertes sur la même base.

## 15. Tests de contournement

- `POST`, `PUT` et `DELETE` génériques `PriseDeService` : 403 ;
- identifiant agent non rattaché : 403 ;
- modification d’un service clôturé par CRUD : 403 ;
- session clôturée : pause refusée.

## 16. Résultats exacts des suites

Base de test : `postgresql://localhost:5432/phoenix_lot2`. Destination vérifiée avant migration et avant tests.

- Backend complet : 129/129
- Lot 2 clocking + reprise + politique + temps : 31/31
- Frontend : 43/43
- Build frontend : succès

## 17. Résultats CI

Le workflow `.github/workflows/ci-test.yml` est indépendant du déploiement OVH. Il n’utilise aucun secret de production et ne déclenche aucun déploiement.

Première exécution, commit `ec0dedbe7aaf29543f96a9255437007ce808b8ab` :

- run push `50602074744` : échec, test `la reprise historique n’attribue pas une société manquante et reste idempotente` ;
- run pull request `50602082794` : succès.

Correctif `7dc9397e3876ca1f8bbb224588fc01d6fd2cb848`, exécutions réelles réussies le 20 décembre 2026 vers 09:33 (heure de Paris) :

- run push `50602342293`, job `156139925758` : migrations, backend 129/129, frontend 43/43, build frontend succès ;
- run pull request `50602345125`, job `156139934017` : mêmes résultats.

La CI de test du lot 2 est validée sur ce correctif. Cette validation n’autorise aucun déploiement.

## 18. Preuves réellement vérifiables

- photo stockée et rattachée à l’acteur ;
- NFC comparé au tag de référence du site ;
- GPS et cercle si le site a des coordonnées ;
- QR si le site a un `qr_secret`.

## 19. Preuves restant à développer au lot 3

- précision GPS, polygone ;
- NFC physique avancé ;
- QR avec nonce ;
- photo avec fraîcheur ;
- anti-rejeu ;
- indices de falsification.

Si une politique exige l’un de ces contrôles, le lot 2 refuse explicitement.

## 20. Risques résiduels

- les tables JSON historiques restent sans bascule automatique des anciens services ouverts ;
- la visibilité planning peut encore afficher une vacation par nom, mais le moteur refuse une prise non affectée ;
- la prolongation d’écran écrit désormais la main courante, sans modifier la session ;
- un `prisma db push` supprimerait encore les clés SQL supplémentaires ;
- aucune vérification de production n’a été faite.

## 21. Décision motivée

**GO local** pour le lot 2 : le moteur, les routes, les contraintes, les tests PostgreSQL, l’adaptation des écrans et la CI GitHub de test ont été réalisés et vérifiés.

**NO GO déploiement.** Aucun GO local n’autorise un déploiement, une fusion, une migration de production, ni le démarrage du lot 3.

Le développement s’arrête ici, en attente d’une autorisation explicite.
