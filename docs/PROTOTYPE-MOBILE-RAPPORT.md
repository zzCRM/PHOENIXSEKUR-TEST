# Rapport du prototype mobile isolé

Date : 20 décembre 2026.
Ce rapport n’autorise aucune publication mobile, aucun déploiement et aucun PTI commercial.

Légende : **testé**, **simulé**, **NON TESTÉ**, **préparé**.

## 1. Branche

- Branche : `cursor/prototype-mobile-capacitor-0ef1`
- Départ : `1622931fd9af308e8b4452f8cb362671f0bab607` sur `cursor/lot3-preuves-presence-0ef1`
- Axe distinct du lot 4
- Aucune fusion avec `cursor/lot4-main-courante-rondes-0ef1`
- Aucun push sur `main`

## 2. Commit final

- Commit de code : `75a61e9167f0bee4c7dbd48e12cb1686629970e9`
- Commit final de la branche : HEAD publié de `cursor/prototype-mobile-capacitor-0ef1`, y compris la consignation de cette CI.

CI GitHub du commit de code, exécutions réelles réussies le 20 décembre 2026 vers 15:50 (heure de Paris) :

- run push `50639716228`, job `156256946374` : backend 146/146, frontend 43/43, prototype 2/2, builds succès ;
- run pull request `50639725175`, job `156256972845` : mêmes résultats.

Cette validation n’autorise aucune publication ni aucun déploiement.

## 3. Architecture Capacitor

**Préparé.** Application React + Vite encapsulée par Capacitor 8. Projets natifs `android/` et `ios/` générés. Ce n’est pas un simple raccourci vers Chrome ou Safari.

## 4. Dépendances natives

**Préparé.** Uniquement des plugins gratuits listés dans `docs/PROTOTYPE-MOBILE-CAPACITOR.md`. Aucune dépendance payante.

## 5. Compatibilité iOS

**Préparé.** Projet Xcode généré, descriptions d’usage NFC, caméra, localisation, mouvement, modes arrière-plan. Compilation iOS **NON TESTÉE** : cette machine n’a pas Xcode.

## 6. Compatibilité Android

**Testé en compilation.** `minSdk` 26, `compileSdk` 36. `./gradlew assembleDebug` : succès. APK debug produit localement. Installation sur téléphone **NON TESTÉE**.

## 7. Capacités réellement testées

- tests unitaires de la file hors connexion ;
- refus d’une URL de production à la connexion ;
- build Vite du prototype ;
- génération et synchronisation Capacitor Android / iOS ;
- compilation Android debug.

## 8. Capacités seulement simulées

- file hors connexion locale avec états attente, confirmation, refus ;
- synchronisation vers un serveur injoignable, qui laisse l’élément en attente ;
- étude de chute et d’immobilité à partir de l’accéléromètre, sans algorithme commercial.

## 9. Capacités non testées

Tous les essais suivants sont **NON TESTÉ** faute de téléphone physique :

- authentification native sur environnement de test ;
- NFC iOS et Android ;
- QR caméra ;
- capture photographique ;
- GPS natif, arrière-plan, écran verrouillé ;
- arrêt du suivi en fin de service sur appareil ;
- permissions révoquées ;
- notifications APNs et FCM ;
- stockage Keychain / Keystore ;
- consommation batterie ;
- redémarrage ;
- arrêt forcé.

## 10. Limitations des systèmes d’exploitation

- iOS exige une session NFC explicite et des entitlements.
- iOS et Android peuvent interrompre le GPS en arrière-plan selon les autorisations.
- Android 13+ exige `POST_NOTIFICATIONS` pour la notification de suivi.
- Un arrêt forcé peut tuer le processus. Le suivi n’est alors pas garanti.
- Après 5 minutes en arrière-plan, Android peut limiter le HTTP issu de la WebView.

## 11. Coûts éventuels

Aucun achat. Aucun abonnement. Les plugins retenus sont gratuits. Un compte Apple Developer et un compte Google Play ne sont nécessaires que pour une distribution ultérieure, non autorisée ici. Les certificats APNs / FCM de test n’ont pas été créés.

## 12. Procédure de compilation

Voir `docs/PROTOTYPE-MOBILE-CAPACITOR.md`.

## 13. Procédure d’installation sur téléphone de test

Voir `docs/PROTOTYPE-MOBILE-CAPACITOR.md`. Téléphone de test uniquement. Aucun identifiant de production.

## 14. Matrice d’essais physiques

| Essai | iPhone | Android |
| --- | --- | --- |
| Authentification test | NON TESTÉ | NON TESTÉ |
| NFC natif | NON TESTÉ | NON TESTÉ |
| QR caméra | NON TESTÉ | NON TESTÉ |
| Photo | NON TESTÉ | NON TESTÉ |
| GPS natif | NON TESTÉ | NON TESTÉ |
| GPS arrière-plan | NON TESTÉ | NON TESTÉ |
| GPS écran verrouillé | NON TESTÉ | NON TESTÉ |
| Arrêt du suivi en fin de service | NON TESTÉ | NON TESTÉ |
| Permissions révoquées | NON TESTÉ | NON TESTÉ |
| Notifications APNs / FCM | NON TESTÉ | NON TESTÉ |
| Stockage local sécurisé | NON TESTÉ | NON TESTÉ |
| File hors connexion sur appareil | NON TESTÉ | NON TESTÉ |
| Synchronisation sur appareil | NON TESTÉ | NON TESTÉ |
| Capteurs de mouvement | NON TESTÉ | NON TESTÉ |
| Faisabilité détection de chute | NON TESTÉ | NON TESTÉ |
| Faisabilité détection d’immobilité | NON TESTÉ | NON TESTÉ |
| Consommation batterie | NON TESTÉ | NON TESTÉ |
| Après redémarrage | NON TESTÉ | NON TESTÉ |
| Après arrêt forcé | NON TESTÉ | NON TESTÉ |

## 15. Risques résiduels

- plugin de géolocalisation arrière-plan documenté jusqu’à Capacitor 7 ;
- NFC, GPS et QR restent falsifiables sans attestation matérielle ;
- notifications impossibles sans certificats de test ;
- AIPD non réalisée ;
- aucun essai physique.

## 16. Recommandation

**Capacitor** est adapté à ce prototype isolé : React et Vite sont conservés, les plugins NFC, caméra, GPS et stockage existent, et l’APK Android compile. React Native ou le natif ne sont pas nécessaires pour l’étude actuelle. Ils redeviendraient pertinents seulement si les essais physiques montraient un échec du GPS arrière-plan, de l’arrêt forcé ou du NFC iOS que Capacitor ne pourrait pas corriger.

Aucun GO de ce prototype n’autorise une publication, un déploiement, ni le démarrage d’un PTI commercial.
