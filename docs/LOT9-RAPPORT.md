# Rapport de fin de lot 9 — Planning et RH

Date : 21 décembre 2026.
Ce rapport n’autorise aucun déploiement, aucune fusion sur `main`, aucune DSN, aucune transmission réelle vers un logiciel de paie et aucune activation PTI.

Légende : **implémenté**, **testé**, **simulé**, **préparé**, **NON TESTÉ**, **non réalisé**, **règle juridique vérifiée**, **règle juridique à valider**.

Un GO local ou une CI verte ne constitue jamais une autorisation de déploiement.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot9-planning-rh-0ef1`
- Départ : `292a263953661798e10d13bc5bebe2ac8a17ddef` sur `cursor/lot8-exploitation-terrain-0ef1`
- PR 23 non fusionnée
- Aucun push sur `main`

## 2. Commit final

- Commit de code : `1acf7e02313823187c75cb4f4435f5337aa5c1d6`
- HEAD documentaire dont la CI est consignée ci-dessous : `57e8fb46af66f5f7151c4bac71fa74fba8970e48`
- Commit final de la branche : HEAD publié de `cursor/lot9-planning-rh-0ef1`, y compris la consignation de cette CI
- PR 24 non fusionnée, base `cursor/lot8-exploitation-terrain-0ef1`

## 3. Fichiers modifiés

Fichiers du diff depuis `292a263` :

- `.github/workflows/ci-test.yml`
- `backend/prisma/migrations/a11_lot9_planning_rh/migration.sql`
- `backend/prisma/schema.prisma`
- `backend/src/index.js`
- `backend/src/lib/hrDetect.js`
- `backend/src/lib/hrEngine.js`
- `backend/src/lib/hrState.js`
- `backend/src/lib/laborRules.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/lib/lot9TestCleanup.js`
- `backend/src/lib/supervisionDetect.js`
- `backend/src/lib/workerEngine.js`
- `backend/src/lot9.hr.test.js`
- `backend/src/lot9.load.test.js`
- `backend/src/lot9.perf.test.js`
- `backend/src/routes/entities.js`
- `backend/src/routes/hr.js`
- `backend/src/routes/mobile.js`
- `base44-export/src/App.jsx`
- `base44-export/src/api/hrClient.js`
- `base44-export/src/components/layout/Sidebar.jsx`
- `base44-export/src/lib/hrUi.js`
- `base44-export/src/lib/hrUi.test.js`
- `base44-export/src/pages/EspaceClient.jsx`
- `base44-export/src/pages/PlanningRh.jsx`
- `docs/LOT9-MIGRATIONS.md`
- `docs/LOT9-RAPPORT.md`
- `mobile-agent/src/App.jsx`

## 4. Corrections préalables

Vérifiées sur le code et les tests PostgreSQL isolés, sans essai physique :

- Isolation interentreprises, permissions, contraintes PostgreSQL, audit atomique : **testés** au précontrôle lot 8, 203/203
- Moteur de prise de service, moteur de rondes, worker de supervision, file critique PTI, protection des fichiers : **conservés et rejoués**
- Moteur d’exploitation, passations, qualifications, affectations, révocation mobile : **conservés**
- Anciennes fonctionnalités planning, agents, missions et prépaie JSON : **conservées**. Les écritures concurrentes marquées `hr_engine` sont refusées
- PTI `operational: false` et `certified: false` : **conservés**
- Convention de migrations : préfixe `aNN`, lot 9 = `a11_lot9_planning_rh`. Les migrations déjà appliquées n’ont pas été renommées
- Bases locales autorisées : `phoenix_lot9` et `phoenix_lot9_from_lot8`. Destination Prisma vérifiée avant chaque commande. Aucun `prisma db push`

PR 12 étudiée, non fusionnée. Elle contient une proposition de planning automatique, des stocks et un webhook paie. Aucune de ces pièces n’a été fusionnée. Le lot 9 n’importe pas le webhook paie de la PR 12.

Aucune anomalie bloquante des lots 0 à 8 n’a été constatée au précontrôle.

## 5. Architecture RH

Le serveur reste l’autorité métier. Un moteur unique `hrEngine` porte les traitements. Les vacations, affectations et sessions de service des lots précédents sont réutilisées. Aucun second moteur concurrent n’a été créé.

Modèles relationnels ajoutés, noms adaptés au dépôt :

- `HrEmploymentContract`, `HrContractAmendment`
- `HrProfessionalCard`, `HrTrainingRecord`
- `HrAgentAvailability`, `HrLeaveRequest`, `HrAbsenceRecord`
- `HrLaborRuleVersion`, `HrWorkTimePolicy`
- `HrPlanningPeriod`, `HrPlanningVersion`, `HrPlanningPublication`, `HrPlanningAck`
- `HrAgentOccupancy`, `HrRecurrenceTemplate`, `HrReplacementRequest`
- `HrTimesheet`, `HrTimesheetCorrection`
- `HrPayrollPeriod`, `HrPayrollVariable`, `HrPayrollExport`
- `HrCostRate`, `HrSensitiveAccess`

Modèles existants réutilisés : `Agent`, `Qualification`, `AgentQualification`, `Vacation`, `VacationAssignment`, `ServiceSession`, `ServicePause`, `SecurityPost`, `Site`.

La classification et le coefficient sont portés par le contrat et l’avenant. Un modèle séparé `EmploymentClassification` n’a pas été créé.

**Implémenté.**

## 6. Modèles relationnels

`Vacation` a reçu `planningStatus`, `source`, `realized`, `versionId`, `publishedAt`, `requiredQualification`.
Les tables RH portent `company_id`. Les agents, vacations et contrats sont reliés par clés étrangères composites lorsque le modèle parent expose `@@unique([companyId, id])`.
**Implémenté.**

## 7. Contraintes PostgreSQL

- CHECKs : `legal_document = false`, `cnaps_checked = false`, `medical = false`, `real_send = false`, `payslip_claim = false`, `dsn_sent = false`
- `kind` contrat limité à `cdi` / `cdd`
- `time_mode` limité à `temps_plein` / `temps_partiel`
- exclusion `hr_agent_occupancies_no_overlap` via `btree_gist` sur `(company_id, agent_id, tsrange(starts_at, ends_at, '[)'))` pour `status = 'active'`
- index société / agent, société / période, société / contrat

**Implémenté.** Chevauchement concurrent **testé**. La contrainte d’exclusion a bien rejeté la seconde insertion.

## 8. Contrats et avenants

CDI, CDD, temps plein, temps partiel, dates, durée hebdomadaire, classification, coefficient, taux horaire en centimes.
Un avenant exige un motif et une date d’application. Les anciennes conditions ne sont pas écrasées.
Le taux utilisé pour un calcul est celui applicable à la date, via `rateAt`. Un changement de taux ne réécrit pas une période déjà clôturée.
Le module refuse `legal_document = true`. Il ne génère pas un contrat juridiquement conforme.
**Implémenté.** Création de contrat et avenant **testés**.

## 9. Qualifications

Carte professionnelle déclarée, formations, APS, règle de validité propre à chaque enregistrement.
Statuts distingués : déclarée, contrôlée manuellement, non vérifiée.
`cnaps_checked` reste faux. Aucun scraping. Aucune vérification CNAPS n’est prétendue.
**Implémenté.** Qualification valide, qualification expirée et affectation interdite **testées**.
Vérification CNAPS : **non réalisée**. **Règle juridique à valider**.

## 10. Échéances

Le worker de supervision réutilise `hr_tick` et `detectHrCompany`.
Alertes : qualification expirée, qualification bientôt expirée à 30 jours, poste vacant, remplacement non confirmé, vacation non clôturée, feuille d’heures non validée.
La durée de validité n’est pas uniforme : chaque formation exige `validity_rule`.
MAC, recyclage et remise à niveau sont enregistrables comme formations. Les seuils propres à chaque titre restent **à valider**.
**Implémenté.** Déduplication **testée**.

## 11. Sources juridiques vérifiées

Textes du Code du travail, extraits Légifrance, statut **règle juridique vérifiée** :

- L3131-1 repos quotidien de onze heures
- L3121-18 durée quotidienne de dix heures
- L3121-19 dépassement jusqu’à douze heures si accord
- L3121-20 durée hebdomadaire de quarante-huit heures
- L3121-22 moyenne de quarante-quatre heures sur douze semaines
- L3132-1 au plus six jours par semaine
- L3132-2 repos hebdomadaire de vingt-quatre heures plus le repos quotidien
- L3122-2 définition du travail de nuit

Une règle impérative vérifiée ne peut pas être désactivée par un paramètre. **Testé** pour `repos_quotidien`.

## 12. Règles restant à valider

Statut **règle juridique à valider**, non codées comme montants ou délais opposables :

- majorations IDCC 1351
- taux d’heures supplémentaires et complémentaires
- pauses rémunérées ou non
- délai de prévenance du planning
- durée de validité propre à chaque qualification
- vérification CNAPS
- droits à congés et indemnités
- moyenne des 44 heures sur 12 semaines : texte vérifié, contrôle automatique de moyenne **préparé**, non éprouvé comme calcul opposable
- repos hebdomadaire L3132-2 : texte vérifié, contrôle automatique complet **préparé**
- jours fériés, dérogations d’entreprise, accords d’entreprise : **à valider**

Aucune majoration n’a été inventée.

## 13. Planning manuel

Interface `/planning-rh` : vues jour, semaine, mois, agent, client, site, poste, agence, vacants, recherche, filtres, création rapide, duplication de semaine, sélection, glisser-déposer, affectation.
Toute création et toute affectation passent par le serveur. Un chevauchement interdit est refusé même si l’interface le propose.
**Implémenté.** Page **vérifiée** dans le navigateur. Création et affectation **exercées**.

## 14. Planning récurrent

Modèle de vacation, jours de semaine, recalcul selon les dates réelles via `Europe/Paris`.
La duplication ne copie ni prise de service, ni signature, ni preuve, ni heures réelles.
**Implémenté.** Planning récurrent **testé**. Cycles jour/nuit avancés et duplication de mois : **préparés** dans le moteur de duplication par décalage de dates, interface de cycle avancé encore synthétique.

## 15. Versions et publication

Période, instantané de version, comparaison, publication globale.
États distingués : brouillon, publié, modifié après publication.
Publication, notification et consultation sont distinctes. `real_send` reste faux. Aucun envoi réel.
**Implémenté.** Publication et modification après publication **testées**.
Délai de prévenance : **règle juridique à valider**, non codé comme délai opposable.

## 16. Détection des conflits

Contrôles serveur : contrat inactif, congé validé, absence, indisponibilité, qualification manquante ou expirée, chevauchement, repos quotidien, durée quotidienne, durée hebdomadaire, plus de six jours, temps partiel en alerte, vacation de nuit en alerte.
Niveaux : blocage, alerte, préférence. Une préférence ne neutralise pas un blocage.
Déplacement irréalisable : **préparé** seulement si des données de trajet existent. Aucune donnée de trajet n’a été inventée.
**Implémenté.** Conflits **testés**.

## 17. Planning automatique

Moteur déterministe explicable. Score = charge actuelle. Aucun critère discriminatoire.
Un agent inéligible n’est pas retenu. La proposition n’est ni appliquée ni publiée automatiquement.
Poste impossible à couvrir : liste des non pourvus.
**Implémenté.** Agent inéligible et poste impossible **testés**.

## 18. Remplacements

Demande, liste d’éligibles, proposition, acceptation ou refus.
Une proposition n’est pas une confirmation.
**Implémenté.** Remplacement **testé**. Les alertes de supervision ordinaires sont réutilisées.

## 19. Congés et absences

Demande, validation, refus, annulation, absence imprévue, impact planning.
Aucun diagnostic médical. `medical` reste faux.
Les droits à congés ne sont pas calculés.
**Implémenté.** Congé validé et absence **testés**. Diagnostic **testé** comme refusé.

## 20. Temps de travail

Heures prévues issues des vacations. Heures réelles issues de `ServiceSession` et `ServicePause`.
Les heures planifiées ne remplacent pas les heures réelles.
Une pause n’est déduite que si la politique `pausePaid` est fausse. Cette politique reste **à valider**.
Une vacation de plus de 10 heures n’est pas automatiquement conforme. Au-delà de 12 heures : blocage.
Vacations de nuit, passage à minuit et changement d’heure : **testés** via le moteur d’horaires `Europe/Paris`.
**Implémenté.**

## 21. Feuilles d’heures

Relevé par agent et période, prévu, réel, validation, correction motivée et auditée.
**Implémenté.** Correction sans motif **testée** comme refusée. Correction motivée **testée**.

## 22. Éléments variables

Heures normales calculées à partir des feuilles. Montants en centimes, arrondi half-up.
Les majorations de nuit, dimanche, férié et heures supplémentaires restent **à valider** et ne sont pas inventées.
Cumul et double comptage : le calcul validé n’utilise pas les heures planifiées. **Testé** au niveau des heures normales, arrondis et changement de taux.
**Implémenté** pour les heures normales. Majorations : **préparées**, **à valider**.

## 23. Prépaie

Période, calcul prévisionnel ou validé, clôture, régularisation, export.
Une période clôturée ne se réécrit pas. La régularisation ajoute une ligne.
Aucun bulletin présenté comme juridiquement validé. Aucune DSN.
**Implémenté.** Clôture, refus de réécriture, régularisation **testés**.

## 24. Exports

CSV et XLSX, mapping, matricule, code, quantité, montant, période, historique.
`silae: false`. Aucune API Silae n’est prétendue. Aucun envoi réel.
**Implémenté.** Export et refus d’envoi réel **testés**.

## 25. Coûts du personnel

Taux de coût horaire estimé, charges configurables, indicateur `estimated`.
Coût comptable réel : **non réalisé**. Lot 10 rentabilité : **non développé**. Données de coût estimé **préparées**.
**Implémenté** pour le coût estimé.

## 26. Intégration supervision

`hr_tick` et `detectHrCompany` passent par le worker du lot 6.
`pti_queue: false`. La file critique PTI n’est pas utilisée.
Déduplication par `upsertAnomaly`.
**Implémenté.** **Testé**.

## 27. Application mobile

Consultation du planning publié, confirmation, congé, indisponibilité, réponse à un remplacement, heures, qualifications.
Les informations RH des autres agents restent masquées. SOS et limitations PTI inchangés.
**Implémenté.** Bootstrap mobile **testé**. Essais physiques **NON TESTÉ**.

## 28. Portail client

Onglet Couverture : planning publié, postes couverts ou vacants.
Salaires, contrats, documents RH, motifs médicaux et données PTI sensibles non exposés.
**Implémenté.** Visibilité client **testée** et **vérifiée** dans le navigateur.

## 29. Permissions

Lecture planning, modification, publication, affectation, validation, RH, salaires, heures, correction, prépaie, export : appliquées côté serveur.
Salaires visibles seulement pour admin et superadmin. Un superviseur voit les contrats sans taux. Un client ne lit pas les contrats. Un agent ne lit pas le dossier d’un autre agent.
Accès sensibles journalisés dans `HrSensitiveAccess`.
Aucune décision disciplinaire automatique. Aucun classement discriminatoire.
**Implémenté.** Accès RH non autorisé et isolation interentreprises **testés**.

## 30. Tests de concurrence

Chevauchement concurrent de deux affectations du même agent : **testé**. Une seule affectation aboutit. La contrainte PostgreSQL d’exclusion est atteinte.

## 31. Tests interentreprises

Un administrateur de la société B ne crée pas un contrat pour un agent de la société A : **testé**, 404.

## 32. Tests de calcul

Arrondi half-up, conversion minutes vers centimes, heures réelles distinctes des heures planifiées, correction motivée, période clôturée, régularisation, changement de taux par avenant : **testés**.
Majorations IDCC : **non calculées**, **à valider**.

## 33. Mesures de performance

Mesure locale de `proposePlanning`, période 2027-04-01, 1 site, 1 poste, 1 vacation, contraintes contrat actif / chevauchement / repos / durée.

| Agents | Temps | Mémoire | Non pourvus | Propositions |
| --- | --- | --- | --- | --- |
| 100 | 34 ms | 1 245 160 octets | 0 | 1 |
| 1 000 | 24 ms | 911 184 octets | 0 | 1 |
| 5 000 | 219 ms | 8 406 376 octets | 0 | 1 |
| 10 000 | 498 ms | 3 197 640 octets | 0 | 1 |

Ces mesures ne démontrent aucune capacité commerciale. Le générateur cède la main régulièrement pour ne pas monopoliser le processus. L’alerte PTI sous charge du planning automatique a abouti en moins de 15 secondes. **Testé**.

## 34. Régression PTI

Suite complète : 215/215, y compris lots précédents.
Alerte PTI sous charge du planning automatique : **testée**.
`operational: false`, `certified: false`.
Aucun appel aux secours. Aucune activation PTI.

## 35. Résultats exacts des suites

Local `phoenix_lot9` :

- backend : 215/215
- frontend : 46/46
- mobile : 6/6
- lot 9 HR : 10/10
- lot 9 charge PTI : 1/1
- lot 9 performance : 1/1
- précontrôle lot 8 : 203/203

Migration depuis une base vide : `0_baseline` … `9_lot7_pti`, `a10_lot8_exploitation`, `a11_lot9_planning_rh`.
Migration depuis `phoenix_lot8` vers `phoenix_lot9_from_lot8` : `a11_lot9_planning_rh` appliquée.

## 36. Résultats CI

HEAD de code `1acf7e02313823187c75cb4f4435f5337aa5c1d6`, 21 décembre 2026 vers 09:12–09:14 heure de Paris :

- run pull request `50757909477`, job `156629869394` : migrations 0 à 9 puis `a10` puis `a11`, backend 215/215, frontend 46/46, mobile 6/6, builds succès
- run push `50757889380`, job `156629804594` : mêmes résultats

HEAD documentaire `57e8fb46af66f5f7151c4bac71fa74fba8970e48`, 21 décembre 2026 vers 09:16–09:19 heure de Paris :

- run pull request `50758499341`, job `156631786870` : migrations 0 à 9 puis `a10` puis `a11`, backend 215/215, frontend 46/46, mobile 6/6, builds succès
- run push `50758491007`, job `156631758273` : mêmes résultats

La CI de test du lot 9 est validée sur le HEAD documentaire. Cette validation n’autorise aucun déploiement.

## 37. Essais physiques réellement réalisés

Aucun.
Essais physiques mobile, recette terrain, production : **NON TESTÉ**.

## 38. Risques résiduels

- Recette physique mobile non exécutée
- Règles IDCC 1351, majorations, prévenance, droits à congés et validité des titres encore à valider
- Contrôle automatique de la moyenne sur 12 semaines et du repos hebdomadaire encore incomplet
- Interface encore plus synthétique que le moteur serveur
- Mesures de performance limitées à 1 site, 1 poste, 1 vacation
- Aucune intégration réelle de logiciel de paie
- PTI toujours non opérationnel et non certifié
- Conservation, information des salariés et AIPD à confirmer hors développement local

## 39. Décision motivée

- **GO développement local** du lot 9
- **NO GO recette physique**
- **NO GO intégration matérielle**
- **NO GO commercialisation PTI**
- **NO GO production**
- **NO GO DSN**
- **NO GO transmission réelle vers un logiciel de paie**

Le développement du lot 9 s’arrête ici. Toute suite exige une autorisation explicite.
Aucun GO local ne constitue une autorisation de déploiement.
Les lots 10 et 11 n’ont pas été développés.
