# Lot 4 — main courante électronique et moteur de rondes

Ce document n’autorise aucun déploiement.

## Autorités

- `logbookService` est l’autorité de la main courante.
- `incidentService` gère les dossiers d’incident.
- `instructionService` gère les consignes et les accusés serveur.
- `roundService` est l’autorité unique des rondes.

Les écritures génériques `RondeExecution` sont refusées. Une création `MainCourante` passe par le moteur de journal. La modification et la suppression ordinaires restent refusées.

## Main courante

Deux origines : `manuel` et `automatique`.

L’auteur de la déclaration (`author_user_id`) est distinct de l’agent concerné (`agent_id`).

Les événements automatiques utilisent une `source_key` unique par société. Un même fait métier ne crée pas une seconde ligne.

Événements produits par les moteurs existants : prise, fin, pause, reprise, prolongation, dérogation, correction administrative, début et fin de ronde, ronde incomplète, pointeau non validé, anomalie, sortie de périmètre.

Contrats préparés, non opérationnels : retard, absence, poste non couvert, perte de connexion, batterie faible, PTI, SOS, passation. Le worker du lot 6 n’est pas développé.

## Corrections et conservation

Le journal est append-only. Une correction conserve l’original, l’auteur, le motif, l’heure serveur et le lien.

L’archivage pose `archived_at` avec motif. Aucune durée de conservation arbitraire n’est fixée. Les obligations légales restent à déterminer avant mise en service.

## Incidents

Un incident est un dossier distinct, avec référence unique, événement d’origine, historique d’actions et statuts : ouvert, pris en charge, en cours, résolu, clôturé. La clôture ne modifie pas l’événement original. Aucune activation PTI réelle.

## Consignes

Versions conservées. Accusé enregistré côté serveur. Un `localStorage` n’est pas une preuve. Si `requireInstructionAck` est activé, la prise de service exige l’accusé serveur.

## Rondes

Le serveur valide identité, société, site, affectation, service actif, version du modèle, horaire, ordre, sens, preuves, fraîcheur et idempotence.

Une ronde commencée conserve un instantané des règles. Un changement de modèle ne réécrit pas cet instantané.

Une ronde incomplète n’est jamais présentée comme complète (`complete` n’est vrai que pour `terminee`).

États : planifiée, disponible, en cours, suspendue, terminée, incomplète, abandonnée, annulée. Une ronde close ne se rouvre pas.

Une ronde aléatoire n’est pas réellement imprévisible si l’agent connaît déjà toutes ses affectations.

Un identifiant NFC statique n’est pas une preuve physique infalsifiable.

## Hors connexion

La file locale distingue : enregistré localement, en attente, confirmé serveur, refusé serveur. Aucune validation officielle avant confirmation serveur. Une preuve expirée n’est pas acceptée pour cause de perte de connexion.

## Hors périmètre

Pas de lot 5, pas de lot 6, pas de PTI commercial, pas de déploiement.
