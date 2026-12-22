---
name: demarrer
description: Première utilisation du projet. Vérifie l'installation, lance l'application et guide la saisie du point de départ de l'arbre.
disable-model-invocation: true
---

Accompagne une personne qui ouvre ce projet pour la première fois. Elle n'est pas forcément
développeuse : phrases courtes, pas de jargon.

1. Vérifie que `python3 --version` donne au moins 3.11. Sinon, indique https://www.python.org/downloads/.
2. Demande si elle veut essayer avec la **famille fictive** ou commencer **son arbre**.
   - Famille fictive : `python3 scripts/creer_demo.py`, puis la configuration `arbre-demo` (port 8766).
   - Son arbre : la configuration `arbre` (port 8765). Hors de l'app, `python3 serveur.py`.
3. Pour son arbre, ouvre `/gestion#/depart` : elle y saisit elle-même sa famille proche. Ne saisis rien à
   sa place dans la base.
4. Explique les deux adresses : `/` pour consulter, `/gestion` pour compléter et valider.
5. Termine par la suite possible : `/rechercher`, `/lire-acte`, `/importer-document`.
