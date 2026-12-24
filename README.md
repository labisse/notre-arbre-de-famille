# Notre arbre de famille

[![Tests](https://github.com/labisse/notre-arbre-de-famille/actions/workflows/tests.yml/badge.svg)](https://github.com/labisse/notre-arbre-de-famille/actions/workflows/tests.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-blue.svg)

**Reconstituez votre arbre généalogique avec Claude, en gardant le dernier mot.** Claude cherche, lit les
actes et propose. Vous comparez avec le document, puis vous acceptez ou refusez. Votre famille consulte le
résultat sur une page simple, lisible à tout âge.

![L'arbre d'une famille fictive, avec la fiche de la personne choisie](docs/images/arbre.png)

> Les personnes visibles dans ce dépôt sont **fictives**. Vos données restent dans le dossier `donnees/` de
> votre ordinateur, que Git ignore.

## Démarrer en deux minutes

Il faut [Python 3.11 ou plus récent](https://www.python.org/downloads/), rien d'autre.

```bash
git clone https://github.com/labisse/notre-arbre-de-famille.git
cd notre-arbre-de-famille
```

**Pour essayer avec la famille fictive**, puis ouvrir http://127.0.0.1:8766 :

```bash
python3 scripts/creer_demo.py
ARBRE_BASE=donnees/demo.sqlite ARBRE_PORT=8766 python3 serveur.py
```

**Pour commencer votre arbre :**

```bash
python3 serveur.py
```

- http://127.0.0.1:8765/gestion#/depart : saisir vous, vos parents et vos grands-parents sur un seul écran
- http://127.0.0.1:8765/gestion : compléter, valider, exporter
- http://127.0.0.1:8765 : la vue de la famille, pour consulter et raconter un souvenir

Sous Windows, utilisez `python` au lieu de `python3`, dans WSL ou Git Bash pour les commandes ci-dessus.

## Chercher avec Claude : deux modes

| | Avec Claude Code | Avec l'API Claude |
|---|---|---|
| Pour qui | La recherche complète, en conversation | Une recherche ponctuelle ou un script |
| Il faut | L'app Claude ou le terminal, avec accès à Claude Code | Une clé d'API, facturée à l'usage |
| Chercher sur le web | Oui | Oui |
| Lire un acte dont vous avez l'image | Oui | Oui |
| Parcourir les visionneuses d'archives | Oui, avec un navigateur | Non |
| Importer un tableau ou un arbre de famille | Oui | Non |
| Guide | [Mode Claude Code](docs/mode-claude-code.md) | [Mode API](docs/mode-api.md) |

**Avec Claude Code**, ouvrez le dossier dans l'onglet Code de l'app (ou lancez `claude` dans le terminal),
puis tapez :

```text
/demarrer
/rechercher les parents manquants côté paternel
```

**Avec l'API**, dans le terminal :

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-api.txt
export ANTHROPIC_API_KEY="votre-clé"
python3 -m arbre.cli frontiere       # donne les numéros des ancêtres à chercher
python3 -m arbre.cli chercher 12     # cherche à partir de la personne n° 12
```

Dans les deux cas, les trouvailles arrivent dans `/gestion`, écran « À valider » :

![L'écran « À valider » : un souvenir et une proposition de recherche](docs/images/validation.png)

## Comment ça marche

1. **La frontière** liste les ancêtres sans parents connus, puis ceux qui ne sont pas vérifiés.
2. **Claude cherche** et rédige une proposition : la personne, le document, le passage cité mot à mot.
3. **Vous décidez.** Aucune commande de recherche n'écrit dans l'arbre.
4. **L'arbre avance**, et la boucle reprend.

Chaque fiche porte l'un de ces quatre statuts, toujours visible :

| Statut | Signification |
|---|---|
| Vérifié sur les registres | Lu sur un acte d'époque ; refusé par l'application sans acte joint |
| Connu par la famille | Mémoire ou papiers de famille |
| D'après un arbre en ligne | Repris d'un autre généalogiste, à revérifier |
| À compléter | Il manque des informations |

## Ce que fait l'application

- **Arbre simple**, affiché à l'ouverture : une personne, ses parents, ses grands-parents, son conjoint et ses enfants,
  toujours dans la largeur de l'écran. Un appui sur quelqu'un avance d'un pas.
- **Arbre complet** : toutes les générations demandées, à faire défiler. Taille réglable et bouton « Tout voir ».
- **Familles** : les branches des quatre grands-parents, puis tous les noms de A à Z
  ([aperçu](docs/images/familles.png)).
- **Carte de France** : un rond par commune, plus grand si la famille y est nombreuse. Les communes disparues sont placées
  dans celle d'aujourd'hui. Un nom porté par plusieurs communes n'est pas deviné : précisez le département, « Saint-Aubin
  (Jura) ». Aucun lieu n'est envoyé à un service de cartes ([aperçu](docs/images/carte.png)).
- **Éventail des ancêtres** : toutes les générations d'un coup d'œil, une couleur par grand-parent. Plus une case est
  loin du centre, plus la naissance est ancienne ; les cases pâles restent à vérifier. En dessous, une frise des
  naissances connues ([aperçu](docs/images/eventail.png)).
- **Impression sur plusieurs feuilles** : l'arbre est découpé en feuilles A4 numérotées, à assembler. Trois
  tailles, nombre de feuilles annoncé et aperçu avant d'imprimer.
- **Fiches en phrases simples** : la vie, la famille, les documents et leur image, les souvenirs, le lien de
  parenté et le chemin qui relie la personne au point de départ.
- **Saisie manuelle** : dates partielles ou approximatives (« 1948 », « vers 1920 »). Un parent relié par erreur se retire
  sans effacer sa fiche.
- **Fichier des décès de l'INSEE** (depuis 1970), interrogé depuis une fiche par le service public matchID.
- **Souvenirs** : la famille raconte ou signale une erreur ; un souvenir s'affiche après relecture.
- **Export GEDCOM** vers Geneanet, Heredis, Gramps, etc.
- **Historique** des écritures, et sauvegarde automatique avant un import.
- **Mise en ligne facultative**, protégée par deux mots de passe : [guide](docs/deploiement.md).

## Règles du jeu

- **Les sites qui interdisent les robots ne sont pas parcourus** : Geneanet, Filae, Ancestry, MyHeritage,
  FamilySearch. Vous les consultez vous-même et saisissez ce que vous y trouvez.
- **Les personnes vivantes sont protégées.** Le mode API refuse d'envoyer leurs données. Claude Code a pour
  consigne de ne chercher ni adresse, ni coordonnées, ni réseaux sociaux.
- **Une IA se trompe**, surtout sur l'écriture ancienne et les homonymes. Comparez toujours avec le document.

## Documentation

| Guide | Contenu |
|---|---|
| [Mode Claude Code](docs/mode-claude-code.md) | Ouvrir le projet, les quatre commandes, une séance type |
| [Mode API](docs/mode-api.md) | Clé, commandes, ce qui est envoyé, coût, erreurs |
| [Protocole de recherche](docs/protocole-recherche.md) | Sources, méthode, format des propositions |
| [Architecture](docs/architecture.md) | Fichiers, base de données, chemin d'une proposition |
| [API HTTP locale](docs/api-http.md) | Les routes JSON du serveur |
| [Mise en ligne](docs/deploiement.md) | Fly.io ou Docker, mots de passe, sauvegardes |

## Limites connues

- Pas encore d'import GEDCOM, de photos de famille ni de bouton « annuler » (l'historique existe en base).
- Une personne mariée plusieurs fois : ses enfants s'affichent sous le premier couple. Sa fiche, elle, est exacte.
- Impression contrôlée dans un PDF de Chrome ; pas encore essayée avec Safari ni sur une vraie imprimante.
- La carte s'arrête à la France métropolitaine ; les lieux à l'étranger et outre-mer sont listés à côté.
- Interface en français, pensée pour les archives françaises.
- Développé et testé sous macOS et Linux ; pas encore testé sous Windows.

## Contribuer

Les idées et corrections sont bienvenues : voir [CONTRIBUTING.md](CONTRIBUTING.md). **Ne publiez jamais de
vraies données familiales** dans une issue ou une pull request. Pour une faille, voir [SECURITY.md](SECURITY.md).

Projet indépendant, sans lien avec Anthropic ni avec les sites cités. Programme sous licence [MIT](LICENSE) ; données de la carte sous
licence ODbL, d'après data.gouv.fr, l'IGN, OpenStreetMap et l'INSEE ([détails](web/carte/LICENCE.md)).
