# Lot 7 — moteur PTI / DATI

Ce document n’autorise aucun déploiement, aucune publication mobile, aucune activation PTI réelle et aucune chaîne de secours.

Le logiciel n’est pas un dispositif de protection validé. Une CI verte ou un GO local ne valide pas la protection des personnes.

## Architecture

Un seul moteur relationnel : `ptiService` délègue à `ptiEngine` dès que PostgreSQL expose `ptiAlert`.

Réutilisation : worker, `NotificationDelivery`, `OnCallSchedule`, escalades, `clockingService`, `AuditEvent`, `logbookService`, centre de supervision, application mobile.

File critique dédiée : `pti_critical_jobs`, 8 emplacements réservés, drainée avant les jobs ordinaires. Les rapports PDF et les remontées GPS ordinaires ne partagent pas cette file.

Santé : `GET /health/pti`. Une route de santé n’est pas une surveillance opérationnelle.

## Distinctions obligatoires

- Détection locale ≠ pré-alerte ≠ demande de transmission ≠ réception serveur
- Notification envoyée ≠ acquittement humain ≠ prise en charge ≠ intervention ≠ mise en sécurité ≠ clôture
- Alerte technique ≠ détresse confirmée
- Session de travail ≠ session de protection
- Immobilité du téléphone ≠ immobilité de la personne
- Orientation du téléphone ≠ position corporelle

## Politiques

Configuration société, agence, site, poste. Validation serveur. Seuils techniques configurables, jamais présentés comme réglementaires.

Une couche inférieure ne peut pas affaiblir une protection déjà activée sans `override`.

## Sessions de protection

États : activation demandée, protection active, protection dégradée, protection indisponible, arrêt autorisé, fin de protection.

« Protection active » n’est affiché que si les conditions indispensables sont satisfaites.

La fin d’une session de travail n’clôture pas une alerte de détresse ouverte.

## SOS manuel

Chemin critique indépendant du GPS, du périmètre et des preuves de prise de service. Pas de pré-alerte. Identité liée à l’utilisateur authentifié. Session expirée ou protection dégradée : le SOS reste recevable.

## Détections expérimentales

Chute, immobilité, perte de verticalité : moteurs expérimentaux. Non validés sans essais physiques contrôlés. Aucune chute réelle dangereuse pendant les tests.

Limites : faux positifs (téléphone tombé, posé brusquement), faux négatifs (téléphone sur table, application tuée), restrictions d’arrière-plan, consommation énergétique.

## Contrôle périodique

Échéances persistées côté serveur (`pti_check_ins`). Un timer JavaScript mobile n’est pas suffisant.

## Hors connexion

File critique locale durable, sans expiration silencieuse à 24 heures. « Alerte reçue » uniquement après confirmation serveur. Une file locale ne protège pas un agent sans canal de communication.

## Notifications et astreintes

Canaux : interne, e-mail fictif, APNs/FCM bloqués sans certificats, SMS préparé sans envoi. Destinataires réels refusés.

Une alerte sans destinataire reste visible et critique.

## Mode test

Bandeau permanent. Destinataires `@lot7.test` ou internes. Aucun appel aux services publics. La production n’est pas un environnement de test PTI.

## Conformité

Le DATI ne remplace pas l’organisation des secours ni les autres mesures de prévention.

À distinguer : obligation réglementaire, recommandation technique, norme volontaire, exigence contractuelle.

Aucune certification PTI n’est revendiquée. Aucune homologation n’est revendiquée.

Documents à produire avant toute exploitation réelle : analyse des risques, limites, procédures de secours, information des salariés, AIPD, durées de conservation, validation humaine de la chaîne de secours.

## Disponibilité

Points uniques de défaillance : API, PostgreSQL, worker, fournisseur de notifications, réseau mobile.

Aucun taux de disponibilité n’est annoncé. Architecture cible : API redondante, PostgreSQL répliqué, worker supervisé de l’extérieur, canal de notification de repli, procédure de continuité hors logiciel.
