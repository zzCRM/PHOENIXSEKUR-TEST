# Rapport de fin de lot 1 — fondation relationnelle et permissions

Date : 19 décembre 2026.
Ce rapport n’autorise aucun déploiement.

## 1. Branche et commit de départ

- Branche de travail : `cursor/lot1-fondation-relationnelle-0ef1`
- Départ : `e113564fbf989e3a1d7c489bee115444234d6bfc` sur `cursor/lot0-securisation-0ef1`
- `origin/main` vérifié avant et après : `6ff3e3cae494278d138acb0ff01129d980737711`
- PR 12, PR 13 et PR 6 non fusionnées
- Aucun push sur `main`

## 2. Commit final

Le commit de code du lot est `f9f809ee38c8177cdab7d23bce306e17a68b84e5`. Le commit final de la branche est le HEAD publié de `cursor/lot1-fondation-relationnelle-0ef1`, y compris cette mise à jour du rapport.

## 3. Fichiers modifiés

Modifiés :

- `backend/prisma/schema.prisma`
- `backend/src/lib/access.js`
- `backend/src/lib/access.test.js`
- `backend/src/lib/integrity.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/lib/localDbGuard.test.js`
- `backend/src/routes/entities.js`
- `base44-export/src/components/main-courante/MainCouranteTable.jsx`
- `base44-export/src/pages/MainCourantePage.jsx`
- `shared/rolePermissions.js`

Créés :

- `backend/prisma/migrations/2_lot1_relational/migration.sql`
- `backend/scripts/lot1-historical-recovery.js`
- `backend/src/lib/auditEvent.js`
- `backend/src/lib/historicalRecovery.js`
- `backend/src/lib/policyResolve.js`
- `backend/src/lib/policyResolve.test.js`
- `backend/src/lot1.constraints.test.js`
- `backend/src/lot1.http.test.js`
- `backend/src/lot1.recovery.test.js`
- `docs/LOT1-FONDATION.md`
- `docs/LOT1-RAPPORT.md`

## 4. Modèles Prisma existants conservés

Toutes les tables d’authentification et les tables JSON du lot 0 sont conservées, y compris `AuditLog` et `StoredFile`. Les écrans existants restent branchés sur ces tables.

Ajouts seulement : unicité `(company_id, id)` sur `Agent`, `Client`, `Mission` et `Site`, et relation `Site.posts`.

## 5. Nouveaux modèles et justification

| Modèle | Justification |
| --- | --- |
| `Company` | Identifiant stable de société pour les clés composites |
| `Agency` | Préparer le rattachement agence sans reconstruire les écrans |
| `ServiceContract` | Contrat de prestation distinct du JSON `contrats` |
| `SecurityPost` | Poste de sécurité rattaché à un site de la même société |
| `Qualification` / `AgentQualification` | Habilitations par société |
| `Vacation` / `VacationAssignment` | Période, effectif, plusieurs agents |
| `SitePolicy` / `PostPolicy` | Paramètres hérités, le poste primant sur le site |
| `ServiceSession` / `ServicePause` / `ServiceProof` / `ServiceCorrection` | Fondation du futur moteur de prise de service, sans l’implémenter |
| `AuditEvent` | Journal commun immuable |
| `HistoricalIssue` | Quarantaine des données ambiguës |

État : **implémenté** comme fondation. **Non réalisé** : moteur complet de prise de service, nouvelles interfaces commerciales, bascule des écrans vers ces tables.

## 6. Diagramme des relations

```
Company
  └── Agency
        └── ServiceContract ── Client
              └── Site
                    ├── SitePolicy
                    └── SecurityPost
                          ├── PostPolicy
                          └── Vacation
                                └── VacationAssignment ── Agent
Agent
  ├── AgentQualification ── Qualification
  └── ServiceSession
        ├── ServicePause
        ├── ServiceProof
        └── ServiceCorrection
```

## 7. Contraintes PostgreSQL

Implémentées et vérifiées sur PostgreSQL local :

- unicité `(company_id, id)` sur les tables servant de cible composite ;
- clés étrangères composites empêchant un poste, un contrat, une vacation, une affectation, une session, une pause, une preuve ou une politique de traverser deux sociétés ;
- une vacation doit viser le poste du site indiqué ;
- période de vacation strictement positive et effectif au moins égal à 1 ;
- index unique partiel : un seul service `open` par agent et société ;
- index unique partiel : une seule pause ouverte par session ;
- trigger interdisant `UPDATE` et `DELETE` sur `audit_events`.

`prisma migrate diff` après migration n’est pas vide : le schéma Prisma ne déclare pas toutes les clés étrangères SQL supplémentaires. Un `prisma db push` supprimerait ces garanties. Il reste interdit.

## 8. Matrice réelle des permissions

Voir `docs/LOT1-FONDATION.md`. Contrôles serveur :

- agent ou superviseur sans fiche : listes métier vides, écriture refusée ;
- lecture d’une autre société : refus ;
- client : site non autorisé refusé ;
- lecture de main courante sans droit d’écriture implicite ;
- GPS superviseur sans `gps.consulter` : liste vide ;
- superadmin : lecture sensible journalisée ; si le journal échoue, la lecture n’est pas renvoyée.

