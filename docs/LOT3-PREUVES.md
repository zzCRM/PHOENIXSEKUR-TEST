# Lot 3 — moteur de preuves de présence

Ce document ne constitue pas une autorisation de déploiement.

## Autorité

`clockingService` reste l’autorité métier unique. Les preuves sont vérifiées par des services dédiés, puis consommées dans la même transaction que la session.

## Politiques

Une politique se configure par site, puis par poste. Le poste peut durcir une règle. Il ne peut pas affaiblir une exigence obligatoire du site sans autorisation explicite.

Contrôles distincts :

- prise de service ;
- fin de service.

Une politique invalide bloque la prise. Chaque session conserve la version appliquée.

## GPS

Les distances utilisent Haversine. Le moteur distingue intérieur, extérieur, limite, incertaine, obsolète, indisponible et indices d’incohérence.

En blocage strict, une incertitude qui chevauche la limite n’est pas confirmée.

Une coordonnée navigateur n’est pas une preuve infalsifiable.

## NFC, QR, photo

- la saisie manuelle d’un identifiant NFC n’est pas un scan ;
- un identifiant NFC statique ou un nonce ne garantit pas une lecture physique ;
- un QR fixe peut être photographié ; un QR dynamique peut être relayé pendant sa validité ;
- une empreinte SHA-256 détecte la réutilisation exacte d’un fichier, pas une photo retouchée ;
- les métadonnées EXIF ne sont pas une preuve ;
- aucune biométrie n’est utilisée.

## Challenge

Lorsque la politique exige une preuve, le serveur émet un challenge lié à la société, l’utilisateur, l’agent, le site, le poste, la vacation, l’opération et la version de politique. Le challenge est consommé de façon atomique.

Une répétition avec la même clé d’idempotence restitue le résultat existant.

## Suivi et hors connexion

Le suivi GPS n’est collecté que pendant un service autorisé. Pendant une pause, il est suspendu sauf politique contraire. Une position capturée pendant le service peut être transmise après clôture si l’heure de capture appartient à la fenêtre du service.

Une demande hors connexion n’est jamais un service confirmé.

## Limites

Les tests de ce lot sont simulés. Aucune lecture NFC physique, aucun GPS réel et aucun téléphone n’ont été utilisés.
