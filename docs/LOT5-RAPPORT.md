# Rapport de fin de lot 5 — application mobile agent

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement, aucune publication mobile et aucune activation commerciale du PTI.

Légende : **implémenté**, **testé**, **préparé**, **simulé**, **NON TESTÉ**.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot5-mobile-agent-0ef1`
- Départ : `cfcd57354fd96954f6dbbc641f0d252df8d0ef7e` sur `cursor/lot4-main-courante-rondes-0ef1`
- PR 18 non fusionnée
- Prototype étudié : `cursor/prototype-mobile-capacitor-0ef1` au commit `5d05c942ad6747c51ffba0f818c804ad60cae544`
- PR 19 non fusionnée
- Les deux branches n’ont pas été fusionnées
- Aucun push sur `main`

## 2. Commit final

- Commit de code : `2da2d5e33c6ad1499a21034d57e4aa5b30110113`
- Commit final de la branche : HEAD publié de `cursor/lot5-mobile-agent-0ef1`, y compris la consignation de cette CI.

## 3. Composants repris du prototype

Repris sélectivement :

- Capacitor 8, React, Vite
- pont natif NFC, QR, caméra, GPS, mouvement, notifications
- stockage sécurisé
- file hors connexion
- `android.useLegacyBridge`

Non repris tels quels :

- identifiant `com.phoenixsekur.prototype`
- connexion web `/api/auth/login`
- plugin GPS arrière-plan `1.2.26`
- présentation du prototype comme application agent complète

Nouvel identifiant : `com.phoenixsekur.agent`.

## 4. Fichiers modifiés

Modifiés :

- `.github/workflows/ci-test.yml`
- `backend/prisma/schema.prisma`
- `backend/src/index.js`
- `backend/src/lib/gpsTracking.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/middleware/auth.js`
- `backend/src/routes/auth.js`

Créés :

- `backend/prisma/migrations/7_lot5_mobile/migration.sql`
- `backend/src/lib/mobileService.js`
- `backend/src/lot5.mobile.test.js`
- `backend/src/routes/mobile.js`
- `docs/LOT5-ESSAIS.md`
- `docs/LOT5-MOBILE.md`
- `docs/LOT5-RAPPORT.md`
- `mobile-agent/` : application agent, projets Android et iOS, tests et README

## 5. Architecture mobile

**Implémenté.** Application agent Capacitor distincte de l’administration. Le serveur reste l’autorité. Les moteurs `clockingService`, `clockingProofs`, `roundService`, `logbookService`, `incidentService` et `instructionService` sont réutilisés.

## 6. Dépendances et licences

Toutes les dépendances retenues sont MIT. Aucun abonnement. Aucune licence achetée.

## 7. Compatibilité Capacitor

**Préparé et compilé sous Android.** Capacitor 8 conservé à cause de `@exxili/capacitor-nfc` (`>=6 <9`).

GPS arrière-plan :

- A. `@capacitor-community/background-geolocation@1.3.2` retenu
- B. plugin natif Phoenix Swift/Kotlin conservé comme repli
- C. plugin commercial étudié seulement à titre comparatif

Le README communautaire cite encore Capacitor 7. La compilation Android 1.3.2 a réussi. Le comportement physique reste **NON TESTÉ**.

## 8. Authentification

**Implémenté et testé.** Connexion agent, session 12 h, isolation société, expiration, révocation, déconnexion, `tokenVersion`. Jeton hors `localStorage`. Keychain / Keystore prévus via le plugin de stockage sécurisé. Essai physique du stockage natif **NON TESTÉ**.

## 9. NFC

**Préparé.** Lecture native prévue. Saisie manuelle refusée par le serveur. Tag statique non présenté comme infalsifiable. Lecture physique **NON TESTÉ**.

## 10. QR Code

**Préparé.** Scanner caméra prévu. QR fixe et dynamique restent validés par le serveur. Essai caméra **NON TESTÉ**.

## 11. Photographie

**Préparé.** Capture associée au challenge côté serveur. Aucune reconnaissance faciale. Authenticité absolue de la scène non revendiquée. Essai physique **NON TESTÉ**.

## 12. GPS natif

**Préparé.** Position, précision, heures de capture et de réception, indicateurs de simulation. Validateurs lot 3 réutilisés. Essai physique **NON TESTÉ**.

## 13. GPS arrière-plan

**Préparé.** Plugin communautaire 1.3.2, notification Android, modes iOS. Aucune promesse après arrêt forcé. Essai physique **NON TESTÉ**.

## 14. Arrêt de la collecte

**Implémenté et testé côté serveur.** Suivi refusé hors politique, pendant pause si interdit, après fin de service. L’application arrête le watcher local à la réconciliation. Essai physique **NON TESTÉ**.

## 15. Rondes

**Implémenté.** L’application appelle `roundService`. Ordre, preuves et contraintes restent serveur. Intégration testée. NFC physique **NON TESTÉ**.

## 16. Main courante

**Implémenté et testé.** Création, historique, append-only, refus de modification silencieuse.

## 17. Consignes

**Implémenté et testé.** Consultation, accusé serveur, `requireInstructionAck` bloque réellement la prise.

## 18. Hors connexion

**Implémenté.** File locale, identifiant unique, états distincts, expiration 24 h, réessais. Une demande locale n’est pas une validation officielle.

## 19. Notifications

**Préparé.** Enregistrement d’appareil et jeton haché. Livraison bloquée sans certificats de test. Aucune notification de production. Worker lot 6 non développé.

## 20. Préparation technique PTI

**Préparé seulement.** Observation de mouvement. Aucune chaîne de secours. Pas un PTI opérationnel.

## 21. Compilation Android

**Testé en compilation.** `./gradlew assembleDebug` : succès.
APK debug : `com.phoenixsekur.agent`, minSdk 26, targetSdk 36.
SHA-256 : `e77f5a7483288553078c7b6cb3e93c1900a6ea00e36b1ca2c8c5e9aef6b5fe31`

## 22. Compilation iOS

**NON TESTÉ.** Projet Xcode généré. Cette machine n’a pas Xcode. Aucune compilation iOS n’est déclarée réussie.

## 23. Procédures d’installation

Voir `docs/LOT5-ESSAIS.md` et `mobile-agent/README.md`. Installation physique **NON TESTÉ**.

## 24. Tests automatisés

Destination vérifiée : `postgresql://localhost:5432/phoenix_lot5`. Aucun `prisma db push`.

