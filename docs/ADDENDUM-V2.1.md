# Addendum de conception V2.1

Le dossier V2 du 19 décembre 2026 reste la base. Cet addendum corrige l’ordre et les règles. Il n’autorise pas le lot 1.

## Données

Les modèles relationnels, les transactions, les contraintes et l’audit doivent exister avant le moteur de prise de service.

Aucun moteur temporaire ne sera construit sur les tables JSON pour être réécrit ensuite.

Chaque donnée métier a une seule source de vérité.

Une double écriture de compatibilité doit être transactionnelle, ou passer par une projection durable avec réconciliation.

La reprise historique sera explicite, idempotente et vérifiable. Elle traitera les prises sans `agent_id`, les doublons, les sociétés vides et les services ouverts.

Aucune donnée historique ne sera attribuée arbitrairement à une société ou à un agent.

## Organisation

Hiérarchie conceptuelle :

Entreprise → Agence → Client → Site → Poste de sécurité → Vacation → Agent affecté.

Un client peut avoir plusieurs sites. Une agence peut gérer plusieurs clients.

Chaque poste pourra porter ses habilitations, horaires, effectifs, consignes, rondes, pointeaux et politique de prise de service.

## Mobile

Capacitor reste la première option, sous réserve d’essais physiques.

Un prototype Capacitor isolé précédera le développement mobile complet. Il n’est pas autorisé dans le lot 0.

Essais ultérieurs sur iPhone et Android : NFC, QR, GPS arrière-plan, GPS écran verrouillé, push, capteurs, hors connexion, redémarrage, permissions révoquées, batterie sur 12 heures.

Les limites des systèmes seront documentées. Aucun fonctionnement n’est promis après un arrêt forcé de l’application.

## Hors connexion

Trois états distincts : confirmé par le serveur, en attente de validation, refusé.

Une prise hors connexion n’est pas une prise validée.

Chaque site pourra autoriser ou interdire une prise provisoire hors connexion.

L’heure de capture et l’heure de réception serveur restent séparées.

## Surveillance

Un moteur serveur autonome, indépendant de tout écran, devra détecter retards, absences, postes non couverts, sorties de périmètre, positions obsolètes, perte de connexion, batterie faible si disponible, rondes manquées ou incomplètes, points manquants, fins de service absentes, relèves absentes, consignes obligatoires non lues, alertes PTI non acquittées.

Les traitements seront durables, idempotents, résistants aux redémarrages et aux exécutions concurrentes.

## Preuves

Les politiques combineront GPS, NFC, QR et photo.

L’anti-rejeu d’une requête n’est pas une protection contre la copie d’un badge.

Un nonce ne suffit pas contre le clonage d’un badge statique.

Les supports cryptographiques compatibles iOS et Android seront étudiés plus tard.

Pas de reconnaissance faciale dans le périmètre initial.

## Montée en charge

Des essais seront prévus à 100, 1 000, 5 000 et 10 000 agents simultanément.

À étudier : fréquence GPS, index, partitionnement éventuel, files, rétention des positions, temps de réponse, supervision des workers, pics de connexion, cloisonnement, sauvegarde.

Ces capacités ne sont pas acquises avant les tests.

## Conservation et AIPD

Les durées de conservation ne sont pas fixées arbitrairement.

Une AIPD est prévue avant la mise en service des fonctions de surveillance concernées.
