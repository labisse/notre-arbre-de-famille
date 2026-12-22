"""Saisie groupée du point de départ : soi, ses parents et ses quatre grands-parents.

Tout est enregistré dans une seule transaction : une erreur sur une personne
n'en laisse aucune à moitié saisie.
"""

import sqlite3
from typing import Any

from . import stockage
from .validation import ErreurValidation

# Place -> (place de l'enfant, rôle auprès de cet enfant, libellé pour les messages).
# L'ordre compte : un parent est toujours traité avant ses propres parents.
PLACES: dict[str, tuple[str | None, str | None, str]] = {
    "moi": (None, None, "Point de départ"),
    "pere": ("moi", "pere", "Père"),
    "mere": ("moi", "mere", "Mère"),
    "pere_pere": ("pere", "pere", "Grand-père paternel"),
    "pere_mere": ("pere", "mere", "Grand-mère paternelle"),
    "mere_pere": ("mere", "pere", "Grand-père maternel"),
    "mere_mere": ("mere", "mere", "Grand-mère maternelle"),
}


def occupants(conn: sqlite3.Connection) -> dict[str, dict[str, Any] | None]:
    """Qui occupe déjà chaque place, en partant du point de départ de l'arbre."""
    racine_id = stockage.lire_racine(conn)
    places: dict[str, dict[str, Any] | None] = {
        "moi": stockage.lire_personne(conn, racine_id) if racine_id is not None else None
    }
    for place, (place_enfant, role, _) in PLACES.items():
        if place_enfant is None:
            continue
        enfant = places[place_enfant]
        parent_id = enfant[f"{role}_id"] if enfant else None
        places[place] = stockage.lire_personne(conn, parent_id) if parent_id is not None else None
    return places


def _creer(
    conn: sqlite3.Connection, place: str, fiche: object, places: dict[str, dict[str, Any] | None]
) -> dict[str, Any]:
    place_enfant, role, libelle = PLACES[place]
    if places[place] is not None:
        raise ErreurValidation(f"{libelle} : cette personne est déjà dans l'arbre.", f"{place}.prenoms")
    if isinstance(fiche, dict):
        fiche = {"statut": "famille", **fiche}  # ce que l'on saisit ici vient de la mémoire de la famille
    if place_enfant is None or role is None:
        personne = stockage.creer_personne(conn, fiche)
        stockage.definir_racine(conn, personne["id"])
        return personne
    enfant = places[place_enfant]
    if enfant is None:
        libelle_enfant = PLACES[place_enfant][2].lower()
        raise ErreurValidation(f"{libelle} : renseignez d'abord la personne « {libelle_enfant} ».", f"{place_enfant}.prenoms")
    return stockage.ajouter_proche(conn, enfant["id"], role, fiche)


def saisir(conn: sqlite3.Connection, donnees: object) -> dict[str, Any]:
    """Crée d'un coup les personnes fournies et les relie entre elles."""
    if not isinstance(donnees, dict):
        raise ErreurValidation("Remplissez au moins une personne.")
    inconnues = set(donnees) - set(PLACES)
    if inconnues:
        raise ErreurValidation(f"Places inconnues : {', '.join(sorted(map(str, inconnues)))}.")
    places = occupants(conn)
    creees: list[dict[str, Any]] = []
    for place in PLACES:
        if donnees.get(place) is None:
            continue
        try:
            personne = _creer(conn, place, donnees[place], places)
        except ErreurValidation as erreur:
            libelle = PLACES[place][2]
            message = erreur.message if erreur.message.startswith(libelle) else f"{libelle} : {erreur.message}"
            champ = erreur.champ if erreur.champ and "." in erreur.champ else f"{place}.{erreur.champ or 'prenoms'}"
            raise ErreurValidation(message, champ) from erreur
        places = {**places, place: personne}
        creees.append(personne)
    if not creees:
        raise ErreurValidation("Remplissez au moins une personne.")
    return {"racine_id": stockage.lire_racine(conn), "creees": creees}
