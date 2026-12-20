# Rapport de fin de lot 4 — main courante électronique et rondes

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement.

Légende utilisée ci-dessous : **implémenté**, **testé**, **préparé**, **non réalisé**.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot4-main-courante-rondes-0ef1`
- Départ : `1622931fd9af308e8b4452f8cb362671f0bab607` sur `cursor/lot3-preuves-presence-0ef1`
- PR 17 non fusionnée
- PR 12 étudiée, non fusionnée
- Branche prototype mobile distincte : `cursor/prototype-mobile-capacitor-0ef1`
- Aucun push sur `main`
- Aucun déploiement OVH
- Aucune migration de production

## 2. Commit final

- Commit de code : `d9e2aeebb5f43aab9996ba3c8702a68cfd675879`
- Commit validé par la CI, avec le rapport : `b9a60bc5a8d1ed3daee26cf680c87a56064903bc`
- Commit final de la branche : HEAD publié de `cursor/lot4-main-courante-rondes-0ef1`, y compris la consignation de cette CI.

## 3. Fichiers modifiés

Modifiés :

- `.github/workflows/ci-test.yml`
- `backend/prisma/schema.prisma`
- `backend/src/index.js`
- `backend/src/lib/clockingPolicy.js`
- `backend/src/lib/clockingProofs.js`
- `backend/src/lib/clockingService.js`
- `backend/src/lib/geo.js`
- `backend/src/lib/gpsTracking.js`
- `backend/src/lib/integrity.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/lot1.http.test.js`
- `backend/src/lot2.clocking.test.js`
- `backend/src/lot3.proofs.test.js`
- `backend/src/routes/clocking.js`
- `backend/src/routes/entities.integrity.test.js`
- `backend/src/routes/entities.js`
- `base44-export/src/App.jsx`
- `base44-export/src/api/clockingClient.js`
- `base44-export/src/components/agent/RondeNFC.jsx`
- `base44-export/src/components/layout/Sidebar.jsx`
- `base44-export/src/components/main-courante/MainCouranteFormDialog.jsx`
- `base44-export/src/components/main-courante/MainCouranteTable.jsx`
- `base44-export/src/pages/CahierConsignesPage.jsx`
- `base44-export/src/pages/EspaceAgent.jsx`
- `base44-export/src/pages/EspaceClient.jsx`
- `base44-export/src/pages/MainCourantePage.jsx`
- `base44-export/src/pages/Rondes.jsx`

Créés :

- `backend/prisma/migrations/5_lot4_journal_rondes/migration.sql`
- `backend/prisma/migrations/6_lot4_contraintes/migration.sql`
- `backend/src/lib/incidentService.js`
- `backend/src/lib/instructionService.js`
- `backend/src/lib/logbookService.js`
- `backend/src/lib/lot4TestCleanup.js`
- `backend/src/lib/roundService.js`
- `backend/src/lib/xlsxExport.js`
- `backend/src/lot4.journal.test.js`
- `backend/src/routes/logbook.js`
- `backend/src/routes/rounds.js`
- `base44-export/src/api/logbookClient.js`
- `base44-export/src/api/roundsClient.js`
- `base44-export/src/lib/journalOfflineQueue.js`
- `base44-export/src/lib/journalOfflineQueue.test.js`
- `base44-export/src/pages/PostesSecurite.jsx`
- `docs/LOT4-JOURNAL-RONDES.md`
- `docs/LOT4-RAPPORT.md`

## 4. Corrections préalables

Implémenté et testé :

- appartenance aux polygones projetée en mètres locaux ;
- distance aux limites et incertitude GPS ;
- une combinaison OR ne contourne pas un GPS impératif au moment courant ;
- expiration des demandes `pending` et `derogation_pending` conservée du lot 3 ;
- preuves, challenges et audits dans la même transaction ;
- permissions société, agence, site et poste conservées ;
- création `Geolocation` refusée hors service ouvert ou en pause ;
- preuves du lot 3 non réutilisables sur une ronde sans autorisation explicite ;
- contraintes SQL personnalisées conservées ;
- aucun `prisma db push`.

## 5. Architecture main courante

**Implémenté.** `logbookService` distingue origine manuelle et automatique. L’auteur réel est distinct de l’agent concerné. Catégories personnalisables par société et par site.

## 6. Gestion des événements automatiques

**Implémenté** pour les moteurs existants. **Préparé** seulement pour retard, absence, poste non couvert, perte de connexion, batterie faible, PTI, SOS et passation. Idempotence par `source_key`.

## 7. Gestion des corrections

**Implémenté.** Append-only, correction motivée, original conservé, permission de correction distincte de la lecture. Archivage par `archived_at`. Aucune durée de conservation arbitraire.

## 8. Gestion des incidents

**Implémenté.** Dossier distinct, référence unique, historique des statuts. La clôture ne modifie pas l’événement original. Aucune activation PTI réelle.

## 9. Gestion des consignes

**Implémenté.** Versions, expiration, accusé serveur, refus d’usurpation. Contrat `requireInstructionAck` pour la prise de service.

## 10. Architecture des rondes

**Implémenté.** `roundService` unique. Types et paramètres compatibles. Instantané des règles. NFC statique non présenté comme infalsifiable. Limite documentée des rondes aléatoires.

## 11. Modèles relationnels

**Implémenté.** EventCategory, MainCouranteEvent, MainCouranteCorrection, IncidentCase, IncidentAction, Instruction, InstructionVersion, InstructionAcknowledgement, RoundTemplate, RoundTemplateVersion, RoundCheckpoint, RoundSchedule, RoundAssignment, RoundRun, RoundScan, RoundAnomaly, RoundIdempotency.

## 12. Contraintes PostgreSQL

**Implémenté.** Index, unicité d’idempotence, une ronde active par agent, triggers append-only, clés étrangères société. Migration additive. Aucune donnée historique supprimée.

## 13. Machines d’états

**Implémenté.** Transitions explicites. Double démarrage et double scan concurrents refusés. Ronde close non rouverte.

## 14. Permissions

**Implémenté.** Lecture, correction, incident, consigne et ronde séparées. Isolation interentreprises. Portail client limité aux événements visibles, sans GPS détaillé.

## 15. Interfaces

**Implémenté.** Main courante tableau et chronologie, filtres, incidents, rondes serveur, postes, consignes, espace agent, portail client. Design Phoenix Sekur conservé.

## 16. Exports

**Implémenté.** PDF et XLSX de main courante, XLSX des rondes, rapport individuel de ronde, rapport d’incident. Les vues quotidienne, par site et par agent s’appuient sur les filtres et exports autorisés. Exports soumis aux mêmes droits et à la même isolation.

## 17. Gestion hors connexion

**Implémenté.** File locale avec états local, attente, confirmé, refusé. Pas de validation officielle avant le serveur. Preuve expirée refusée malgré une synchronisation différée.

## 18. Tests de concurrence

**Testé.** Double démarrage, double scan, idempotence.

## 19. Tests interentreprises

**Testé.** Lecture et démarrage d’une autre société refusés.

## 20. Tests de contournement

**Testé.** CRUD `RondeExecution` et modification `MainCourante` refusés. OR ne contourne pas le GPS impératif.

## 21. Résultats exacts des suites

Destination vérifiée : `postgresql://localhost:5432/phoenix_lot4`. Aucun `prisma db push`.

