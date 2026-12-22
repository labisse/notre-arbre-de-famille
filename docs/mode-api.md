# Mode API

Pour lancer une recherche depuis le terminal ou un script, avec une clé de l'API Claude. Le résultat est le
même qu'avec Claude Code : des propositions à valider dans `/gestion`.

## Installer

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-api.txt
```

Créez une clé sur la [console Claude](https://platform.claude.com), puis copiez le modèle de réglages :

```bash
cp .env.example .env
```

Collez votre clé dans `.env` (ce fichier est ignoré par Git), puis chargez-le :

```bash
set -a && . ./.env && set +a
```

## Chercher sur le web

```bash
python3 -m arbre.cli frontiere
```

Repérez le champ `id` de la personne à étudier, par exemple 12 :

```bash
python3 -m arbre.cli chercher 12
```

Claude cherche ses parents et ce qui manque à sa fiche. Le statut « vérifié » est toujours refusé ici : un
résultat web n'est pas un acte lu.

## Lire un acte

Vous avez trouvé un acte et enregistré la page en JPEG :

```bash
python3 -m arbre.cli lire-acte 12 page.jpg --lien "https://…" --reference "Cote, vue 34"
```

Le lien ou la référence est obligatoire. Claude transcrit l'acte, contrôle qu'il s'agit de la bonne personne,
puis propose. L'image est rangée à côté de la proposition, pour que vous compariez.

Recadrez sur l'acte plutôt que d'envoyer la double page : la lecture est meilleure. Limite : 7 Mo.

## Ce qui est envoyé à l'API

- La fiche de la personne choisie, sans ses notes ni les souvenirs.
- Celles de ses parents, conjoints et enfants, **sauf les personnes peut-être vivantes**.
- Les documents déjà joints à sa fiche : titre, lien, référence, transcription.
- L'image, pour `lire-acte`.

Une personne est considérée comme peut-être vivante si aucune date de décès n'est connue et si sa naissance
est inconnue ou remonte à cent ans ou moins. La commande refuse alors de partir. Relisez tout de même les
documents joints à la fiche : ils sont envoyés tels quels, et peuvent citer quelqu'un d'autre.

## Garde-fous vérifiés par le code

| Risque | Contrôle dans [`arbre/assistant.py`](../arbre/assistant.py) |
|---|---|
| Écrire dans l'arbre | Le seul outil fourni à Claude dépose une proposition, sur la personne choisie |
| Lien inventé | L'adresse doit figurer dans les résultats de recherche ; pour un acte, c'est celle que vous donnez |
| « Vérifié » à tort | Refusé sans image de l'acte ; une page web n'est jamais enregistrée comme un acte |
| Fiche déjà vérifiée | Un résultat web ne peut pas la modifier |
| Personne peut-être vivante | Ni envoyée, ni acceptée dans une proposition |
| Site interdit aux robots | Exclu de la recherche (`blocked_domains`) |
| Dépense sans fin | 8 recherches web, 12 échanges et 16 000 jetons par réponse au maximum |

## Coût et modèle

Chaque commande affiche sa consommation. Les jetons et les recherches web sont facturés par Anthropic : voir
les [tarifs](https://platform.claude.com/docs/en/about-claude/pricing). Fixez une limite de dépense dans la
console.

Le modèle par défaut est `claude-opus-5-6`. Pour en changer :

```bash
export ARBRE_MODELE_CLAUDE="claude-sonnet-5-6"
```

## Utiliser depuis Python

```python
from pathlib import Path

from arbre import assistant
from arbre.stockage import Depot

depot = Depot(Path("donnees/arbre.sqlite"))
bilan = assistant.chercher(assistant.creer_client(), depot, personne_id=12)
print(bilan.texte, bilan.propositions)
```

## Erreurs fréquentes

| Message | Que faire |
|---|---|
| « Installez d'abord le client de l'API » | Activez `.venv`, puis `pip install -r requirements-api.txt` |
| « L'API Claude a renvoyé une erreur : … » | Clé absente ou fausse, crédit épuisé, réseau, ou recherche web désactivée dans la console |
| « Cette personne est peut-être vivante » | Complétez sa date de décès ou de naissance dans `/gestion` |
| « Claude s'est arrêté avant la fin » | Relancez ; les propositions déjà déposées sont conservées |
