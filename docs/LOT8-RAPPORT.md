# Rapport de fin de lot 8 — Exploitation terrain

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement, aucune fusion sur `main`, aucune intégration matérielle et aucune activation PTI.

Légende : **implémenté**, **testé**, **simulé**, **préparé**, **NON TESTÉ**, **non réalisé**.

Un GO local ou une CI verte ne constitue jamais une autorisation de déploiement.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot8-exploitation-terrain-0ef1`
- Départ : `09c1349e24862ca84f3abe6a731c914a33f5c8e1` sur `cursor/lot7-pti-dati-0ef1`
- PR 22 non fusionnée
- Aucun push sur `main`

## 2. Commit final

- Commit de code : `f68cdf592e9b1197234ab5c7564839f0b8078065`
- Correctif d’ordre de migration : `11dc83be40db428eceb3a92d626a426e644ea4e9`
- HEAD documentaire dont la CI est consignée ci-dessous : `1942514c5efe9493a4611ec2b07cea73f8114fc5`
- Commit final de la branche : HEAD publié de `cursor/lot8-exploitation-terrain-0ef1`, y compris la consignation de cette CI
- PR 23 non fusionnée, base `cursor/lot7-pti-dati-0ef1`

## 3. Fichiers modifiés

Fichiers du diff depuis `09c1349` :

- `.github/workflows/ci-test.yml`
- `backend/prisma/migrations/a10_lot8_exploitation/migration.sql`
- `backend/prisma/schema.prisma`
- `backend/src/index.js`
- `backend/src/lib/clockingService.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/lib/lot8TestCleanup.js`
- `backend/src/lib/opsDetect.js`
- `backend/src/lib/opsEngine.js`
- `backend/src/lib/opsReports.js`
- `backend/src/lib/opsState.js`
- `backend/src/lib/supervisionDetect.js`
- `backend/src/lib/workerEngine.js`
- `backend/src/lot8.load.test.js`
- `backend/src/lot8.ops.test.js`
- `backend/src/routes/entities.js`
- `backend/src/routes/mobile.js`
- `backend/src/routes/ops.js`
- `base44-export/src/App.jsx`
- `base44-export/src/api/opsClient.js`
- `base44-export/src/components/layout/Sidebar.jsx`
- `base44-export/src/lib/opsUi.js`
- `base44-export/src/lib/opsUi.test.js`
- `base44-export/src/pages/EspaceClient.jsx`
- `base44-export/src/pages/Exploitation.jsx`
- `docs/LOT8-ESSAIS.md`
- `docs/LOT8-EXPLOITATION.md`
- `docs/LOT8-RAPPORT.md`
- `mobile-agent/src/App.jsx`
- `mobile-agent/src/offlineQueue.js`
- `mobile-agent/src/offlineQueue.test.js`

## 4. Corrections préalables

Vérifiées sur le code et les tests PostgreSQL isolés, sans essai physique :

- Isolation interentreprises, permissions, contraintes PostgreSQL, audit atomique : **testés**
- Routes génériques, main courante append-only, moteurs de pointage et de rondes : **conservés et rejoués**
- Worker de supervision, file critique PTI, révocation mobile, protection des fichiers : **conservés**
- SOS avec session expirée sans usurpation : **rejoué** au précontrôle lot 7, 34/34
- PTI `operational: false` et `certified: false` : **conservés**
- CI initiale du lot 8 : migration `10_lot8_exploitation` appliquée trop tôt par tri lexicographique. **Corrigé** en `a10_lot8_exploitation`

PR 12 étudiée, non fusionnée. Stocks complets du lot 10 **non développés**.

## 5. Architecture exploitation

Le serveur reste l’autorité métier. Un moteur unique `opsEngine` porte les traitements. Les entités JSON `BonIntervention` et `PretMateriel` restent historiques. Elles ne sont pas un second moteur d’intervention ni un second inventaire opérationnel.
**Implémenté.** **Testé** localement.

## 6. Gestion des visiteurs

Préenregistrement, arrivée, sortie, nom si nécessaire, société, personne visitée, motif, site, poste, refus motivé, registre des présents, champs personnalisés.
Aucune pièce d’identité, photographie systématique ni reconnaissance faciale.
**Implémenté.** Entrée, sortie et refus **testés**. Interface `/exploitation` **vérifiée** dans le navigateur.

## 7. Gestion des badges

Inventaire, disponible, attribué, restitué, perdu, désactivé, historique.
Double attribution empêchée par index unique partiel PostgreSQL et transaction.
Un badge logiciel n’est pas un contrôle d’accès physique.
**Implémenté.** Double attribution **testée**.

## 8. Contrôle d’accès

Registre des visiteurs, prestataires, livraisons, véhicules, autorisations temporaires, entrées, sorties, refus, anomalies, horaires et zones.
`hardware_command` est toujours faux. Toute commande de porte, portail ou barrière est refusée.
**Implémenté.** Commande matérielle **testée** comme refusée. Intégration matérielle **non réalisée**.

## 9. Gestion des clés

Référence, nom, site, poste, local, type `cle_physique` / `trousseau` / `badge_acces`, disponibilité, remise, restitution, transfert, perte, correction.
**Implémenté.** **Testé**.

## 10. Registre des mouvements

Chaque mouvement conserve clé, société, site, auteur, bénéficiaire, heure serveur, motif et observations.
Deux emprunts actifs simultanés sont empêchés par index unique partiel et `FOR UPDATE`.
L’historique n’est pas réécrit : une correction ajoute un mouvement.
**Implémenté.** Double emprunt concurrent, restitution, transfert et perte **testés**.

## 11. Passation de service

Passation liée au cycle de service, instantané des clés, badges, visiteurs, tâches, anomalies et matériel.
États : brouillon, en attente de transmission, transmise, en attente de validation, validée, contestée, incomplète, annulée.
Une validation sortante ne vaut pas validation entrante.
Aucune fausse prise de service. Les horaires réels ne sont pas modifiés.
Agent entrant absent : passation incomplète.
Une absence de passation ne bloque pas le SOS.
**Implémenté.** Passation complète, incomplète, usurpation et entrant absent **testés**.

## 12. Interventions

Demande, affectation, départ, arrivée, début, fin, observations, résultat.
Alarme, anomalie technique et mission ponctuelle.
Ce module n’est pas une chaîne de secours PTI.
**Implémenté.** **Testé**. Rapport PDF **implémenté**. Photos terrain **préparées**, essai physique **NON TESTÉ**.

## 13. Contrôles qualité

Modèles, critères, coefficients, notes, non applicable, critères critiques, calcul serveur.
**Implémenté.** Calcul pondéré et critère non applicable **testés**.

## 14. Inspections inopinées

Contrôle programmé, inopiné, par site, poste, agent, superviseur.
Un contrôle inopiné ne notifie pas automatiquement l’agent.
Aucune sanction disciplinaire automatique.
**Implémenté.** Non-notification **testée**. Recette terrain **NON TESTÉ**.

## 15. Non-conformités

Gravité, origine, description, responsable, échéance, criticité, historique.
Une non-conformité critique reste visible malgré une note globale.
**Implémenté.** **Testé**. Distinct de `incidentService`.

## 16. Actions correctives

Action, échéance, justificatif, vérification, clôture.
Vue Kanban : à traiter, en cours, à vérifier, clôturée.
**Implémenté.** Création **testée**. Kanban **vérifié** dans le navigateur.

## 17. Checklists

Modèles par site et poste, version appliquée conservée, réponses oui/non, texte, nombre, photo, non applicable.
**Implémenté.** Checklist obligatoire incomplète **testée**.

## 18. Tâches

Obligatoire, facultative, récurrente, ponctuelle, affectée, échéance, justificatif.
**Implémenté.** Tâche obligatoire échue **testée** via la supervision.

## 19. Matériel

Inventaire opérationnel, attribution, restitution, perte, état.
Pas de comptabilité complète des stocks du lot 10.
**Implémenté.** Matériel non restitué / perdu **testé**.

## 20. Communication interne

Messages individuels, site, poste, agence, urgents, accusé de réception, lecture distincte de l’envoi.
Aucun envoi réel. Les consignes restent le canal des instructions à accusé obligatoire.
**Implémenté.** Message non autorisé et envoi réel **testés** comme refusés.

## 21. Intégration supervision

Worker du lot 6 réutilisé. Alertes ordinaires : clé non restituée, badge non restitué, passation, matériel manquant, intervention, tâche obligatoire, non-conformité critique, action échue.
Déduplication **testée**. Ces alertes n’entrent pas dans `pti_critical_jobs`.

## 22. Main courante automatique

`logbookService` réutilisé avec clés source stables : entrée, sortie, clé, passation, intervention, qualité, matériel manquant.
Visibilité client selon permissions. Données visiteurs non exposées par défaut.
**Implémenté.** **Testé** via les parcours métier.

## 23. Modèles relationnels

`OpsVisitor`, `OpsVisitorVisit`, `OpsVisitorBadge`, `OpsBadgeAssignment`, `OpsAccessEvent`, `OpsAccessAuthorization`, `OpsVehicleVisit`, `OpsKeyAsset`, `OpsKeyLoan`, `OpsKeyMovement`, `OpsServiceHandover`, `OpsHandoverItem`, `OpsHandoverAcknowledgement`, `OpsFieldIntervention`, `OpsInterventionEvent`, `OpsQualityTemplate`, `OpsQualityTemplateVersion`, `OpsQualityInspection`, `OpsQualityAnswer`, `OpsNonConformity`, `OpsCorrectiveAction`, `OpsChecklistTemplate`, `OpsChecklistExecution`, `OpsOperationalTask`, `OpsEquipmentAsset`, `OpsEquipmentAssignment`, `OpsInternalMessage`.
**Implémenté.**

## 24. Contraintes PostgreSQL

Clés étrangères société et site, index uniques partiels badge / clé / matériel, CHECK absence de commande matérielle et d’envoi réel, types de clés.
**Implémenté.** **Testé** sur PostgreSQL réel isolé.

## 25. Interfaces administratives

Espace `/exploitation` : tableau de bord, visiteurs, accès, clés, passations, interventions, qualité, actions, tâches, matériel, communication.
Filtres site. Identité Phoenix Sekur conservée.
**Implémenté.** Parcours visiteurs, arrivée, clés et Kanban **vérifiés** dans le navigateur.

## 26. Application mobile

Consultation exploitation selon droits, file hors connexion, SOS inchangé.
Fonctions administratives non exposées.
**Implémenté.** Essais physiques **NON TESTÉ**.

## 27. Portail client

Rapports d’intervention, qualité, non-conformités, actions, événements visibles.
Pas d’exposition automatique RH, GPS détaillé, PTI ni données personnelles visiteurs.
**Implémenté.** Visibilité client **testée**.

## 28. Exports

Registre visiteurs PDF/XLSX, clés, passation, intervention, qualité, non-conformité, actions, matériel, tâches.
**Implémenté.** Export client visiteurs **testé** comme refusé. Export clés XLSX **testé**.

## 29. Permissions

Lecture, création, attribution, validation, correction, clôture, export, administration des modèles séparées côté serveur.
Un client ne écrit pas l’exploitation. Un agent ne valide pas la passation d’un autre agent.
**Implémenté.** **Testé**.

## 30. Tests de concurrence

Double attribution de badge et double emprunt de clé : **testés**. Conflit hors connexion : **testé**.

## 31. Tests interentreprises

Administrateur B ne peut pas agir sur une visite de la société A : **testé**.

## 32. Tests de contournement

CRUD générique `PretMateriel` / `BonIntervention` marqué exploitation : **refusé et testé**. Commande matérielle : **refusée**. Échec d’audit : **testé**.

## 33. Régression PTI

Précontrôle lot 7 : 34/34. Suite complète lot 8 : 203/203, y compris lots précédents.
Alerte PTI sous charge lot 8 : **testée**. File critique non utilisée par `ops_tick`.
`operational: false`, `certified: false`.

## 34. Résultats exacts des suites

Local `phoenix_lot8` :

- backend : 203/203
- frontend : 45/45
- mobile : 6/6
- lot 8 exploitation : 11/11
- précontrôle lot 7 : 34/34

## 35. Résultats CI

HEAD `11dc83be40db428eceb3a92d626a426e644ea4e9`, 20 décembre 2026 vers 23:40–23:42 heure de Paris :

- run pull request `50689853274`, job `156414341007` : migrations 0 à 9 puis `a10_lot8_exploitation`, backend 203/203, frontend 45/45, mobile 6/6, builds succès
- run push `50689847459`, job `156414323812` : mêmes résultats

HEAD `1942514c5efe9493a4611ec2b07cea73f8114fc5`, 20 décembre 2026 vers 23:44–23:46 heure de Paris :

- run pull request `50690285497`, job `156415742012` : migrations 0 à 9 puis `a10_lot8_exploitation`, backend 203/203, frontend 45/45, mobile 6/6, builds succès
- run push `50690280621`, job `156415727773` : mêmes résultats

HEAD précédent `f68cdf5` : CI en échec sur l’ordre de migration. Corrigé.

La CI de test du lot 8 est validée sur le HEAD documentaire. Cette validation n’autorise aucun déploiement.

## 36. Essais physiques réellement réalisés

Aucun.

## 37. Risques résiduels

- Recette physique mobile non exécutée
- Aucun matériel de contrôle d’accès connecté
- Conservation, AIPD et information des personnes à confirmer hors développement local
- Interface administrative encore plus synthétique que le moteur serveur
- Photos et pièces jointes d’intervention préparées, non éprouvées sur appareil
- PTI toujours non opérationnel et non certifié

## 38. Décision motivée

- **GO développement local** du lot 8
- **NO GO recette physique**
- **NO GO intégration matérielle**
- **NO GO chaîne de secours**
- **NO GO commercialisation PTI**
- **NO GO production**

Le développement du lot 8 s’arrête ici. Toute suite exige une autorisation explicite.
Aucun GO local ne constitue une autorisation de déploiement.
