"""Import d'un lot familial : un document de famille transcrit en JSON.

Le lot décrit des personnes (repérées par une clé) et des familles (père, mère,
enfants). Tout est enregistré dans la transaction de l'appelant : une erreur
n'en laisse rien dans l'arbre. Les fiches déjà saisies ne sont jamais réécrites,
seulement reliées. Format détaillé dans `docs/protocole-recherche.md`.
"""

import sqlite3
from typing import Any

from . import stockage
from .dates import annee
from .validation import CHAMPS_PERSONNE, ErreurValidation

ORIGINE = "import"
_ROLES = {"pere": "un autre père", "mere": "une autre mère"}


def _liste(contenu: dict[str, Any], nom: str) -> list[Any]:
    valeur = contenu.get(nom, [])
    if not isinstance(valeur, list):
        raise ErreurValidation(f"Lot : « {nom} » doit être une liste.")
    return valeur


def _cles(valeur: object, nom: str) -> list[str]:
    """Une liste de clés (texte), ou une erreur lisible."""
    if not isinstance(valeur, list) or not all(isinstance(cle, str) for cle in valeur):
        raise ErreurValidation(f"Lot : « {nom} » doit être une liste de clés.")
    return valeur


def _nom(personne: dict[str, Any]) -> str:
    return f"{personne['prenoms']} {personne['nom']}".strip() or f"fiche n° {personne['id']}"


Empreinte = tuple[str, str, str | None]


def _empreinte(personne: dict[str, Any], avec_date: bool = True) -> Empreinte:
    """Ce qui fait reconnaître une même personne : prénoms, nom et, si on la connaît, date de naissance."""
    date = personne.get("naissance_date") if avec_date else None
    return (str(personne["prenoms"]).casefold(), str(personne["nom"]).casefold(), date)


def _deja_connues(conn: sqlite3.Connection) -> set[Empreinte]:
    """Les personnes de l'arbre avant l'import, avec et sans leur date : une fiche du lot sans date
    de naissance est refusée dès qu'un homonyme existe déjà (lot importé deux fois, par exemple)."""
    personnes = stockage.lire_arbre(conn)["personnes"]
    return {_empreinte(p) for p in personnes} | {_empreinte(p, avec_date=False) for p in personnes}


def _reprendre(conn: sqlite3.Connection, fiche: dict[str, Any]) -> dict[str, Any]:
    """Une fiche déjà dans l'arbre, désignée par son numéro et contrôlée par son nom et son année."""
    attendu = fiche.get("attendu")
    if not isinstance(attendu, dict) or "nom" not in attendu:
        raise ErreurValidation(f"Lot : la fiche « {fiche['cle']} » doit préciser « attendu » (nom, année de naissance).")
    if type(fiche["id"]) is not int or not 0 < fiche["id"] < 2**62:
        raise ErreurValidation(f"Lot : la fiche « {fiche['cle']} » doit donner un numéro de fiche entier.")
    personne = stockage.lire_personne(conn, fiche["id"])
    meme_nom = personne["nom"].casefold() == str(attendu["nom"]).casefold()
    if not meme_nom or annee(personne["naissance_date"]) != attendu.get("annee"):
        raise ErreurValidation(f"Lot : la fiche n° {fiche['id']} ({_nom(personne)}) ne correspond pas à « {fiche['cle']} ».")
    return personne


def _creer(
    conn: sqlite3.Connection, fiche: dict[str, Any], sources: dict[str, Any], connues: set[Empreinte]
) -> dict[str, Any]:
    champs = {"statut": "famille", **{champ: fiche[champ] for champ in CHAMPS_PERSONNE if champ in fiche}}
    inconnus = set(fiche) - set(CHAMPS_PERSONNE) - {"cle", "sources"}
    if inconnus:
        raise ErreurValidation(f"Lot : champs inconnus pour « {fiche['cle']} » : {', '.join(sorted(inconnus))}.")
    noms_sources = _cles(fiche.get("sources", []), f"sources de {fiche['cle']}")
    absentes = [nom for nom in noms_sources if nom not in sources]
    if absentes:
        raise ErreurValidation(f"Lot : source inconnue pour « {fiche['cle']} » : {', '.join(map(str, absentes))}.")
    try:
        personne = stockage.creer_personne(conn, champs, ORIGINE, [sources[nom] for nom in noms_sources])
    except ErreurValidation as erreur:
        raise ErreurValidation(f"{fiche.get('prenoms', '')} {fiche.get('nom', '')} ({fiche['cle']}) : {erreur.message}") from erreur
    empreinte = _empreinte(personne)
    if empreinte in connues:
        raise ErreurValidation(f"{_nom(personne)} ({fiche['cle']}) est déjà dans l'arbre : lot refusé.")
    if personne["naissance_date"]:  # deux homonymes sans date peuvent coexister dans un même lot
        connues.add(empreinte)
    return personne


