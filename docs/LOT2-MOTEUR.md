# Lot 2 — moteur de prise de service

Ce document ne constitue pas une autorisation de déploiement.

## Autorité

Le serveur est l’autorité métier. Les écrans existants appellent `/api/clocking`. Le CRUD générique `PriseDeService` refuse création, modification et suppression.

## Source de vérité

Les nouvelles opérations écrivent `service_sessions`, `service_pauses`, `service_proofs` et `service_corrections`.

Une projection JSON `prise_de_service` est écrite dans la même transaction, avec le même identifiant que la session. Elle sert les écrans existants. Elle n’est pas une seconde écriture indépendante.

Les anciennes lignes historiques restent en place. Un ancien service ouvert sans `session_id` bloque une nouvelle prise jusqu’à traitement.

## Machine d’états

| État | Transitions autorisées |
| --- | --- |
| `pending` | reste non confirmé ; une dérogation peut être demandée |
| `derogation_pending` | validation → `open` ; refus → `refused` |
| `open` | pause → `paused` ; fin → `closed` |
| `paused` | reprise → `open` ; fin refusée tant que la pause est ouverte |
| `refused` | aucune réouverture silencieuse |
| `closed` | aucune réouverture |

Une pause ne permet pas une deuxième prise. Une dérogation en attente n’est pas un service confirmé.

## Politiques

`SitePolicy` puis `PostPolicy`. Le poste peut durcir une règle. Il ne peut pas affaiblir une exigence obligatoire du site sans `allowPostRelaxation` côté site et `relaxAuthorized` côté poste.

Le mode libre ne retire jamais une preuve obligatoire.

Chaque session conserve un instantané et une version de la politique appliquée.

## Preuves

Vérifiables au lot 2, côté serveur :

- photo déposée et rattachée à un fichier stocké de la société ;
- NFC comparé au tag de référence du site ;
- GPS et cercle si le site a des coordonnées ;
- QR seulement si le site a un `qr_secret`.

Une preuve obligatoire non vérifiable entraîne un refus. Les contrôles du lot 3 (fraîcheur, nonce, anti-rejeu, polygone, NFC physique avancé) restent refusés s’ils sont exigés.

## Passation

Une session clôturée reste consultable et n’est jamais rouverte. Un module ultérieur pourra référencer cette session sans modifier son état. Le module de passation n’est pas développé dans ce lot.
