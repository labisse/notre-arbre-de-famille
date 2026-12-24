# Données de la carte de France

Les deux fichiers de ce dossier ne sont pas couverts par la licence MIT du programme. Ils sont produits par
[`scripts/preparer_carte.py`](../../scripts/preparer_carte.py) à partir de données publiques, et ne contiennent
aucune donnée familiale.

| Fichier | Contenu | Sources |
|---|---|---|
| `france.json` | Contours simplifiés des départements | [Contours administratifs](https://www.data.gouv.fr/datasets/contours-administratifs/) de data.gouv.fr, d'après l'IGN (Admin Express) et OpenStreetMap |
| `communes.json` | Position et ancien nom des communes, population des villes | [API Découpage administratif](https://geo.api.gouv.fr/decoupage-administratif), qui s'appuie sur ces contours ; [Code officiel géographique](https://www.insee.fr/fr/information/2560452) de l'INSEE |

Ces deux fichiers sont diffusés sous licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), comme les
contours dont ils dérivent. Si vous les réutilisez, gardez cette mention et la même licence pour les fichiers que vous
en tirez. Données récupérées en décembre 2026.

Les données de l'INSEE sont publiées sous Licence Ouverte 2.0 (Source : Insee).
