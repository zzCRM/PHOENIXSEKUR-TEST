# Rapport de fin de lot 0 — sécurisation

Date : 19 décembre 2026.
Ce rapport ne constitue pas une autorisation de déploiement.

## 1. Branche de travail

`cursor/lot0-securisation-0ef1`

## 2. Commit de départ

`6ff3e3cae494278d138acb0ff01129d980737711` (`origin/main`)

## 3. Commit final

Le commit de code du lot est `f4ae936891d8f7d74feb6168f534c3f1929f84fa`. Le commit final de la branche est le HEAD publié de `cursor/lot0-securisation-0ef1`, y compris cette mise à jour du rapport.

## 4. Fichiers créés et modifiés

Modifiés :

- `backend/docker-entrypoint.sh`
- `backend/prisma/schema.prisma`
- `backend/src/index.js`
- `backend/src/lib/upload.js`
- `backend/src/middleware/auth.js`
- `backend/src/routes/files.js`
- `docker-compose.prod.yml`

Créés :

- `backend/prisma/migrations/migration_lock.toml`
- `backend/prisma/migrations/0_baseline/migration.sql`
- `backend/prisma/migrations/1_stored_files/migration.sql`
- `backend/scripts/assert-local-db.js`
- `backend/scripts/inventory-uploads.js`
- `backend/src/lib/fileAccess.js`
- `backend/src/lib/fileAccess.test.js`
- `backend/src/lib/localDbGuard.js`
- `backend/src/lib/localDbGuard.test.js`
- `backend/src/lib/runtimeConfig.js`
- `backend/src/lib/runtimeConfig.test.js`
- `backend/src/routes/files.http.test.js`
- `backend/src/startupJwt.test.js`
- `docs/ADDENDUM-V2.1.md`
- `docs/LOT0-SECURISATION.md`
- `docs/LOT0-RAPPORT.md`
- `scripts/deploy-controlled.prepared.sh`
- `scripts/lot0-backup.sh`
- `scripts/lot0-migrate-local.sh`
- `scripts/lot0-restore-isolated.sh`

## 5. Corrections réalisées

- `JWT_SECRET` obligatoire et robuste lorsque l’exécution est reconnue comme production (`NODE_ENV`, `PHOENIX_ENV`, ou domaine `phoenixsekur.com`).
- Refus des secrets de développement en production.
- `/uploads` n’est plus servi en fichiers statiques. Chaque lecture contrôle la session, la société et les droits métier.
- Les nouveaux dépôts sont rangés par société et enregistrés dans `stored_files`.
- Un fichier historique sans propriétaire unique n’est pas rattaché et n’est pas servi.
- Les chemins et noms de fichiers sont contrôlés.
- Baseline Prisma préparée, plus une migration `stored_files`.
- En production préparée, l’entrypoint utilise `prisma migrate deploy` et n’exécute plus `db push`.
- Les trois scripts de démarrage ne tournent plus automatiquement en production préparée.
- Scripts locaux de sauvegarde, restauration isolée, inventaire et migration, avec refus des bases non locales.

## 6. Tests exécutés et résultats exacts

Base utilisée pour les essais Prisma et HTTP : `localhost:5432/phoenix_lot0`, vérifiée avant chaque commande.

Lot 0 :

```
node --test src/lib/runtimeConfig.test.js src/lib/localDbGuard.test.js src/lib/fileAccess.test.js src/startupJwt.test.js src/routes/files.http.test.js
tests 20
pass 20
fail 0
```

Tests backend déjà présents :

```
node --test src/lib/access.test.js src/lib/ptiService.test.js src/lib/rondeExecution.test.js src/lib/pointeaux.test.js src/lib/pointeauxMigration.test.js src/lib/ptiRules.test.js src/lib/mainCouranteReport.test.js src/routes/entities.integrity.test.js
tests 58
pass 58
fail 0
```

Tests frontend déjà présents :

```
node --test src/lib/*.test.js
tests 42
pass 42
fail 0
```

Démarrage local en mode production avec un secret de test robuste :

- `GET /health` → HTTP 200, `{"status":"ok","service":"phoenixsekur-api","version":"1.1.0"}`
- `GET /uploads/co-lot0-a/preuve.txt` sans session → HTTP 401

Démarrage local en mode production sans `JWT_SECRET` :

- code de sortie 1
- erreur `JWT_SECRET absent`

## 7. Tests interentreprises

Exécutés localement, HTTP réel sur un serveur de test :

- dépôt société A, lecture admin A → 200
- lecture admin B du fichier A → 403
- lecture agent A d’un fichier déposé par l’admin A, sans droit métier → 403
- URL historique `/uploads/legacy-….jpg` référencée par un document de A : admin A → 200, admin B → 403
- fichier orphelin sans référence → 403
- URL sans session → 401
- traversée `../` et `%2e%2e` → refus 400, 403 ou 404
- agent A ne lit pas un document RH ciblé vers un autre agent → 403 ; admin A → 200

## 8. Tests de restauration