Les droits par agence et par poste sont **préparés**, pas encore appliqués aux écrans JSON.

## 9. Stratégie de source de vérité

Les tables JSON restent la source de vérité des écrans actuels. Les tables relationnelles sont la fondation. Aucune double écriture indépendante n’a été branchée.

## 10. Stratégie de reprise historique

Script idempotent local. Identifiants conservés. Sociétés observées créées sans nom inventé. Sociétés manquantes, agents absents, services ouverts, doublons `client_event_id`, sites ou agents non résolus, corrections orphelines : quarantaine. Aucune attribution arbitraire. Aucune suppression.

Rejeu local sur `phoenix_lot1` : 6 lignes scannées, 0 quarantaine restante après les tests, 0 société attribuée, 0 agent attribué, 0 suppression. Second passage identique.

Aucune reprise de production.

## 11. Compatibilité avec les écrans existants

Vérifié en local sur `http://127.0.0.1:5173` avec un compte admin de test :

- connexion et tableau de bord ;
- Sites, Clients, Planning, Agents, Missions ;
- Main courante : l’événement original reste visible après correction ; le bouton de suppression est remplacé par `Corriger`.

Les API d’entités existantes restent en place. Adaptation compatible : la correction demande un motif.

## 12. Tests exécutés et résultats exacts

Bases : `localhost:5432/phoenix_lot1` et `localhost:5432/phoenix_lot1_from_lot0`. Destination vérifiée avant migration et tests.

Migration depuis une base vide `phoenix_lot1` : `0_baseline`, `1_stored_files`, `2_lot1_relational`.

Migration depuis l’état du lot 0 sur `phoenix_lot1_from_lot0` : `0_baseline` et `1_stored_files` déjà présents, puis `2_lot1_relational`.

Lot 0 :

```
node --test src/lib/runtimeConfig.test.js src/lib/localDbGuard.test.js src/lib/fileAccess.test.js src/startupJwt.test.js src/routes/files.http.test.js
tests 20
pass 20
fail 0
```

Tests backend déjà présents, avec les ajouts de droits du lot 1 :

```
node --test src/lib/access.test.js src/lib/ptiService.test.js src/lib/rondeExecution.test.js src/lib/pointeaux.test.js src/lib/pointeauxMigration.test.js src/lib/ptiRules.test.js src/lib/mainCouranteReport.test.js src/routes/entities.integrity.test.js
tests 61
pass 61
fail 0
```

Tous les tests `src/lib/*.test.js` :

```
tests 65
pass 65
fail 0
```

Lot 1 :

```
node --test src/lot1.constraints.test.js src/lot1.http.test.js src/lot1.recovery.test.js src/lib/policyResolve.test.js
tests 17
pass 17
fail 0
```

Frontend :

```
node --test src/lib/*.test.js
tests 42
pass 42
fail 0
```

## 13. Tests de concurrence

Sur PostgreSQL réel, deux créations lancées ensemble :

- deux services `open` pour le même agent : une création acceptée, une refusée, un seul service ouvert restant ;
- deux pauses ouvertes pour la même session : une création acceptée, une refusée, une seule pause ouverte restante.

## 14. Tests interentreprises

- admin B ne lit pas les sites de A ;
- agent A ne lit pas un site de la société B ;
- un poste ne peut pas référencer le site d’une autre société ;
- une vacation ne peut pas rattacher un poste à un autre site ;
- une affectation vers un agent inexistant est refusée par l’API et par PostgreSQL.

## 15. Risques résiduels

Registre conservé du lot 0, sans intervention en production :

- `JWT_SECRET` réel de production non vérifié ;
- inventaire des fichiers historiques non réalisé en production ;
- compatibilité de la baseline avec le schéma réel de production ;
- déploiement automatique lors d’une fusion sur `main` ;
- cohérence temporelle entre sauvegarde PostgreSQL et sauvegarde des fichiers ;
- risque de perte des nouvelles données lors d’une restauration ancienne ;
- scripts historiques de démarrage dangereux s’ils sont relancés manuellement.

Risques propres au lot 1 :

- les tables JSON restent sans clé étrangère vers `companies`, pour ne pas casser les écrans existants ;
- un `prisma db push` supprimerait les clés étrangères SQL supplémentaires ;
- les droits par agence et par poste ne sont pas encore appliqués aux écrans actuels ;
- un superviseur titulaire de `collaborateurs.consulter` peut encore lire une fiche agent ; la prépaie et le GPS restent soumis à des droits distincts ;
- la politique RGPD de conservation n’est pas encore décidée ;
- les données historiques ambiguës de production n’ont pas été reprises.

## 16. Régressions constatées

Aucune régression dans les tests existants. Les 42 tests frontend passent.

Changement volontaire : une ligne de main courante ne se modifie plus et ne se supprime plus. Une correction crée une nouvelle ligne.

## 17. Décision motivée

**GO local** pour le lot 1 : la fondation relationnelle, les contraintes PostgreSQL, les permissions serveur, la protection append-only de la main courante, l’audit immuable et la reprise historique locale ont été implémentés et testés.

**NO GO déploiement.** Aucun GO local n’autorise un déploiement, une fusion, une migration de production, ni le démarrage du lot 2.

Le développement s’arrête ici, en attente d’une autorisation explicite.
