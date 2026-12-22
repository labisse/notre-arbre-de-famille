"""Dates partielles : « AAAA », « AAAA-MM » ou « AAAA-MM-JJ »."""

import re
from datetime import date

_MOTIF = re.compile(r"^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$", re.ASCII)


def normaliser_date(valeur: object) -> str | None:
    """Valide une date partielle. Vide -> None. Lève ValueError sinon."""
    if valeur is None:
        return None
    texte = str(valeur).strip()
    if not texte:
        return None
    trouve = _MOTIF.match(texte)
    if not trouve:
        raise ValueError("La date doit être une année, un mois ou un jour précis (AAAA, AAAA-MM, AAAA-MM-JJ).")
    annee = int(trouve[1])
    mois = int(trouve[2]) if trouve[2] else None
    jour = int(trouve[3]) if trouve[3] else None
    if not 1000 <= annee <= date.today().year:
        raise ValueError(f"L'année {annee} n'est pas plausible.")
    if mois is not None and not 1 <= mois <= 12:
        raise ValueError(f"Le mois {mois} n'existe pas.")
    if jour is not None:
        try:
            date(annee, mois, jour)
        except ValueError as erreur:
            raise ValueError(f"Le jour {jour} n'existe pas pour ce mois.") from erreur
    return texte


def annee(valeur: str | None) -> int | None:
    """Année d'une date partielle déjà normalisée, ou None."""
    return int(valeur[:4]) if valeur else None


def est_avant(premiere: str | None, seconde: str | None) -> bool:
    """Vrai si `premiere` est strictement antérieure à `seconde`,

    en ne comparant que la précision commune aux deux dates.
    """
    if not premiere or not seconde:
        return False
    longueur = min(len(premiere), len(seconde))
    return premiere[:longueur] < seconde[:longueur]


def depuis_compact(valeur: str | None) -> str | None:
    """« AAAAMMJJ » (format matchID, parties inconnues à 00) -> date partielle."""
    texte = (valeur or "").strip()
    if not re.fullmatch(r"\d{8}", texte):
        return None
    annee_, mois, jour = texte[:4], texte[4:6], texte[6:8]
    if mois == "00":
        return annee_
    if jour == "00":
        return f"{annee_}-{mois}"
    return f"{annee_}-{mois}-{jour}"


def en_clair(valeur: str | None) -> str:
    """« 1925-01-28 » -> « 28/01/1925 » ; « 1925 » -> « 1925 » ; vide -> « date inconnue »."""
    if not valeur:
        return "date inconnue"
    return "/".join(reversed(valeur.split("-")))
