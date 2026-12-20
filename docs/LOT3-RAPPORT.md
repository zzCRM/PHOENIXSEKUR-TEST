# Rapport de fin de lot 3 — preuves de présence

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement.

Légende utilisée ci-dessous : **implémenté**, **testé**, **préparé**, **non réalisé**.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot3-preuves-presence-0ef1`
- Départ : `a0c420df57c1466e1a1dc05a9c5e44eb51b0e402` sur `cursor/lot2-moteur-prise-service-0ef1`
- `origin/main` vérifié : `6ff3e3cae494278d138acb0ff01129d980737711`
- PR 6, 12, 13, 14 et 15 maintenues ouvertes et non fusionnées
- Aucun push sur `main`
- Aucun déploiement OVH
- Aucune migration de production

## 2. Commit final

- Commit de code : `d8a13a2eaab6cd6965a2493b8aae26b4f1d9b777`
- Commit validé par la CI, avec le test de rejeu NFC et le rapport : `df4bfb55a103eb004c616d28f91294136eaf7257`
- Commit final de la branche : HEAD publié de `cursor/lot3-preuves-presence-0ef1`, y compris la consignation de cette CI.

## 3. Fichiers modifiés

Modifiés :

- `.github/workflows/ci-test.yml`
- `backend/prisma/schema.prisma`
- `backend/src/lib/access.js`
- `backend/src/lib/clockingPolicy.js`
- `backend/src/lib/clockingProofs.js`
- `backend/src/lib/clockingService.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/lot2.clocking.test.js`
- `backend/src/routes/clocking.js`
- `base44-export/src/api/clockingClient.js`
- `base44-export/src/components/agent/FinDeServicePhoto.jsx`
- `base44-export/src/components/agent/PriseDeServiceNFC.jsx`
- `base44-export/src/components/agent/ServiceEnCours.jsx`
- `base44-export/src/components/nfc/NfcScanner.jsx`
- `base44-export/src/components/sites/SiteFormModal.jsx`
- `base44-export/src/lib/clockingUiCompat.test.js`
- `base44-export/src/pages/EspaceAgent.jsx`

Créés :

- `backend/prisma/migrations/4_lot3_proofs/migration.sql`
- `backend/src/lib/geo.js`
- `backend/src/lib/geo.test.js`
- `backend/src/lib/gpsTracking.js`
- `backend/src/lib/proofChallenge.js`
- `backend/src/lib/proofGps.js`
- `backend/src/lib/proofNfc.js`
- `backend/src/lib/proofPhoto.js`
- `backend/src/lib/proofQr.js`
- `backend/src/lot3.proofs.test.js`
- `base44-export/src/components/sites/tabs/PreuvesTab.jsx`
- `base44-export/src/lib/clockingOfflineQueue.js`
- `docs/LOT3-PREUVES.md`
- `docs/LOT3-RAPPORT.md`

## 4. Corrections préalables

Implémenté et testé :

- rattachement `AgentUserLink`, puis `user_id`, puis liaison e-mail unique et ponctuelle qui écrit `user_id` ;
- distinction action personnelle de l’agent, intervention administrative, dérogation et correction ;
- un administrateur ne peut pas déposer une photo d’un autre acteur comme preuve personnelle ;
- un administrateur ne clôture pas personnellement le service d’un autre agent ;
- prolongation avec motif, auteur, heure prévisionnelle et audit ;
- expiration et annulation des demandes `pending` et `derogation_pending` ;
- régularisation administrative des anciens services JSON ouverts, sans suppression ;
- contrôles société, agence, site et poste conservés du lot 2 ;
- opérations critiques et audits dans la même transaction, y compris l’expiration et l’échec d’audit.

Les données historiques n’ont pas été supprimées.

## 5. Architecture du moteur de preuve

Implémenté : `clockingService` reste l’autorité métier unique. `clockingProofs` agrège GPS, NFC, QR et photo, puis le résultat est consommé dans la transaction de session.

Aucun second moteur de prise de service n’a été créé.

## 6. Politiques site et poste

Implémenté et testé côté serveur :

- GPS obligatoire, blocage hors périmètre, rayon, polygone ;
- incertitude GPS maximale, ancienneté maximale ;
- NFC, QR, photo ;
- combinaisons AND/OR ;
- contrôles de prise et de fin distincts ;
- suivi GPS, fréquence, alerte de sortie, délai d’obsolescence ;
- dérogation et demande provisoire hors connexion.

Une politique invalide est refusée à l’enregistrement et à la prise. Chaque session conserve la version appliquée.

Le poste peut durcir une règle. Il ne peut pas affaiblir une exigence obligatoire du site sans `allowPostRelaxation` et `relaxAuthorized`.

Préparé : API `POST /api/clocking/posts/:postId/policy`.
Non réalisé : écran dédié de paramétrage de poste, faute d’écran de poste existant.

## 7. Algorithme de validation GPS

Implémenté et testé en simulation :

- latitude et longitude valides ;
- coordonnées du site ou périmètre enregistré ;
- précision annoncée ;
- heure de capture et heure de réception serveur ;
- fraîcheur ;
- appartenance au cercle ou au polygone par Haversine, pas par distance euclidienne latitude/longitude ;
- cohérence avec la position précédente lorsque disponible.

Aucune coordonnée n’est inventée pour un site historique. Si le périmètre n’est pas configuré, la preuve GPS obligatoire est non vérifiable.

Non réalisé : test sur GPS réel ou téléphone.

## 8. Gestion des incertitudes

Implémenté et testé :

- intérieur confirmé seulement si la précision permet de conclure ;
- extérieur, limite, incertaine, obsolète, indisponible et indices d’incohérence distingués ;
- en blocage strict, une incertitude qui chevauche la limite n’est pas confirmée ;
- nouvelle acquisition et dérogation prévues.

Une coordonnée navigateur n’est pas présentée comme infalsifiable.

## 9. Validation NFC

Implémenté et testé en simulation :

- pointeau existant, actif, société, site, poste si renseigné ;
- saisie manuelle refusée ;
- challenge associé à la demande ;
- rejeu de challenge refusé.

Distinctions documentées : identifiant statique, lecture déclarée par le navigateur, preuve native, support cryptographique.

Un identifiant NFC statique ou un nonce ne garantit pas une lecture physique.

Préparé : contrats `nfc_source` pour une future application native ; étude de badges cryptographiques sans achat ni matériel.
Non réalisé : lecture NFC physique, application native, intégration de badge cryptographique.

## 10. Validation QR

Implémenté et testé en simulation :

- génération site, activation, désactivation, révocation ;
- validation serveur, association à une demande, historique d’usage ;
- QR valide, révoqué, expiré, autre site, challenge rejoué ;
- distinction QR fixe imprimable et QR dynamique à durée limitée.

Un QR fixe peut être photographié. Un QR dynamique peut être relayé pendant sa validité. Ces mécanismes ne garantissent pas une présence physique absolue.

Préparé : mode combiné GPS + QR, testé.

## 11. Validation photo

Implémenté et testé :

- identité de l’acteur, société, demande ;
- type réel JPEG/PNG/WEBP, taille maximale 5 Mo ;
- heure de réception, fraîcheur, non-réutilisation SHA-256 ;
- protections fichiers du lot 0.

Une empreinte détecte la réutilisation exacte d’un fichier, pas une photo retouchée. Les métadonnées EXIF ne sont pas une preuve. Aucune reconnaissance faciale ni biométrie.

## 12. Challenge et anti-rejeu

Implémenté et testé :

- challenge lié à société, utilisateur, agent, site, poste, vacation, opération, version de politique, émission, expiration et identifiant unique ;
- consommation atomique ;
- refus d’usage pour une autre société, un autre agent, un autre site ou une autre opération ;
- répétition idempotente : même résultat, pas de second service ;
- rejeu de challenge distingué d’une répétition réseau légitime.

## 13. Gestion hors connexion

Implémenté :

- états confirmé, en attente de validation, refusé ;
- une demande hors connexion n’est jamais une prise confirmée ;
- file locale, identifiant d’événement, heure de capture, synchronisation, déduplication côté serveur par idempotence ;
- affichage du statut dans l’espace agent.

Testé : demande hors connexion autorisée reste `pending` et `confirmed: false` ; expiration d’une demande pending.

Préparé : file locale PWA. La validation différée n’affaiblit pas les preuves obligatoires : une politique à preuves exigées refuse toujours une prise non contrôlée.

Non réalisé : test hors connexion sur téléphone réel.

## 14. Suivi GPS

Implémenté et testé :

- identifiant agent, association `ServiceSession`, société, statut ;
- heure de capture, heure de réception, précision ;
- dernière position connue, position obsolète, sortie de périmètre ;
- refus hors service ;
- pause suspendue sauf `gpsDuringPause` ;
- position capturée pendant le service puis transmise après clôture, si l’heure de capture appartient à la fenêtre ;
- consultation journalisée ; superviseur sans `gps.consulter` refusé.

Non réalisé : worker de supervision du lot 6 ; suivi arrière-plan fiable PWA, non promis.

## 15. Interfaces modifiées

Implémenté :

- paramètres de site, onglet Preuves, carte Leaflet, polygone, QR ;
- prise de service, fin de service, service en cours, espace agent ;
- affichage des preuves exigées, précision GPS, nouvelle acquisition, dernière position, dérogation si autorisée ;
- aucune validation de périmètre avant confirmation serveur.

Le design général est conservé. Vérification locale de l’onglet Preuves, de la carte et de la génération QR sur l’environnement isolé.

Non réalisé : écran de paramétrage de poste ; lecture QR caméra native.

## 16. Tests interentreprises

Testé sur PostgreSQL local isolé `localhost/phoenix_lot3` :

- QR d’une autre société refusé à la génération ;
- NFC d’une autre société refusé ;
- photo d’une autre société refusée ;
- régularisation historique limitée à la société.

## 17. Tests de concurrence

Testé :

- deux prises simultanées : une seule acceptée ;
- contrainte unique PostgreSQL des états actifs conservée ;
- répétition idempotente : même identifiant de session.

## 18. Tests de contournement

Testé :

- CRUD générique `PriseDeService` refusé ;
- saisie NFC manuelle refusée ;
- challenge rejoué refusé, y compris après une preuve NFC ;
- mode libre avec preuve GPS obligatoire : prise sans GPS refusée ;
- dérogation refusée lorsque la politique l’interdit.

## 19. Résultats exacts des suites

Destination vérifiée avant tests : `postgresql://localhost:5432/phoenix_lot3`. Aucun `prisma db push`. Aucune base de production.