- backend : 161/161
- frontend : 44/44
- mobile-agent : 5/5
- build frontend : succès
- build mobile-agent : succès

Les résultats matériels sont séparés : tous **NON TESTÉ**.

## 25. Résultats CI

Le workflow `.github/workflows/ci-test.yml` est indépendant du déploiement OVH. Il n’utilise aucun secret de production.

Commit de code `2da2d5e33c6ad1499a21034d57e4aa5b30110113`, exécutions réelles réussies le 20 décembre 2026 vers 17:49 (heure de Paris) :

- run push `50652466821`, job `156296890425` : migrations 0 à 7, backend 161/161, frontend 44/44, mobile-agent 5/5, builds frontend et mobile succès ;
- run pull request `50652480062`, job `156296931283` : mêmes résultats.

HEAD `02a3319bcf0708013d3ae52e418158e3c8cf4914`, exécutions réelles réussies le 20 décembre 2026 vers 17:51 (heure de Paris) :

- run push `50652749298`, job `156297775335` : migrations 0 à 7, backend 161/161, frontend 44/44, mobile-agent 5/5, builds frontend et mobile succès ;
- run pull request `50652754019`, job `156297788991` : mêmes résultats.

La CI de test du lot 5 est validée sur ce HEAD. Cette validation n’autorise aucun déploiement.

## 26. Essais physiques réellement réalisés

Aucun. Aucun téléphone n’était disponible.

## 27. Essais physiques non réalisés

Installation, authentification native, NFC, QR, photo, GPS premier plan, GPS arrière-plan, écran verrouillé, hors périmètre, fin de service, arrêt de collecte, révocation des permissions, perte de réseau, synchronisation, notifications, redémarrage, arrêt forcé, consommation 12 h : **NON TESTÉ**.

## 28. Coûts éventuels

Aucun coût engagé. Aucun abonnement. Aucune licence.

## 29. Risques résiduels

- GPS, NFC et QR restent falsifiables sans essai matériel et sans tag cryptographique
- plugin GPS arrière-plan encore documenté jusqu’à Capacitor 7 dans son README
- HTTP local autorisé uniquement en debug Android
- certificats APNs/FCM de test absents
- AIPD non réalisée
- durées de conservation à déterminer
- lots 6 et 7 non développés

## 30. Décision motivée

- **GO développement local** : application agent, API mobile, tests PostgreSQL et builds locaux réalisés
- **GO compilation Android** : APK debug produit et empreinte relevée
- **NO GO compilation iOS** : Xcode absent, compilation non exécutée
- **NO GO installation physique** : aucun téléphone
- **NO GO fonctionnel terrain** : aucun essai matériel
- **NO GO production** : aucun déploiement, aucune publication, aucune activation PTI

Un GO compilation n’est pas un GO terrain.

Le développement du lot 5 s’arrête ici. Toute suite exige une autorisation explicite.
