# Sécurité

## Signaler une faille

N'ouvrez pas d'issue publique. Utilisez **Security > Report a vulnerability** sur la page du dépôt :
https://github.com/labisse/notre-arbre-de-famille/security/advisories/new

Décrivez le problème et comment le reproduire, avec la famille fictive. Seule la branche `main` est
maintenue, par une personne, sur son temps libre.

## Ce que le projet protège

- **En local** : le serveur n'écoute que sur 127.0.0.1, sans mot de passe. Il refuse les hôtes et origines
  inconnus. Ne l'exposez pas tel quel sur un réseau.
- **En ligne** : deux mots de passe, session signée, nombre d'essais limité, pages exclues des moteurs de
  recherche.
- **Mode API** : la clé se lit dans l'environnement ; les données de personnes peut-être vivantes ne partent pas.

## Limites à connaître

- Les mots de passe en ligne peuvent être courts (4 caractères) : choisissez-les longs.
- Hors de Fly.io, l'en-tête `Fly-Client-IP` doit être neutralisé : voir [docs/deploiement.md](docs/deploiement.md).
- La base SQLite n'est pas chiffrée : protégez votre ordinateur et vos sauvegardes.

## Une clé ou une donnée publiée par erreur

Révoquez d'abord la clé dans la [console Claude](https://platform.claude.com). La supprimer dans une nouvelle
version du fichier ne suffit pas : elle reste dans l'historique.
