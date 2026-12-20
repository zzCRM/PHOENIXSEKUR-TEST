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

- Commit de code initial : `0053086c7b170e1d7c5b28e6f141cf00fbf1480f`
- Commit de mesure d’escalade et de nettoyage de charge : `9a6357457942c65638b8d6ef54eca7a960edabd0`
- HEAD documentaire dont la CI est consignée ci-dessous : `c9ce3e8c1e15311732258bc34049c527dc4a1552`
- Commit final de la branche : HEAD publié de `cursor/lot7-pti-dati-0ef1`, y compris la consignation de cette CI
- PR 22 non fusionnée, base `cursor/lot6-supervision-operationnelle-0ef1`

## 3. Fichiers modifiés

Backend : `ptiEngine`, `ptiService`, `ptiPolicy`, `ptiState`, `ptiSensors`, `ptiCriticalQueue`, `ptiCenter`, `ptiReports`, `ptiBridge`, worker, `clockingService`, `supervisionDetect`, routes `/api/pti` et `/api/mobile/pti`, blocage des écritures génériques `Alerte` PTI, migration `9_lot7_pti`, tests `lot7.pti.test.js` et `lot7.load.test.js`.
Application web : `/pti-supervision`, `CentrePti.jsx`, `ptiClient.js`.
Application mobile : SOS, état de protection, `ptiCriticalQueue.js`.
Documentation : `docs/LOT7-PTI.md`, `docs/LOT7-ESSAIS.md`, ce rapport.
CI : syntaxe `ptiEngine`, `ptiCriticalQueue`, `routes/pti`.

## 4. Corrections préalables

Vérifiées sur le code et les tests PostgreSQL isolés, sans essai physique :

- Worker autonome, reprise, idempotence, concurrence : **testés** au lot 6, conservés
- Escalades, astreintes, notifications, permissions, isolation, audits atomiques, routes génériques, contraintes SQL : **testés**
- Arrêt GPS hors service, révocation des sessions mobiles : **conservés**
- Couverture des postes : un agent non affecté ou non qualifié ne couvre plus le poste : **corrigé et testé**
- Traitements pouvant retarder une alerte : rapports PDF et GPS ordinaires isolés de la file critique `pti_critical_jobs`
- Nettoyage de charge lot 6 : les alertes opérationnelles créées pendant la détection sont désormais supprimées avant la société de test

## 5. Architecture PTI

**Implémenté.** Un seul moteur `ptiService` / `ptiEngine`. Ancien stockage JSON inventorié. Écriture générique d’alerte PTI refusée. Pont lot 6 conservé : chaîne de secours réelle toujours désactivée. `ptiBridge` : `operational: false`, `certified: false`.

## 6. Modèles relationnels

**Implémenté.** `PtiPolicy`, `PtiProtectionSession`, `PtiDeviceState`, `PtiAlert`, `PtiAlertEvent`, `PtiPreAlert`, `PtiAcknowledgement`, `PtiEscalation`, `PtiIntervention`, `PtiCheckIn`, `PtiDelivery`, `PtiTestSession`, plus `PtiCriticalJob` et `PtiLatencySample`.

## 7. Contraintes PostgreSQL

**Implémenté et testé.** Unicité `(company_id, client_event_id)`, une session de protection active par agent, clés d’idempotence de file, clés étrangères société et clés composites agent/site/poste/session/alerte. Migration additive. Aucun `prisma db push`.

## 8. Politiques PTI

**Implémenté et testé.** Héritage société / agence / site / poste. Politique contradictoire refusée. Seuils techniques configurables, jamais présentés comme réglementaires. Une couche inférieure ne peut pas affaiblir une protection déjà activée sans `override`.

## 9. Sessions de protection

**Implémenté et testé.** Protection dégradée si capteurs indisponibles. « Protection active » non affichée si les conditions manquent. Fin de service : alertes de détresse conservées.

## 10. SOS manuel

