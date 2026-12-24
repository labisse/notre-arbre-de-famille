"""Prépare la carte de France à partir de trois fichiers publics.

    python3 scripts/preparer_carte.py DOSSIER

DOSSIER contient :
- departements.geojson : https://etalab-datasets.geo.data.gouv.fr/contours-administratifs/latest/geojson/departements-1000m.geojson
- communes.json : https://geo.api.gouv.fr/communes?fields=nom,centre,codeDepartement,population&format=json&geometry=centre
- mvt.csv : « Événements survenus aux communes depuis 1943 », INSEE, Code officiel géographique

Résultat dans web/carte/ : france.json (contours) et communes.json (positions, anciennes communes comprises).
Licences : contours et centres des communes sous ODbL 1.0 (contours administratifs de data.gouv.fr, d'après l'IGN et
OpenStreetMap) ; mouvements de communes de l'INSEE sous Licence Ouverte 2.0. Voir web/carte/LICENCE.md.
Tout est servi par l'application : aucun lieu de la famille ne part vers un service de cartes.
"""

from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path

# Une commune en détache une autre : le nom de la première n'est pas l'ancien nom de la seconde.
CREATIONS = {"20", "21"}

SORTIE = Path(__file__).resolve().parent.parent / "web" / "carte"
VILLE = 10_000  # en dessous, le nombre d'habitants ne sert pas à départager des homonymes : on l'omet
LARGEUR = 1000  # unités de la carte ; la hauteur en découle
RAYON_TERRE_KM = 6371.0
LON_0, LAT_0, LAT_1, LAT_2 = (math.radians(degres) for degres in (3.0, 46.5, 44.0, 49.0))  # comme Lambert-93
_N = math.log(math.cos(LAT_1) / math.cos(LAT_2)) / math.log(
    math.tan(math.pi / 4 + LAT_2 / 2) / math.tan(math.pi / 4 + LAT_1 / 2)
)
_F = math.cos(LAT_1) * math.tan(math.pi / 4 + LAT_1 / 2) ** _N / _N


def _rho(latitude: float) -> float:
    return RAYON_TERRE_KM * _F / math.tan(math.pi / 4 + latitude / 2) ** _N


def projeter(longitude: float, latitude: float) -> tuple[float, float]:
    """Degrés -> kilomètres, dans la projection conique utilisée pour les cartes de France."""
    angle = _N * (math.radians(longitude) - LON_0)
    rho = _rho(math.radians(latitude))
    return rho * math.sin(angle), rho * math.cos(angle) - _rho(LAT_0)


def _metropole(code: str) -> bool:
    return not code.startswith(("97", "98"))


def _anneaux(geometrie: dict) -> list[list[tuple[float, float]]]:
    polygones = geometrie["coordinates"] if geometrie["type"] == "MultiPolygon" else [geometrie["coordinates"]]
    return [[projeter(*point[:2]) for point in anneau] for polygone in polygones for anneau in polygone]


def _mouvements(chemin: Path) -> list[tuple[str, str, str]]:
    """Changements de nom et fusions, du plus ancien au plus récent : (ancien nom, code avant, code après)."""
    with chemin.open(encoding="utf-8-sig", newline="") as fichier:
        lignes = [
            ligne
            for ligne in csv.DictReader(fichier)
            if ligne["TYPECOM_AV"] == ligne["TYPECOM_AP"] == "COM"
            and not (ligne["MOD"] in CREATIONS and ligne["COM_AV"] != ligne["COM_AP"])
            and (ligne["COM_AV"] != ligne["COM_AP"] or ligne["LIBELLE_AV"] != ligne["LIBELLE_AP"])
        ]
    return [(ligne["LIBELLE_AV"], ligne["COM_AV"], ligne["COM_AP"]) for ligne in sorted(lignes, key=lambda l: l["DATE_EFF"])]


def _commune_actuelle(code: str, actuelles: dict[str, dict], suites: dict[str, str]) -> dict | None:
    vus: set[str] = set()
    while code not in actuelles and code in suites and code not in vus:
        vus.add(code)
        code = suites[code]
    return actuelles.get(code)


def preparer(dossier: Path) -> tuple[dict, list[list]]:
    departements = [
        (d["properties"]["code"], d["properties"]["nom"], _anneaux(d["geometry"]))
        for d in json.loads((dossier / "departements.geojson").read_text())["features"]
        if _metropole(d["properties"]["code"])
    ]
    points = [point for _, _, anneaux in departements for anneau in anneaux for point in anneau]
    gauche, droite = min(x for x, _ in points), max(x for x, _ in points)
    haut, bas = min(y for _, y in points), max(y for _, y in points)
    echelle = LARGEUR / (droite - gauche)

    def placer(x: float, y: float) -> tuple[float, float]:
        return round((x - gauche) * echelle, 1), round((y - haut) * echelle, 1)

    def tracer(anneau: list[tuple[float, float]]) -> str:
        return "M" + "L".join(f"{x:g} {y:g}" for x, y in (placer(*point) for point in anneau)) + "Z"

    france = {
        "largeur": LARGEUR,
        "hauteur": math.ceil((bas - haut) * echelle),
        "departements": [
            {"code": code, "nom": nom, "trace": "".join(tracer(anneau) for anneau in anneaux)}
            for code, nom, anneaux in sorted(departements)
        ],
    }

    actuelles = {
        commune["code"]: commune
        for commune in json.loads((dossier / "communes.json").read_text())
        if commune.get("centre") and _metropole(commune.get("codeDepartement", "97"))
    }

    def ligne(commune: dict) -> list:
        x, y = placer(*projeter(*commune["centre"]["coordinates"]))
        habitants = commune.get("population") or 0
        return [commune["nom"], commune["codeDepartement"], x, y, *([habitants] if habitants >= VILLE else [])]

    mouvements = _mouvements(dossier / "mvt.csv")
    suites = {avant: apres for _, avant, apres in mouvements if avant != apres}
    anciennes: dict[tuple[str, str], list] = {}
    for nom, avant, apres in mouvements:
        commune = _commune_actuelle(apres, actuelles, suites)
        if commune and commune["nom"] != nom:
            anciennes[(nom, commune["code"])] = [nom, *ligne(commune)[1:4], 0, commune["nom"]]
    return france, [ligne(c) for c in actuelles.values()] + list(anciennes.values())


def principal() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    france, communes = preparer(Path(sys.argv[1]))
    SORTIE.mkdir(exist_ok=True)
    for nom, contenu in (("france.json", france), ("communes.json", communes)):
        (SORTIE / nom).write_text(json.dumps(contenu, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(france['departements'])} départements, {len(communes)} noms de communes, hauteur {france['hauteur']}")


if __name__ == "__main__":
    principal()
