# Lot 6 — recette mobile parallèle et essais

Aucun déploiement. La production n’est pas un environnement de recette.

## Environnement local isolé

- Base : `postgresql://localhost:5432/phoenix_lot6`
- API de test uniquement, jamais `phoenixsekur.com`
- Compte administrateur fictif : `admin-demo@lot6.test`
- Compte agent fictif : domaine `@lot6.test`
- Site, vacations, pointeaux et QR de test : fictifs

Cet environnement n’a pas été déployé.

## APK Android debug

```bash
adb install -r mobile-agent/android/app/build/outputs/apk/debug/app-debug.apk
```

Empreinte SHA-256 : `0c6f5b645b252120b083ec5336f51dc8d0ad5399fd404c90ea897c28285262b0`

Compilation : `./gradlew assembleDebug` réussie. Installation physique **NON TESTÉ**.

## iOS

Prérequis : macOS et Xcode. Compilation iOS **NON TESTÉ** sur cette machine.

1. Ouvrir `mobile-agent/ios/App/App.xcodeproj` sur macOS.
2. Sélectionner une équipe de développement.
3. Vérifier les entitlements NFC et `aps-environment=development`.
4. Installer sur un iPhone de test.
5. Ne pas publier.

## Matrice physique

| Essai | iPhone | Android |
| --- | --- | --- |
| Installation | NON TESTÉ | NON TESTÉ |
| Renouvellement de session | NON TESTÉ | NON TESTÉ |
| Heartbeat appareil | NON TESTÉ | NON TESTÉ |
| NFC / QR / photo | NON TESTÉ | NON TESTÉ |
| GPS premier plan / arrière-plan | NON TESTÉ | NON TESTÉ |
| Notifications push | NON TESTÉ | NON TESTÉ |
| Hors connexion et expiration visible | NON TESTÉ | NON TESTÉ |

Une simulation navigateur ne remplace pas un essai physique.