**Implémenté et testé.** Sans GPS, hors périmètre, session expirée. Rejeu idempotent. Usurpation refusée. Pas de pré-alerte. Confirmation serveur exigée avant « alerte reçue ». Identité liée à l’utilisateur authentifié.

## 11. Détection de chute

**Implémenté, expérimental, non validé.** Accéléromètre / gyroscope côté moteur d’évaluation. Faux positifs et faux négatifs documentés. Aucune chute réelle.

## 12. Immobilité

**Implémenté, expérimental.** Immobilité du téléphone ≠ détresse de la personne. Politique de poste fixe prévue.

## 13. Verticalité

**Implémenté, expérimental.** Orientation du téléphone ≠ position corporelle.

## 14. Contrôle périodique

**Implémenté et testé.** Échéances persistées côté serveur. Absence de réponse → alerte. Un timer JavaScript mobile n’est pas suffisant.

## 15. Pré-alertes

**Implémenté et testé.** Annulation tierce refusée. SOS volontaire sans pré-alerte. Transmission automatique après délai. Restrictions téléphone verrouillé / arrière-plan documentées, **NON TESTÉ** physiquement.

## 16. Machine d’états

**Implémenté et testé.** États locaux et serveur distincts. Acquittement ≠ résolution. Acquittement sans prise en charge n’arrête pas l’escalade. Reprise de mouvement ne clôture pas. Une alerte transmise n’est pas supprimée silencieusement.

## 17. Transmission hors connexion

**Implémenté et testé** côté file locale. Pas d’expiration silencieuse à 24 h. Une file locale ne protège pas sans réseau. « Alerte reçue » uniquement après confirmation serveur.

## 18. Localisation

**Implémenté et testé.** Position récente, ancienne, incertaine, inconnue. Absence de GPS ne bloque pas le SOS. Pas de surveillance permanente hors service.

## 19. Notifications

**Implémenté et testé.** Interne, e-mail fictif, APNs/FCM bloqués sans certificats, SMS préparé sans envoi. Demande ≠ acceptation ≠ livraison ≠ lecture ≠ acquittement humain. Aucun destinataire réel. Aucun appel aux services publics.

## 20. Astreintes

**Implémenté.** Réutilise `OnCallSchedule`. Absence de destinataire : alerte technique visible et critique.

## 21. Escalades

**Implémenté et testé.** Délais configurables. Escalade même après acquittement si la prise en charge n’est pas effective. Traitement des alertes PTI dues ordonné par `receivedAt`.

## 22. Centre de supervision

**Implémenté et vérifié dans le navigateur.** `/pti-supervision` : protections, détresses, techniques, appareils. Bandeau MODE TEST. Détresse visuellement distincte. Acquittement puis prise en charge exercés localement.

## 23. Traitement humain

**Implémenté et testé.** Acquitter, contact, prise en charge, intervention, escalade, mise en sécurité, clôture avec motif. Historique conservé. Clôture superviseur d’une alerte critique sans prise en charge refusée.

## 24. Rapports d’intervention

**Implémenté et testé.** PDF avec chronologie. Portail client non alimenté automatiquement.

## 25. Disponibilité serveur

**Préparé.** `/health/pti` distingue la file critique. Cette route n’est pas une surveillance opérationnelle. Points uniques de défaillance documentés : API, PostgreSQL, worker, fournisseur de notifications, réseau mobile. Aucun taux de disponibilité annoncé.

## 26. Mode test

**Implémenté.** Alertes et destinataires fictifs `@lot7.test`. Envoi réel bloqué. Production interdite comme environnement de test PTI.

## 27. Application mobile

**Implémenté et vérifié dans le navigateur.** Interface agent : état réel, SOS, file critique, absence d’état rassurant si inconnu. Protection demandée affichée `protection_degradee`. Essais physiques **NON TESTÉ**.

## 28. Tests de concurrence

**Testé.** Deux workers, `SKIP LOCKED` sur la file critique. Reprise d’un job bloqué.

## 29. Tests interentreprises

