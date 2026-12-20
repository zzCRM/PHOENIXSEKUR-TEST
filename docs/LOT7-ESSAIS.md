# Lot 7 — recette PTI / DATI

Aucun déploiement. La production n’est pas un environnement de recette PTI.
Aucun essai dangereux. Aucune chute réelle.

## Environnement local isolé

- Base : `postgresql://localhost:5432/phoenix_lot7`
- API de test uniquement, jamais `phoenixsekur.com`
- Comptes fictifs : domaine `@lot7.test`
- Mode test obligatoire

Cet environnement n’a pas été déployé.

## Compilation

La compilation Android debug a réussi. SHA-256 `8302e48ec8cc3a90afbfd39b1ddcc65dfb9e980e023516b49d6f0a86fec1facb`. Cette compilation n’est pas une validation physique.
iOS : **NON TESTÉ** sur cette machine.

## Matrice physique

| Essai | iPhone | Android |
| --- | --- | --- |
| SOS au premier plan | NON TESTÉ | NON TESTÉ |
| SOS écran verrouillé | NON TESTÉ | NON TESTÉ |
| Détection automatique contrôlée | NON TESTÉ | NON TESTÉ |
| Immobilité | NON TESTÉ | NON TESTÉ |
| Orientation | NON TESTÉ | NON TESTÉ |
| Perte réseau | NON TESTÉ | NON TESTÉ |
| Reconnexion | NON TESTÉ | NON TESTÉ |
| Batterie faible | NON TESTÉ | NON TESTÉ |
| Révocation des permissions | NON TESTÉ | NON TESTÉ |
| Redémarrage | NON TESTÉ | NON TESTÉ |
| Arrêt forcé | NON TESTÉ | NON TESTÉ |
| Réception réelle des notifications | NON TESTÉ | NON TESTÉ |
| Escalade | NON TESTÉ | NON TESTÉ |
| Acquittement humain | NON TESTÉ | NON TESTÉ |
| Mise en sécurité simulée | NON TESTÉ | NON TESTÉ |
| Autonomie sur une vacation complète | NON TESTÉ | NON TESTÉ |

Une simulation navigateur ou une compilation ne remplace pas un essai physique.
