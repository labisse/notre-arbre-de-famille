---
name: importer-document
description: Transcrit un document de famille fourni par l'utilisateur (tableau, arbre dessiné, livret) en lot JSON et l'importe après essai à blanc.
argument-hint: "[fichier]"
disable-model-invocation: true
---

Document : $ARGUMENTS

Réservé aux documents que l'utilisateur fournit et demande d'ajouter. Jamais pour un résultat de recherche.

1. Lis `docs/protocole-recherche.md`, section 7. Range l'original dans `donnees/documents/`.
2. Transcris seulement ce que le document montre, dans `donnees/lots/`. Un lien ambigu reste hors du lot et
   tu le signales.
3. Essai à blanc : `python3 -m arbre.cli importer lot.json`. Montre le bilan et la liste des doutes.
4. Attends un accord clair, puis relance avec `--appliquer`. Donne le chemin de la sauvegarde créée.
