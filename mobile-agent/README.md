# Phoenix Sekur Agent — lot 5

Application agent iOS/Android. Environnement de test uniquement.

- Identifiant : `com.phoenixsekur.agent`
- Capacitor 8, React, Vite
- Aucune URL ni identifiant de production
- Aucune publication store

## Développement web local

```bash
cd mobile-agent
npm ci
npm test
npm run build
npm run dev
```

L’API de test locale attendue est `http://127.0.0.1:3015`.

## Android

```bash
npm run cap:sync
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Le build debug autorise le HTTP local. Les essais NFC, GPS, caméra et notifications restent à réaliser sur téléphone.

## iOS

Le projet Xcode est dans `ios/App`. La compilation exige macOS et Xcode. Cette machine Linux ne compile pas iOS.

Entitlements : `ios/App/App/App.entitlements` (NFC, push de développement).
Signature : développement uniquement, jamais App Store.
