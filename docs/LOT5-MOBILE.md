# Lot 5 — application mobile agent

Ce document n’autorise aucun déploiement, aucune publication mobile et aucune activation PTI.

## Architecture

L’application `mobile-agent/` est une application Capacitor. Elle n’ouvre pas un navigateur externe.

Le serveur reste l’autorité. Les moteurs réutilisés sont `clockingService`, `clockingProofs`, `roundService`, `logbookService`, `incidentService` et `instructionService`.

L’espace agent mobile est distinct de l’administration web.

## Authentification

- `POST /api/mobile/login` réservé aux agents
- session 12 h, `tokenVersion`, révocation d’appareil
- jeton stocké via Keychain / Keystore (`capacitor-secure-storage-plugin` 0.13.0)
- aucun mot de passe ni jeton en clair dans `localStorage`

## Plugins retenus

| Plugin | Version | Licence | Capacitor |
| --- | --- | --- | --- |
| `@capacitor/core` | 8.7.1 | MIT | 8 |
| `@capacitor/camera` | 8.2.8 | MIT | 8 |
| `@capacitor/geolocation` | 8.2.6 | MIT | 8 |
| `@capacitor/barcode-scanner` | 3.1.6 | MIT | 8 |
| `@capacitor/push-notifications` | 8.1.3 | MIT | 8 |
| `@capacitor/local-notifications` | 8.3.2 | MIT | 8 |
| `@capacitor/motion` | 8.0.1 | MIT | web DeviceMotion |
| `@capacitor/app` | 8.1.2 | MIT | 8 |
| `@exxili/capacitor-nfc` | 0.0.14 | MIT | `>=6 <9` |
| `capacitor-secure-storage-plugin` | 0.13.0 | MIT | 8 ; 0.15 exige Capacitor 9 |
| `@capacitor-community/background-geolocation` | 1.3.2 | MIT | pair `>=3` ; README encore indexé jusqu’à Cap 7 |

### GPS arrière-plan

A. Plugin gratuit retenu : `@capacitor-community/background-geolocation@1.3.2`. La version 2.x exige Capacitor 9 et n’est pas utilisée. `android.useLegacyBridge` reste `true`.

B. Plugin natif Phoenix Swift/Kotlin : conservé comme repli si les essais physiques échouent.

C. Transistorsoft : comparatif uniquement. Aucun abonnement, aucune licence.

Le README du plugin communautaire n’a pas encore mis à jour son tableau Capacitor 8. La compilation Android a réussi. Le comportement physique reste **NON TESTÉ**.

`@capgo/background-geolocation` v8 (MPL-2.0) reste une alternative gratuite non retenue à ce stade.

## NFC

Lecture native via Core NFC / API Android. La saisie manuelle reste refusée par le serveur. Une lecture native ne rend pas un tag statique infalsifiable. Aucune lecture physique n’a été réalisée.

## Hors connexion

File locale avec états `enregistre_localement`, `en_attente`, `confirme`, `refuse`. Une demande locale n’est pas une prise officielle. Les éléments de plus de 24 h sortent de la file.

## Notifications

Enregistrement d’appareil et de jeton haché. Livraison réelle bloquée sans certificats de test. Aucune notification de production. Worker lot 6 non développé.

## PTI

Préparation technique seulement. Aucune chaîne de secours. Moteur autonome réservé au lot 7.
