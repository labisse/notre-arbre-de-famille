# Architecture

Un serveur Python sans dépendance, une base SQLite, une interface en modules JavaScript natifs. Pas d'étape
de construction : on modifie un fichier, on recharge.

```mermaid
flowchart TB
    N["Navigateur<br/>/ et /gestion"] <--> S["serveur.py"]
    S --> R["arbre/api.py"]
    CC["Claude Code"] --> CLI["arbre/cli.py"]
    CLI --> AS["arbre/assistant.py"]
    AS <--> API["API Claude"]
    CLI -- dépose --> PR["arbre/propositions.py"]
    AS -- dépose --> PR
    R --> PR
    R --> ST["arbre/stockage.py"]
    PR -- "si accepté" --> ST
    ST --> DB[("donnees/arbre.sqlite")]
```

## Fichiers

```text
serveur.py               HTTP : sécurité des requêtes, fichiers statiques, passage à l'API
arbre/
  config.py              constantes et variables d'environnement
  dates.py               dates partielles (AAAA, AAAA-MM, AAAA-MM-JJ)
  validation.py          contrôle de toute donnée entrante
  stockage.py            schéma SQLite, personnes, unions, sources, historique, frontière
  propositions.py        dépôt, acceptation et refus des propositions
  souvenirs.py           messages de la famille
  depart.py              saisie groupée de la famille proche
  lot.py                 import d'un document de famille
  images.py              images d'actes, retrouvées par le lien de leur source
  matchid.py             fichier des décès de l'INSEE
  gedcom.py              export GEDCOM
  acces.py               mots de passe et sessions (version en ligne)
  api.py                 routes JSON, testables sans serveur
  assistant.py           mode API (client anthropic facultatif)
  cli.py                 ligne de commande
web/js/                  app.js relie les vues ; logique pure : format, parente, disposition,
                         disposition-simple, decoupage, eventail, familles, carte
web/styles/              tokens.css (couleurs, tailles), puis un fichier par écran ; papier.css : format A4 paysage
web/carte/               fond de carte et communes (licence à part), produits par scripts/preparer_carte.py
scripts/                 base de démonstration, mots de passe en ligne, préparation de la carte
tests/                   Python (unittest) et JavaScript (node --test)
donnees/                 vos données, ignorées par Git
```

## Base de données

| Table | Rôle |
|---|---|
| `personnes` | Une fiche par personne ; `pere_id` et `mere_id` relient les générations |
| `unions` | Couples, avec date et lieu |
| `sources` | Documents joints à une fiche |
| `propositions` | Trouvailles en attente, acceptées ou rejetées |
| `souvenirs` | Récits et signalements de la famille |
| `historique` | Trace des écritures, avant et après |
| `reglages` | Point de départ de l'arbre |

Le schéma est en tête de [`arbre/stockage.py`](../arbre/stockage.py) et se crée au premier lancement.

## Choix de conception

- **Un seul passage obligé.** Claude Code, l'API et le fichier des décès créent tous des propositions. Seul
  `propositions.accepter`, déclenché par un humain dans `/gestion`, les applique.
- **La preuve est contrôlée à l'écriture.** `stockage` refuse « vérifié » sans acte, d'où que vienne la demande.
- **Tout ou rien.** Chaque opération tient dans une transaction ; un lot en erreur ne laisse rien.
- **Pas de HTML injecté.** L'interface construit la page avec `h()` et des nœuds texte.
- **Local par défaut.** Le serveur n'écoute que sur 127.0.0.1 et refuse les hôtes et origines inconnus.