Exécution locale après ajout du test de rejeu NFC :

- backend : 146/146 ;
- frontend : 43/43 ;
- build frontend : succès.

Les preuves NFC, GPS et téléphone ont été simulées. Aucune lecture physique n’a été réalisée.

## 20. Résultats CI

Le workflow `.github/workflows/ci-test.yml` est indépendant du déploiement OVH. Il n’utilise aucun secret de production.

Commit de code `d8a13a2eaab6cd6965a2493b8aae26b4f1d9b777`, exécutions réelles réussies le 20 décembre 2026 vers 13:11 (heure de Paris) :

- run push `50623223825`, job `156205350973` : migrations, backend 146/146, frontend 43/43, build frontend succès ;
- run pull request `50623235379`, job `156205388253` : mêmes résultats.

HEAD `df4bfb55a103eb004c616d28f91294136eaf7257`, exécutions réelles réussies le 20 décembre 2026 vers 13:15 (heure de Paris) :

- run push `50623649280`, job `156206667324` : migrations, backend 146/146, frontend 43/43, build frontend succès ;
- run pull request `50623653275`, job `156206679249` : mêmes résultats.

La CI de test du lot 3 est validée sur ce HEAD. Cette validation n’autorise aucun déploiement.

## 21. Limites techniques des preuves