**Testé.** Un administrateur B ne lit pas les alertes de A. Route générique `Alerte` PTI refusée.

## 30. Mesures de latence

Mesures serveur locales isolées, 20 décembre 2026, base `phoenix_lot7_from_lot6`. Ce ne sont pas des délais réels de secours.

| Palier | Réception | Création | File | Première notification | Traitement d’escalade |
| --- | --- | --- | --- | --- | --- |
| 100 agents | 55 ms | 21 ms | 41 ms | 59 ms | 10 ms |
| 1 000 agents | 43 ms | 16 ms | 36 ms | 49 ms | 8 ms |
| 5 000 agents | 73 ms | 10 ms | 65 ms | 111 ms | 8 ms |
| 10 000 agents | 232 ms | 17 ms | 220 ms | 237 ms | 8 ms |

Le traitement d’escalade est mesuré après un délai de politique simulé de 120 s. Ce délai de politique n’est pas un temps de secours.

Mesures CI du commit `0053086` (sans temps d’escalade) : 100 agents 66 / 33 / 48 / 74 ms ; 1 000 : 64 / 16 / 53 / 71 ; 5 000 : 145 / 11 / 135 / 155 ; 10 000 : 294 / 29 / 285 / 301.

Mesures CI du HEAD `c9ce3e8`, run pull request : 100 agents 56 / 14 / 30 / 49 / 8 ms ; 1 000 : 49 / 11 / 42 / 56 / 9 ; 5 000 : 99 / 34 / 93 / 105 / 8 ; 10 000 : 195 / 10 / 181 / 199 / 9.

## 31. Résultats de charge

**Testé** localement : alerte PTI pendant 100 / 1 000 / 5 000 / 10 000 agents suivis, génération de rapports, redémarrage de file, panne simulée du canal de notification PTI, escalade sous charge.
1 440 000 positions/jour : **préparé, non stocké**. Capacité commerciale **non démontrée**.

## 32. Résultats exacts des suites

Exécution locale isolée du 20 décembre 2026 sur `phoenix_lot7_from_lot6` après le commit `9a63574` :

- Backend : 192/192
- Frontend : 44/44, build Vite réussi
- Mobile : 6/6, build Vite réussi
- Lot 7 PTI : 9/9
- Charge lot 7 : 5/5

## 33. Résultats CI

Le workflow `.github/workflows/ci-test.yml` est indépendant du déploiement OVH. Il n’utilise aucun secret de production. Base CI : `phoenix_ci`.

Commit de code `0053086c7b170e1d7c5b28e6f141cf00fbf1480f`, exécutions réelles réussies le 20 décembre 2026 vers 20:26–20:28 (heure de Paris) :

- run pull request `50669506281`, job `156350094944` : migrations 0 à 9, backend 192/192, frontend 44/44, mobile-agent 6/6, builds frontend et mobile succès ;
- run push `50669498979`, job `156350070881` : mêmes résultats.

HEAD `c9ce3e8c1e15311732258bc34049c527dc4a1552`, exécutions réelles réussies le 20 décembre 2026 vers 20:36–20:38 (heure de Paris) :

- run pull request `50670542633`, job `156353355074` : migrations 0 à 9, backend 192/192, frontend 44/44, mobile-agent 6/6, builds frontend et mobile succès ;
- run push `50670537849`, job `156353339581` : mêmes résultats.

La CI de test du lot 7 est validée sur ce HEAD. Cette validation n’autorise aucun déploiement et ne valide pas un dispositif de protection des personnes.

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
- Escalade PTI traitée par lots de 200 alertes, plus anciennes d’abord

## 37. Risques résiduels

- Recette physique non exécutée
- Chaîne humaine de secours non validée
- AIPD non réalisée
- Durées de conservation à déterminer
- Disponibilité non mesurée
- Faux positifs / faux négatifs des capteurs
- Aucune certification
- Le DATI ne remplace pas l’organisation des secours ni les autres mesures de prévention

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
