# Rapport de fin de lot 3 — preuves de présence

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot3-preuves-presence-0ef1`
- Départ : `a0c420df57c1466e1a1dc05a9c5e44eb51b0e402` sur `cursor/lot2-moteur-prise-service-0ef1`
- `origin/main` vérifié au démarrage : `6ff3e3cae494278d138acb0ff01129d980737711`
- PR 6, 12, 13, 14 et 15 maintenues non fusionnées
- Aucun push sur `main`

## 2. Commit final

Le commit final est le HEAD publié de `cursor/lot3-preuves-presence-0ef1` après validation CI.

## 3. Fichiers modifiés

Voir le diff de la branche. Principaux ajouts : migration `4_lot3_proofs`, services GPS/NFC/QR/photo/challenge, suivi GPS, écrans de preuves, tests lot 3.

## 4. Corrections préalables

Implémenté :

- rattachement `AgentUserLink` puis `user_id`, avec liaison e-mail unique et ponctuelle qui écrit `user_id` ;
- distinction action personnelle, intervention administrative, dérogation et correction ;
- un administrateur ne peut pas clôturer personnellement le service d’un autre agent ni déposer une photo d’un autre acteur comme preuve personnelle ;
- prolongation avec motif, auteur, heure prévisionnelle et audit ;
- expiration et annulation des demandes `pending` et `derogation_pending` ;
- régularisation administrative des anciens services JSON ouverts, sans suppression ;
- contrôles société, agence, site et poste conservés du lot 2 ;
- opérations critiques et audits dans la même transaction, y compris l’expiration.

## 5. Architecture du moteur de preuve

`clockingService` orchestre. `clockingProofs` agrège GPS, NFC, QR et photo. Aucun second moteur de prise de service n’a été créé.

## 6. Politiques site et poste

Implémenté et testé côté serveur : GPS, blocage, rayon, polygone, incertitude, ancienneté, NFC, QR, photo, AND/OR, contrôles de fin distincts, suivi, fréquence, alerte de sortie, délai d’obsolescence, dérogation, hors connexion.

Une politique invalide est refusée à l’enregistrement et à la prise.

## 7. Algorithme de validation GPS

Haversine, cercle ou polygone, précision, fraîcheur, heure de capture et de réception. Testé en simulation.

## 8. Gestion des incertitudes

Intérieur confirmé seulement si la précision permet de conclure. Limite et incertitude refusées en blocage strict. Nouvelle acquisition et dérogation prévues.

## 9. Validation NFC

Pointeau existant, actif, société, site, poste si renseigné, source manuelle refusée. Testé en simulation. Aucune lecture physique.

## 10. Validation QR

Génération, révocation, désactivation, validation serveur, historique d’usage, challenge. QR d’un autre site refusé. Testé en simulation.

## 11. Validation photo

Type réel, taille, propriétaire, société, SHA-256, réutilisation, fraîcheur. Protections fichiers du lot 0 réutilisées. Pas de biométrie.

## 12. Challenge et anti-rejeu

Challenge lié et consommé atomiquement. Rejeu refusé. Répétition idempotente testée.

## 13. Gestion hors connexion

États confirmé, en attente, refusé. File locale, identifiant d’événement, synchronisation. Une demande hors connexion n’est pas confirmée.

## 14. Suivi GPS

Fondation serveur : session, société, statut, capture, réception, précision, dernière position, obsolescence, sortie, pause, transmission différée, consultation journalisée. Pas de worker lot 6. Pas de promesse de suivi arrière-plan PWA.

## 15. Interfaces modifiées

Paramètres de site (onglet Preuves, carte, QR), prise de service, fin de service, service en cours, espace agent. Les écrans n’affichent plus une validation de périmètre avant confirmation serveur.

Les paramètres de poste existent côté API. Aucun écran de poste dédié n’était disponible.

## 16. Tests interentreprises

QR, NFC, photo, GPS et régularisation refusent une autre société. Testé sur PostgreSQL local isolé.

## 17. Tests de concurrence

Deux prises simultanées : une seule acceptée. Contrainte PostgreSQL conservée.

## 18. Tests de contournement

CRUD générique `PriseDeService` toujours refusé. Saisie NFC manuelle refusée. Challenge rejoué refusé.

## 19. Résultats exacts des suites

Exécution locale sur `localhost/phoenix_lot3` :

- backend : 146/146 ;
- frontend : 43/43 ;
- build frontend : succès.

## 20. Résultats CI

À renseigner après l’exécution GitHub réelle du HEAD final.

## 21. Limites techniques des preuves

- GPS navigateur falsifiable ;
- NFC statique et lecture déclarée non natives ;
- QR fixe photographiable, QR dynamique relayable ;
- SHA-256 ne détecte pas une photo retouchée ;
- EXIF non fiable ;
- aucun test sur téléphone réel.

## 22. Fonctionnalités nécessitant une application native

- lecture NFC native ;
- indices de localisation simulée système ;
- suivi arrière-plan fiable ;
- support cryptographique de badges, étudié sans matériel.

## 23. Risques résiduels

- coordonnées historiques absentes : aucune coordonnée n’est inventée, la preuve GPS reste non vérifiable ;
- AIPD non réalisée, obligatoire avant mise en service de la surveillance ;
- durées de conservation à fixer selon les finalités ;
- `prisma db push` supprimerait encore les clés SQL supplémentaires.

## 24. Décision motivée

Décision locale à confirmer après CI GitHub du HEAD final.

**NO GO déploiement.** Aucun GO local n’autorise un déploiement, une fusion ou le lot 4.