- GPS navigateur falsifiable ;
- NFC statique et lecture déclarée non natives ;
- QR fixe photographiable, QR dynamique relayable ;
- SHA-256 ne détecte pas une photo retouchée ;
- EXIF non fiable ;
- un indice isolé n’est pas une preuve définitive de fraude ;
- aucun test sur téléphone réel, GPS réel ou NFC physique.

## 22. Fonctionnalités nécessitant une application native

- lecture NFC native ;
- indices système de localisation simulée ;
- suivi arrière-plan fiable ;
- support cryptographique de badges, étudié sans matériel.

## 23. Risques résiduels

- coordonnées historiques absentes : aucune coordonnée n’est inventée, la preuve GPS reste non vérifiable ;
- AIPD non réalisée, obligatoire avant mise en service de la surveillance ;
- durées de conservation à fixer selon les finalités ;
- `prisma db push` supprimerait encore les clés SQL supplémentaires ;
- aucune vérification de production n’a été faite.

## 24. Décision motivée

**GO local** pour le lot 3 : le moteur de preuves, les politiques, les corrections préalables, les tests PostgreSQL, l’adaptation des écrans et la CI GitHub de test du commit de code ont été réalisés et vérifiés en environnement local isolé.

**NO GO déploiement.** Aucun GO local n’autorise un déploiement, une fusion, une migration de production, ni le démarrage du lot 4.

Le développement s’arrête ici, en attente d’une autorisation explicite.
