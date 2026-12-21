# Convention de nommage des migrations Prisma

Les dossiers de migration sont appliqués dans l’ordre lexicographique.

Les lots 0 à 7 utilisent `0_baseline` … `9_lot7_pti`.
Le lot 8 a d’abord utilisé `10_lot8_exploitation`, qui se plaçait avant `2_lot1_relational` (`1` < `2`).
Le dossier déjà appliqué a été renommé en `a10_lot8_exploitation`.

Convention pour les lots suivants :

- préfixe `a` puis le numéro de lot sur deux chiffres ;
- exemple lot 9 : `a11_lot9_planning_rh` ;
- exemple lot 10 : `a12_lot10_…`.

Ne pas renommer une migration déjà appliquée, sauf correction d’ordre déjà exigée et documentée comme pour `a10_lot8_exploitation`.
