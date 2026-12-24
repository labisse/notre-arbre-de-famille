# Journal des versions

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ; versions selon
[SemVer](https://semver.org/lang/fr/).

## [1.3.1] - 2026-12-24

- Sur une fiche, en gestion : bouton pour retirer le lien avec le père ou la mère, après confirmation. Les deux fiches
  restent dans l'arbre et le lien peut être refait.

## [1.3.0] - 2026-12-24

- Arbre simple, affiché à l'ouverture : une personne et ses proches, toujours dans la largeur de l'écran. L'arbre d'avant
  reste disponible avec le bouton « Arbre complet ».
- Page « Familles » : les branches des quatre grands-parents, puis tous les noms de A à Z.
- Carte de France des communes de naissance et de décès, servie par l'application, sans service extérieur.
- Sur chaque fiche, le chemin qui relie la personne au point de départ.
- Recherche : les débuts de mots passent en premier, et un bouton montre tous les résultats.
- Changer la taille de l'arbre complet garde à l'écran la partie que l'on regardait.

## [1.2.0] - 2026-12-24

- Éventail des ancêtres : une couleur par grand-parent, la distance au centre suit l'année de naissance, les cases
  pâles restent à vérifier. Un appui montre la personne et le chemin qui y mène ; on peut recentrer sur un ancêtre.
- Frise des naissances connues, par quart de siècle.
- Barre de navigation plus compacte sur les écrans moyens.

## [1.1.0] - 2026-12-22

- Impression de l'arbre sur plusieurs feuilles A4 à assembler : trois tailles, tout l'arbre ou seulement les
  générations affichées, repères de feuilles et aperçu avant d'imprimer.

## [1.0.0] - 2026-12-22

Première version publique.

- Application : arbre interactif, fiches, saisie, écran « À valider », souvenirs, export GEDCOM.
- Recherche avec Claude Code : protocole, règles et quatre commandes.
- Recherche avec l'API Claude : `chercher` et `lire-acte`.
- Mise en ligne facultative, protégée par deux mots de passe.
- Démonstration avec une famille fictive.
