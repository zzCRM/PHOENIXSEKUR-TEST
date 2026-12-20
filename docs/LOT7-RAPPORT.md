# Rapport de fin de lot 7 — PTI / DATI

Date : 20 décembre 2026.
Ce rapport n’autorise aucun déploiement, aucune publication mobile, aucune activation PTI réelle et aucune chaîne de secours.

Légende : **implémenté**, **testé**, **préparé**, **simulé**, **NON TESTÉ**.

Un GO local ou une CI verte ne constitue jamais une validation du dispositif de protection des personnes.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot7-pti-dati-0ef1`
- Départ : `0493a8429b0c8f99d60cbba9f6feedc8c532ae52` sur `cursor/lot6-supervision-operationnelle-0ef1`
- PR 21 non fusionnée
- Aucun push sur `main`

## 2. Commit final

Le commit de code et le HEAD documentaire seront consignés après publication de la branche. La CI du HEAD final sera ajoutée ensuite.

## 3. Fichiers modifiés

Backend : moteur `ptiEngine`, file critique, politiques, capteurs expérimentaux, centre PTI, rapports PDF, migration `9_lot7_pti`, routes `/api/pti` et `/api/mobile/pti`, worker, couverture des postes, blocage des anciennes routes génériques.
Application web : `/pti-supervision`.
Application mobile : SOS, état de protection, file critique durable.
Documentation : `docs/LOT7-PTI.md`, `docs/LOT7-ESSAIS.md`, ce rapport.

## 4. Corrections préalables

Vérifiées sur le code et les tests locaux, sans essai physique :

- Worker autonome, reprise, idempotence, concurrence : **testés** au lot 6, conservés
- Escalades, astreintes, notifications, permissions, isolation, audits atomiques, routes génériques, contraintes SQL : **testés**
- Arrêt GPS hors service, révocation des sessions mobiles : **conservés**
- Couverture des postes : un agent non affecté ou non qualifié ne couvre plus le poste : **corrigé et testé**
- Traitements pouvant retarder une alerte : rapports PDF et GPS ordinaires isolés de la file critique

## 5. Architecture PTI

**Implémenté.** Un seul moteur `ptiService` / `ptiEngine`. Ancien stockage JSON inventorié. Écriture générique d’alerte PTI refusée. Pont lot 6 conservé : chaîne de secours réelle toujours désactivée.

## 6. Modèles relationnels

**Implémenté.** `PtiPolicy`, `PtiProtectionSession`, `PtiDeviceState`, `PtiAlert`, `PtiAlertEvent`, `PtiPreAlert`, `PtiAcknowledgement`, `PtiEscalation`, `PtiIntervention`, `PtiCheckIn`, `PtiDelivery`, `PtiTestSession`, plus `PtiCriticalJob` et `PtiLatencySample`.

## 7. Contraintes PostgreSQL

**Implémenté et testé.** Unicité `(company_id, client_event_id)`, une session de protection active par agent, clés d’idempotence de file, clés étrangères société et clés composites agent/site/poste/session/alerte. Migration additive. Aucun `prisma db push`.

## 8. Politiques PTI

**Implémenté et testé.** Héritage société / agence / site / poste. Politique contradictoire refusée. Seuils techniques configurables, jamais présentés comme réglementaires.

## 9. Sessions de protection

**Implémenté et testé.** Protection dégradée si capteurs indisponibles. « Protection active » non affichée si les conditions manquent. Fin de service : alertes de détresse conservées.

## 10. SOS manuel

**Implémenté et testé.** Sans GPS, hors périmètre, session expirée. Rejeu idempotent. Usurpation refusée. Pas de pré-alerte. Confirmation serveur exigée avant « alerte reçue ».

## 11. Détection de chute

**Implémenté, expérimental, non validé.** Accéléromètre / gyroscope côté moteur d’évaluation. Faux positifs et faux négatifs documentés. Aucune chute réelle.

## 12. Immobilité

**Implémenté, expérimental.** Immobilité du téléphone ≠ détresse de la personne. Politique de poste fixe prévue.

## 13. Verticalité

**Implémenté, expérimental.** Orientation du téléphone ≠ position corporelle.

## 14. Contrôle périodique

**Implémenté et testé.** Échéances persistées côté serveur. Absence de réponse → alerte.

## 15. Pré-alertes

**Implémenté et testé.** Annulation tierce refusée. SOS volontaire sans pré-alerte. Transmission automatique après délai. Restrictions téléphone verrouillé / arrière-plan documentées, **NON TESTÉ** physiquement.

## 16. Machine d’états

**Implémenté et testé.** États locaux et serveur distincts. Acquittement ≠ résolution. Acquittement sans prise en charge n’arrête pas l’escalade. Reprise de mouvement ne clôture pas.

## 17. Transmission hors connexion

**Implémenté et testé** côté file locale. Pas d’expiration silencieuse à 24 h. Une file locale ne protège pas sans réseau.

## 18. Localisation

**Implémenté et testé.** Position récente, ancienne, incertaine, inconnue. Absence de GPS ne bloque pas le SOS. Pas de surveillance permanente hors service.

## 19. Notifications

**Implémenté et testé.** Interne, e-mail fictif, APNs/FCM bloqués sans certificats, SMS préparé sans envoi. Demande ≠ acceptation ≠ livraison ≠ lecture ≠ acquittement humain. Aucun destinataire réel.

## 20. Astreintes

**Implémenté.** Réutilise `OnCallSchedule`. Absence de destinataire : alerte technique visible et critique.

## 21. Escalades

**Implémenté et testé.** Délais configurables. Escalade même après acquittement si la prise en charge n’est pas effective.

## 22. Centre de supervision

**Implémenté et vérifié dans le navigateur.** `/pti-supervision` : protections, détresses, techniques, appareils. Bandeau MODE TEST. Détresse visuellement distincte. Acquittement puis prise en charge exercés localement.

## 23. Traitement humain

**Implémenté et testé.** Acquitter, contact, prise en charge, intervention, escalade, mise en sécurité, clôture avec motif. Historique conservé. Clôture superviseur d’une alerte critique sans prise en charge refusée.

## 24. Rapports d’intervention

**Implémenté et testé.** PDF avec chronologie. Portail client non alimenté automatiquement.

## 25. Disponibilité serveur

**Préparé.** `/health/pti` distingue la file critique. Cette route n’est pas une surveillance opérationnelle. Points uniques de défaillance documentés. Aucun taux de disponibilité annoncé.

## 26. Mode test

**Implémenté.** Alertes et destinataires fictifs. Envoi réel bloqué.

## 27. Application mobile

**Implémenté et vérifié dans le navigateur.** Interface agent : état réel, SOS, file critique, absence d’état rassurant si inconnu. Protection demandée affichée `protection_degradee`. Essais physiques **NON TESTÉ**.

## 28. Tests de concurrence

**Testé.** Deux workers, `SKIP LOCKED` sur la file critique. Reprise d’un job bloqué.

## 29. Tests interentreprises

**Testé.** Un administrateur B ne lit pas les alertes de A. Route générique `Alerte` PTI refusée.

## 30. Mesures de latence

Mesures serveur locales, 20 décembre 2026. Ce ne sont pas des délais réels de secours.

| Palier | Réception | Création | File | Première notification |
| --- | --- | --- | --- | --- |
| 100 agents | 67 ms | 36 ms | 50 ms | 75 ms |
| 1 000 agents | 55 ms | 13 ms | 45 ms | 64 ms |
| 5 000 agents | 91 ms | 13 ms | 82 ms | 97 ms |
| 10 000 agents | 152 ms | 13 ms | 144 ms | 159 ms |

## 31. Résultats de charge

**Testé** localement : alerte PTI pendant 100 / 1 000 / 5 000 / 10 000 agents suivis, génération de rapports, redémarrage de file, panne simulée du canal de notification PTI.
1 440 000 positions/jour : **préparé, non stocké**. Capacité commerciale **non démontrée**.

## 32. Résultats exacts des suites

- Backend : 192/192
- Frontend : 44/44, build Vite réussi
- Mobile : 6/6, build Vite réussi
- Lot 7 PTI : 9/9
- Charge lot 7 : 5/5

## 33. Résultats CI

La CI du HEAD final sera consignée après exécution GitHub. Base CI : `phoenix_ci`. Aucun secret de production.

## 34. Essais physiques réalisés

Aucun.

## 35. Essais physiques non réalisés

Tous les essais iOS et Android listés dans `docs/LOT7-ESSAIS.md` : **NON TESTÉ**.

## 36. Limites techniques

- Algorithmes de chute, immobilité et verticalité non validés
- Push sans certificats de test
- SMS non envoyé
- Arrière-plan et écran verrouillé non garantis
- File locale inutile sans réseau
- `/health` insuffisant comme surveillance
- Volume GPS quotidien non démontré

## 37. Risques résiduels

- Recette physique non exécutée
- Chaîne humaine de secours non validée
- AIPD non réalisée
- Durées de conservation à déterminer
- Disponibilité non mesurée
- Faux positifs / faux négatifs des capteurs
- Aucune certification

## 38. Décision motivée

- **GO développement local**
- **GO compilation** : APK debug compilé, SHA-256 `8302e48ec8cc3a90afbfd39b1ddcc65dfb9e980e023516b49d6f0a86fec1facb`. Cette compilation n’est pas une validation physique.
- **GO simulation**
- **NO GO recette physique**
- **NO GO chaîne de secours**
- **NO GO fonctionnel terrain**
- **NO GO commercial**
- **NO GO production**

Le développement du lot 7 s’arrête ici. Toute suite exige une autorisation explicite.