- backend : 153/153 ;
- frontend : 44/44 ;
- build frontend : succès.

## 22. Résultats CI

Le workflow `.github/workflows/ci-test.yml` est indépendant du déploiement OVH. Il n’utilise aucun secret de production.

Commit de code `d9e2aeebb5f43aab9996ba3c8702a68cfd675879`, exécutions réelles réussies le 20 décembre 2026 vers 15:44 (heure de Paris) :

- run push `50639066516`, job `156254883492` : migrations, backend 153/153, frontend 44/44, build frontend succès ;
- run pull request `50639078849`, job `156254921628` : mêmes résultats.

HEAD `b9a60bc5a8d1ed3daee26cf680c87a56064903bc`, exécutions réelles réussies le 20 décembre 2026 vers 15:51 (heure de Paris) :

- run push `50639767769`, job `156257102501` : migrations, backend 153/153, frontend 44/44, build frontend succès ;
- run pull request `50639775823`, job `156257125771` : mêmes résultats.

La CI de test du lot 4 est validée sur ce HEAD. Cette validation n’autorise aucun déploiement.

## 23. Risques résiduels

- GPS, NFC et QR navigateur restent falsifiables ;
- une ronde aléatoire connue à l’avance n’est pas imprévisible ;
- AIPD non réalisée ;
- durées de conservation à déterminer ;
- worker lot 6 non développé ;
- rapports quotidien, par site et par agent encore portés par les filtres et exports, sans moteur d’envoi automatique ;
- prototype mobile traité sur une branche séparée.

## 24. Décision GO ou NO GO local

**GO local** pour le lot 4 : la main courante append-only, les incidents, les consignes serveur, le moteur de rondes, les tests PostgreSQL, l’adaptation des écrans et la CI GitHub de test du commit de code ont été réalisés et vérifiés en environnement local isolé.

**NO GO déploiement.** Aucun GO local n’autorise un déploiement, une fusion, une migration de production, ni le démarrage des lots 5 ou 6.

Le développement du lot 4 s’arrête ici. Le prototype mobile reste sur sa branche distincte.