Sauvegarde locale de `phoenix_lot0` + fichiers, puis restauration uniquement vers `phoenix_lot0_restore`.

Vérifié :

- `sha256sum -c` OK pour `db.dump` et `uploads.tar.gz`
- `users` : 1 / 1
- `stored_files` : 1 / 1
- marqueur `lot0-user-a` présent après restauration
- fichier `co-lot0-a/preuve.txt` : même SHA-256 avant et après
- fichier `orphan-lot0.txt` : même SHA-256 avant et après

Refus vérifiés :

- sauvegarde vers le nom `phoenixsekur` → arrêt
- sauvegarde vers un hôte distant → arrêt
- restauration vers `phoenix_lot0` → arrêt
- restauration vers `phoenixsekur` → arrêt

Aucune restauration n’a été faite sur la production.

## 9. Résultats des essais de migration locale

Chemin base vide `phoenix_lot0` :

- `0_baseline` appliquée
- `1_stored_files` appliquée
- `prisma migrate diff` → empty migration

Chemin base déjà peuplée, simulé sur `phoenix_lot0_restore` avec le schéma de `main` :

- `prisma migrate deploy` sans baseline → échec `P3005` (schéma non vide)
- `prisma migrate resolve --applied 0_baseline` → OK
- `prisma migrate deploy` → applique seulement `1_stored_files`
- `prisma migrate diff` → empty migration

Comparaison : le schéma déclaré de `main` plus `StoredFile` correspond à la base locale après ces migrations.

Aucune migration n’a été lancée sur la production. Aucun `prisma db push` de production.

## 10. Risques résiduels

- La robustesse réelle du `JWT_SECRET` de production n’a pas été lue. Si le secret actuel est absent ou trop faible, un déploiement futur empêchera le démarrage.
- Un changement de secret invalidera toutes les sessions. Ce lot ne change pas le secret de production.
- L’inventaire des fichiers de production n’a pas été fait. En local, 2 fichiers d’essai sans référence ont été classés `unowned`.
- Les fichiers historiques sans propriétaire unique deviendront inaccessibles tant qu’ils n’auront pas été identifiés. Aucun rattachement arbitraire n’a été fait.
- La production actuelle n’a pas `NODE_ENV=production` dans le compose en ligne. Le code préparé détecte aussi le domaine et le nom de base `phoenixsekur`.
- Les scripts `seed-admin.js`, `fix-company-admin-roles.js` et `migrate-platform-isolation.js` peuvent modifier des comptes. Ils restent dangereux s’ils sont relancés à la main.
- `prisma migrate deploy` sur une base déjà créée par `db push` échoue tant que `0_baseline` n’est pas marquée appliquée.
- Le workflow actuel déploie `main` tout seul. Cette branche n’a pas été fusionnée.
- La recherche de références historiques parcourt les fiches. Ce n’est pas un inventaire de production.

## 11. Régressions éventuelles

Aucune régression n’a été observée dans les 58 tests backend et 42 tests frontend déjà présents.

Changement de comportement volontaire : un fichier sans session, d’une autre société, ou sans propriétaire identifié n’est plus servi.

Les anciennes URL `/uploads/nom` restent lisibles seulement si une seule société est trouvée dans les fiches.

## 12. Procédure de déploiement future

Non exécutée. À n’appliquer qu’après autorisation explicite.

1. Vérifier que la destination n’est pas ambiguë.
2. Vérifier `JWT_SECRET` sans l’afficher : présent, hors liste de développement, au moins 32 caractères.
3. Sauvegarder PostgreSQL et les fichiers, puis vérifier la sauvegarde.
4. Inventorier les fichiers. Ne rattacher aucun fichier sans propriétaire unique.
5. Si la base a déjà le schéma de `main` : `prisma migrate resolve --applied 0_baseline`, puis `prisma migrate deploy`.
6. Ne plus lancer `prisma db push`.
7. Ne pas relancer les scripts correctifs sauf décision explicite.
8. Vérifier `/health`.
9. Vérifier qu’un fichier d’une autre société est refusé.
10. En cas d’échec : arrêter.

Le script `scripts/deploy-controlled.prepared.sh` refuse de s’exécuter. Le workflow de production n’a pas été déclenché.

## 13. Procédure de retour arrière

1. Arrêter le déploiement.
2. Restaurer d’abord la sauvegarde sur un environnement isolé et vérifier les comptes et les fichiers.
3. Un retour de code seul ne suffit pas si `1_stored_files` a été appliquée.
4. Ne restaurer la production qu’après une autorisation distincte.

Ce lot n’a restauré que `phoenix_lot0_restore`.

## 14. Addendum de conception V2.1

Voir `docs/ADDENDUM-V2.1.md`.

## 15. Décision motivée

**GO local** pour le lot 0 : les contrôles JWT, fichiers, sauvegarde, restauration isolée et migrations locales ont été exécutés et ont réussi.

**NO GO déploiement.** Aucun GO local n’autorise un déploiement, une fusion, ni une migration de production.

Le développement s’arrête ici, en attente d’une autorisation explicite.