def _personnes(conn: sqlite3.Connection, contenu: dict[str, Any]) -> tuple[dict[str, dict[str, Any]], int]:
    """Reprend ou crée chaque personne du lot. Renvoie les fiches par clé et le nombre de créations."""
    sources = contenu.get("sources", {})
    if not isinstance(sources, dict):
        raise ErreurValidation("Lot : « sources » doit être un objet.")
    connues = _deja_connues(conn)
    par_cle: dict[str, dict[str, Any]] = {}
    creees = 0
    for fiche in _liste(contenu, "personnes"):
        if not isinstance(fiche, dict) or not isinstance(fiche.get("cle"), str):
            raise ErreurValidation("Lot : chaque personne doit avoir une « cle ».")
        if fiche["cle"] in par_cle:
            raise ErreurValidation(f"Lot : la clé « {fiche['cle']} » est utilisée deux fois.")
        if "id" in fiche:
            par_cle[fiche["cle"]] = _reprendre(conn, fiche)
        else:
            par_cle[fiche["cle"]] = _creer(conn, fiche, sources, connues)
            creees += 1
    return par_cle, creees


def _unir(conn: sqlite3.Connection, pere: dict[str, Any], mere: dict[str, Any], union: object) -> int:
    try:
        stockage.creer_union(conn, pere["id"], mere["id"], union)
    except ErreurValidation as erreur:
        if erreur.champ == "lien":  # déjà unis : rien à refaire
            return 0
        raise ErreurValidation(f"Union {_nom(pere)} - {_nom(mere)} : {erreur.message}") from erreur
    return 1


def _relier(conn: sqlite3.Connection, enfant: dict[str, Any], role: str, parent: dict[str, Any]) -> int:
    actuel = stockage.lire_personne(conn, enfant["id"])[f"{role}_id"]
    if actuel == parent["id"]:
        return 0
    if actuel is not None:
        raise ErreurValidation(f"{_nom(enfant)} a déjà {_ROLES[role]} dans l'arbre : lot refusé.")
    try:
        stockage.lier_parent(conn, enfant["id"], role, parent["id"], ORIGINE)
    except ErreurValidation as erreur:
        raise ErreurValidation(f"{_nom(parent)}, {role} de {_nom(enfant)} : {erreur.message}") from erreur
    return 1


def _famille(conn: sqlite3.Connection, famille: object, par_cle: dict[str, dict[str, Any]]) -> tuple[int, int]:
    """Enregistre une famille. Renvoie (unions créées, liens de parenté créés)."""
    if not isinstance(famille, dict):
        raise ErreurValidation("Lot : chaque famille doit être un objet.")
    enfants = _cles(famille.get("enfants", []), "enfants")
    cles = _cles([famille[role] for role in _ROLES if famille.get(role)], "père et mère") + enfants
    absentes = [cle for cle in cles if cle not in par_cle]
    if absentes:
        raise ErreurValidation(f"Lot : clé inconnue dans une famille : {', '.join(map(str, absentes))}.")
    parents = {role: par_cle[famille[role]] for role in _ROLES if famille.get(role)}
    if not parents:
        raise ErreurValidation("Lot : une famille doit avoir un père ou une mère.")
    if len(parents) == 2 and parents["pere"]["id"] == parents["mere"]["id"]:
        raise ErreurValidation(f"Lot : {_nom(parents['pere'])} ne peut pas être à la fois le père et la mère.")
    unions = _unir(conn, parents["pere"], parents["mere"], famille.get("union")) if len(parents) == 2 else 0
    liens = sum(_relier(conn, par_cle[cle], role, parent) for cle in enfants for role, parent in parents.items())
    return unions, liens


def importer(conn: sqlite3.Connection, contenu: object) -> dict[str, Any]:
    """Enregistre le lot. Lève `ErreurValidation` au premier problème, sans rien garder."""
    if not isinstance(contenu, dict):
        raise ErreurValidation("Lot : un objet avec « personnes » et « familles » est attendu.")
    par_cle, creees = _personnes(conn, contenu)
    if not par_cle:
        raise ErreurValidation("Lot : aucune personne à importer.")
    unions = liens = 0
    for famille in _liste(contenu, "familles"):
        nouvelles_unions, nouveaux_liens = _famille(conn, famille, par_cle)
        unions, liens = unions + nouvelles_unions, liens + nouveaux_liens
    return {
        "creees": creees,
        "reprises": len(par_cle) - creees,
        "unions": unions,
        "liens": liens,
        "fiches": {cle: personne["id"] for cle, personne in par_cle.items()},
    }
