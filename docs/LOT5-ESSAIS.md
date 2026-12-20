# Lot 5 — recette physique iPhone et Android

Chaque essai doit relever : modèle, version système, version application, commit, conditions, résultat attendu, résultat observé, journaux, anomalies.

En l’absence de téléphone, le résultat est **NON TESTÉ**. Une simulation ne remplace pas un essai physique.

## Matrice

| Essai | iPhone | Android |
| --- | --- | --- |
| Installation | NON TESTÉ | NON TESTÉ |
| Authentification | NON TESTÉ | NON TESTÉ |
| NFC physique | NON TESTÉ | NON TESTÉ |
| QR caméra | NON TESTÉ | NON TESTÉ |
| Photo | NON TESTÉ | NON TESTÉ |
| GPS premier plan | NON TESTÉ | NON TESTÉ |
| GPS arrière-plan | NON TESTÉ | NON TESTÉ |
| Écran verrouillé | NON TESTÉ | NON TESTÉ |
| Prise hors périmètre | NON TESTÉ | NON TESTÉ |
| Fin de service | NON TESTÉ | NON TESTÉ |
| Arrêt de la collecte | NON TESTÉ | NON TESTÉ |
| Révocation des permissions | NON TESTÉ | NON TESTÉ |
| Perte de réseau | NON TESTÉ | NON TESTÉ |
| Synchronisation | NON TESTÉ | NON TESTÉ |
| Notifications | NON TESTÉ | NON TESTÉ |
| Redémarrage | NON TESTÉ | NON TESTÉ |
| Arrêt forcé | NON TESTÉ | NON TESTÉ |
| Consommation 12 h | NON TESTÉ | NON TESTÉ |

## Installation Android de test

```bash
adb install -r mobile-agent/android/app/build/outputs/apk/debug/app-debug.apk
```

Autorisations demandées : Internet, NFC, caméra, localisation précise/approximative/arrière-plan, service de premier plan localisation, notifications, wake lock.

## Installation iPhone de test

1. Ouvrir `mobile-agent/ios/App/App.xcodeproj` sur macOS.
2. Sélectionner une équipe de développement.
3. Vérifier les entitlements NFC et `aps-environment=development`.
4. Installer sur un iPhone de test.
5. Ne pas publier.

La compilation iOS n’a pas été exécutée sur cette machine.
