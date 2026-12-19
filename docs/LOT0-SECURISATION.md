# Lot 0 — sécurisation (préparation, sans déploiement)

Ce document décrit ce qui est préparé. Il n’autorise aucun déploiement.

## JWT

En production, le serveur refuse de démarrer si `JWT_SECRET` est absent, trop court, ou égal à un secret de développement.

Conséquence d’un changement de secret : toutes les sessions existantes deviennent invalides. Les utilisateurs doivent se reconnecter. Ce lot ne change pas le secret de production.

## Fichiers

`/uploads` n’est plus servi en statique. Chaque lecture exige une connexion, une société identifiée et un droit.

Un fichier historique sans propriétaire identifié n’est pas rattaché et n’est pas servi.

Les URL déjà enregistrées (`/uploads/nom`) restent acceptées si une seule société est trouvée dans les fiches.

## Sauvegarde et restauration

Local uniquement :

```bash
DATABASE_URL=postgresql://phoenix:phoenix@localhost:5432/phoenix_lot0 bash scripts/lot0-backup.sh
RESTORE_DATABASE_URL=postgresql://phoenix:phoenix@localhost:5432/phoenix_lot0_restore bash scripts/lot0-restore-isolated.sh tmp/lot0-backup-...
```

Ne jamais restaurer sur la production pendant ce lot.

## Migrations

Les migrations Prisma sont dans `backend/prisma/migrations` :

- `0_baseline` : schéma actuel de `main`
- `1_stored_files` : table `stored_files`

En production future :

1. Sauvegarder.
2. Marquer la baseline comme déjà appliquée si le schéma existe déjà (`prisma migrate resolve --applied 0_baseline`).
3. `prisma migrate deploy` pour appliquer `1_stored_files`.
4. Ne plus lancer `prisma db push`.

Un `migrate deploy` sur une base déjà créée par `db push`, sans cette baseline, échoue avec `P3005`.

Les trois scripts de démarrage (`seed-admin`, `fix-company-admin-roles`, `migrate-platform-isolation`) peuvent modifier des comptes. En production préparée, ils ne tournent plus tout seuls.

## Déploiement futur

Le workflow actuel déploie `main` tout seul. Ce lot ne le déclenche pas.

Avant un déploiement autorisé plus tard :

1. Vérifier `JWT_SECRET` sans l’afficher.
2. Sauvegarder base et fichiers.
3. Inventorier les fichiers.
4. Appliquer les migrations contrôlées.
5. Vérifier `/health`.
6. Vérifier qu’un fichier d’une autre société est refusé.

En cas d’échec : arrêter, restaurer la sauvegarde sur un environnement isolé d’abord, puis seulement après autorisation.

## Retour arrière

Un retour arrière de code ne suffit pas si une migration a été appliquée. Il faut la sauvegarde prise avant la migration. Ce lot n’applique aucune migration de production.
