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

Le commit de code et le HEAD publié seront consignés après la CI GitHub du lot 4.

## 3. Fichiers modifiés

Voir le diff de la branche. Principaux ajouts : migrations `5_lot4_journal_rondes` et `6_lot4_contraintes`, services `logbookService`, `incidentService`, `instructionService`, `roundService`, routes `/api/logbook` et `/api/rounds`, écrans main courante, rondes, postes, consignes, espace agent et portail client.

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

**Implémenté.** PDF et XLSX de main courante, XLSX des rondes, rapport individuel de ronde, rapport d’incident. Exports soumis aux mêmes droits et à la même isolation.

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

En attente de la CI GitHub du HEAD publié.

## 23. Risques résiduels

- GPS, NFC et QR navigateur restent falsifiables ;
- une ronde aléatoire connue à l’avance n’est pas imprévisible ;
- AIPD non réalisée ;
- durées de conservation à déterminer ;
- worker lot 6 non développé ;
- prototype mobile traité sur une branche séparée.

## 24. Décision GO ou NO GO local

Décision locale après CI. Aucun GO local n’autorise un déploiement.
