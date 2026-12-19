# Lot 1 — fondation relationnelle et permissions

Ce document ne constitue pas une autorisation de déploiement.

## Modèles existants étudiés

Les écrans actuels s’appuient sur des tables JSON : `agents`, `clients`, `sites`, `contrats`, `missions`, `poste_planning`, `prise_de_service`, `main_courante`, `rondes`, `pointeaux`, `company_settings`.

Ces tables restent la source de vérité des parcours déjà en service. Le lot 1 n’ajoute pas une seconde écriture indépendante depuis ces écrans.

Les nouveaux modèles relationnels préparent les moteurs suivants. `Vacation.missionId` pourra plus tard relier une vacation à une `Mission` existante, sans bascule automatique.

## Source de vérité

| Entité | Source de vérité actuelle | Fondation préparée |
| --- | --- | --- |
| Société | `users.company_id` et fiches JSON | `companies` |
| Agence | non structurée dans les écrans | `agencies` |
| Client | table JSON `clients` | `clients` + `service_contracts` |
| Contrat | table JSON `contrats` | `service_contracts` |
| Site | table JSON `sites` | `sites` + `site_policies` |
| Poste | `poste_planning` JSON | `security_posts` + `post_policies` |
| Agent | table JSON `agents` | `agents` + `agent_qualifications` |
| Vacation / affectation | table JSON `missions` | `vacations` + `vacation_assignments` |
| Prise de service | table JSON `prise_de_service` | `service_sessions`, `service_pauses`, `service_proofs`, `service_corrections` |
| Main courante | table JSON `main_courante` | corrections append-only + `service_corrections` |
| Audit | `audit_logs` | `audit_events` immuable |

## Relations

Entreprise (`companies`) → Agence (`agencies`) → Client (`clients`) → Contrat de prestation (`service_contracts`) → Site (`sites`) → Poste (`security_posts`) → Vacation (`vacations`) → Affectation (`vacation_assignments`) → Agent (`agents`).

Un client peut avoir plusieurs sites. Un site peut avoir plusieurs postes. Une vacation peut avoir plusieurs affectations.

Les paramètres du poste priment sur ceux du site (`SitePolicy`, `PostPolicy`) pour : horaires, effectifs, qualifications, consignes, rondes, pointeaux, prise de service.

## Permissions réellement appliquées côté serveur

Les contrôles sont faits dans l’API. L’interface ne suffit pas.

| Acteur | Lecture | Écriture |
| --- | --- | --- |
| Admin de société | Données de sa société | Écriture dans sa société, sauf modification et suppression de main courante |
| Superviseur sans fiche | Aucun droit métier | Aucun droit métier |
| Superviseur avec fiche | Selon matrice et périmètre ; GPS exige `gps.consulter` ; prépaie exige `prepaie.consulter` | Pas de suppression ; pas de facture ni de paie |
| Agent sans fiche | Aucun droit métier | Aucun droit métier |
| Agent avec fiche | Ses sites, ses services, sa fiche, sa paie | Création limitée ; pas de suppression ; correction seulement de ses événements de main courante |
| Client | Sa fiche, ses sites autorisés, ses documents | Création de demande uniquement |
| Superadmin | Accès de support | Accès de support ; lectures sensibles journalisées |

La lecture d’une main courante n’autorise ni modification ni suppression.

Les droits par agence et par poste sont préparés dans le modèle relationnel. Les écrans actuels n’exposent pas encore ces objets.

## Main courante

La PR 12, non fusionnée, interdisait déjà la suppression d’une ligne. Le lot 1 reprend cette protection sans fusionner la PR 12, et ajoute :

- refus de modification (`PUT`) ;
- correction par nouvelle ligne liée à l’original, avec motif ;
- interdiction pour un agent de corriger l’événement d’un collègue.

## Reprise historique

Script local : `DATABASE_URL=... node backend/scripts/lot1-historical-recovery.js`

- conserve les identifiants ;
- crée seulement les sociétés déjà observées, sans inventer de nom ;
- n’attribue aucune société ni aucun agent manquant ;
- isole les cas ambigus dans `historical_issues` ;
- peut être relancé sans doublon ;
- ne supprime aucune donnée.

Aucune reprise de production n’est autorisée.

## Conservation

Les durées de conservation de l’audit et des données métier ne sont pas fixées arbitrairement. Une politique RGPD devra être décidée avant la mise en service. Les événements d’audit ne sont pas modifiables par le CRUD générique.
