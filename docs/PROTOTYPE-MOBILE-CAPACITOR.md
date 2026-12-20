# Prototype mobile isolé — Capacitor

Date : 20 décembre 2026.
Ce document n’autorise aucune publication, aucun déploiement et aucun PTI commercial.

## Architecture

Le prototype vit dans `mobile-prototype/`. Il réutilise React et Vite, puis Capacitor 8 pour produire une application native iOS et Android. Il n’ouvre pas Chrome ou Safari comme coquille principale.

Identifiant d’application de test : `com.phoenixsekur.prototype`.

L’authentification n’accepte qu’une URL d’environnement de test. Toute URL `phoenixsekur.com` est refusée.

## Dépendances natives retenues

| Plugin | Version | Licence | Rôle |
| --- | --- | --- | --- |
| `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios` | 8.7.x | MIT | Socle Capacitor |
| `@capacitor/app` | 8.1.x | MIT | Cycle de vie |
| `@capacitor/camera` | 8.2.x | MIT | Photo |
| `@capacitor/geolocation` | 8.2.x | MIT | GPS premier plan |
| `@capacitor/barcode-scanner` | 3.1.6 | MIT | QR caméra |
| `@capacitor/push-notifications` | 8.1.x | MIT | APNs / FCM |
| `@capacitor/motion` | 8.0.x | MIT | Accéléromètre via API Web |
| `@exxili/capacitor-nfc` | 0.0.14 | MIT | NFC iOS / Android |
| `@capacitor-community/background-geolocation` | 1.2.26 | MIT | GPS arrière-plan |
| `capacitor-secure-storage-plugin` | 0.13.0 | MIT | Keychain / Keystore |

Plugins écartés :

- Capawesome NFC : offre devenue payante, non autorisée ;
- Transistorsoft Background Geolocation : payant, non autorisé ;
- Capacitor 9 : incompatible avec `@exxili/capacitor-nfc` (`<9`) et non nécessaire ici.

`@capacitor-community/background-geolocation` 1.2.26 est documenté jusqu’à Capacitor 7. La compilation Android avec Capacitor 8 a réussi. La compilation iOS n’a pas pu être exécutée sur cette machine Linux.

## Compilation

Prérequis : Node 22, JDK 21, Android SDK 36, Xcode pour iOS.

```bash
cd mobile-prototype
npm ci
npm test
npm run build
npx cap sync
```

Android :

```bash
cd mobile-prototype/android
./gradlew assembleDebug
```

L’APK de debug est produit dans `android/app/build/outputs/apk/debug/app-debug.apk`.

iOS, sur un Mac :

```bash
cd mobile-prototype
npx cap open ios
```

Dans Xcode : activer Near Field Communication Tag Reading, Push Notifications, Background Modes / Location, puis signer avec un compte de test. Aucun compte de production n’est utilisé.

## Installation sur téléphone de test

Android, téléphone de test uniquement, options développeur et débogage USB :

```bash
adb install -r mobile-prototype/android/app/build/outputs/apk/debug/app-debug.apk
```

iOS : installer depuis Xcode sur un iPhone de test enregistré. Ne pas publier sur l’App Store ni sur Google Play.

Aucun téléphone physique n’était disponible pendant cette étude. Tous les essais matériels sont **NON TESTÉ**.

## Limites

- Un identifiant NFC statique n’est pas une preuve physique infalsifiable.
- Le suivi GPS arrière-plan dépend des autorisations « toujours » et d’une notification Android persistante.
- Un arrêt forcé par l’utilisateur ou par le système peut interrompre le suivi. Ce prototype ne prétend pas le contraire.
- Les notifications APNs / FCM exigent des certificats de test absents ici. Aucun `google-services.json` de production n’est inclus.
- `@capacitor/motion` s’appuie sur les API Web. La détection de chute et d’immobilité n’est qu’une étude de faisabilité.
- Le stockage sécurisé web de repli n’est pas un Keychain.
- Une preuve expirée ne doit pas être acceptée au seul motif d’une perte de connexion.
