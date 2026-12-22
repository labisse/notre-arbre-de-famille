"""Validation des données saisies (formulaires, propositions de l'IA)."""

from typing import Any
from urllib.parse import urlparse

from . import config
from .dates import annee, est_avant, normaliser_date


class ErreurValidation(ValueError):
    """Donnée refusée, avec un message lisible par l'utilisateur."""

    def __init__(self, message: str, champ: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.champ = champ


_LONGUEURS_PERSONNE = {
    "prenoms": 120,
    "nom": 120,
    "naissance_lieu": 160,
    "deces_lieu": 160,
    "profession": 160,
    "notes": 5000,
}
_DEFAUTS_PERSONNE: dict[str, Any] = {
    "prenoms": "",
    "nom": "",
    "sexe": "?",
    "naissance_date": None,
    "naissance_precision": "exacte",
    "naissance_lieu": "",
    "deces_date": None,
    "deces_precision": "exacte",
    "deces_lieu": "",
    "vivant": False,
    "profession": "",
    "notes": "",
    "statut": "a_completer",
}
CHAMPS_PERSONNE = tuple(_DEFAUTS_PERSONNE)


def _objet(donnees: object, nom: str) -> dict[str, Any]:
    if not isinstance(donnees, dict):
        raise ErreurValidation(f"{nom} : un objet est attendu.")
    return donnees


def _texte(valeur: object, champ: str, longueur_max: int) -> str:
    if valeur is None:
        return ""
    if not isinstance(valeur, str):
        raise ErreurValidation("Du texte est attendu.", champ)
    texte = valeur.strip()
    if len(texte) > longueur_max:
        raise ErreurValidation(f"Texte trop long ({longueur_max} caractères maximum).", champ)
    return texte


def _choix(valeur: object, champ: str, autorises: tuple[str, ...]) -> str:
    if valeur not in autorises:
        raise ErreurValidation(f"Valeur inconnue : {valeur!r}.", champ)
    return str(valeur)


def _date(valeur: object, champ: str) -> str | None:
    try:
        return normaliser_date(valeur)
    except ValueError as erreur:
        raise ErreurValidation(str(erreur), champ) from erreur


def valider_personne(donnees: object, partiel: bool = False) -> dict[str, Any]:
    """Nettoie les champs d'une personne.

    `partiel=True` : seuls les champs fournis sont renvoyés (modification).
    """
    brut = _objet(donnees, "Personne")
    inconnus = set(brut) - set(CHAMPS_PERSONNE)
    if inconnus:
        raise ErreurValidation(f"Champs inconnus : {', '.join(sorted(inconnus))}.")
    source = brut if partiel else {**_DEFAUTS_PERSONNE, **brut}
    propre: dict[str, Any] = {}
    for champ, valeur in source.items():
        if champ in _LONGUEURS_PERSONNE:
            propre[champ] = _texte(valeur, champ, _LONGUEURS_PERSONNE[champ])
        elif champ == "sexe":
            propre[champ] = _choix(valeur, champ, config.SEXES)
        elif champ == "statut":
            propre[champ] = _choix(valeur, champ, config.STATUTS_PREUVE)
        elif champ.endswith("_precision"):
            propre[champ] = _choix(valeur, champ, config.PRECISIONS)
        elif champ.endswith("_date"):
            propre[champ] = _date(valeur, champ)
        elif champ == "vivant":
            if not isinstance(valeur, bool):
                raise ErreurValidation("Oui ou non attendu.", champ)
            propre[champ] = valeur
    return propre


def verifier_coherence(personne: dict[str, Any]) -> None:
    """Contrôles croisés sur une personne complète."""
    if not personne["prenoms"] and not personne["nom"]:
        raise ErreurValidation("Indiquez au moins un prénom ou un nom.", "prenoms")
    naissance, deces = personne["naissance_date"], personne["deces_date"]
    if personne["vivant"] and deces:
        raise ErreurValidation("Une personne en vie ne peut pas avoir de date de décès.", "deces_date")
    if est_avant(deces, naissance):
        raise ErreurValidation("Le décès ne peut pas précéder la naissance.", "deces_date")
    annee_naissance = annee(naissance)
    if annee_naissance is not None and annee_naissance < config.ANNEE_MIN:
        raise ErreurValidation(
            f"Les personnes nées avant {config.ANNEE_MIN} sont écartées : trop peu fiables.",
            "naissance_date",
        )


def valider_source(donnees: object) -> dict[str, Any]:
    """Nettoie un document : type connu, titre obligatoire, lien http(s) sans identifiant."""
    brut = _objet(donnees, "Source")
    inconnus = set(brut) - {"type", "titre", "url", "reference", "transcription"}
    if inconnus:
        raise ErreurValidation(f"Champs inconnus : {', '.join(sorted(inconnus))}.")
    propre = {
        "type": _choix(brut.get("type", "autre"), "type", config.TYPES_SOURCE),
        "titre": _texte(brut.get("titre"), "titre", 200),
        "url": _texte(brut.get("url"), "url", 1000),
        "reference": _texte(brut.get("reference"), "reference", 300),
        "transcription": _texte(brut.get("transcription"), "transcription", 5000),
    }
    if not propre["titre"]:
        raise ErreurValidation("Donnez un titre à la source (par exemple « Acte de mariage, 1862 »).", "titre")
    if propre["url"]:
        analyse = urlparse(propre["url"])
        if analyse.scheme not in ("http", "https") or not analyse.hostname:
            raise ErreurValidation("Le lien doit commencer par http:// ou https://.", "url")
        if analyse.username is not None:
            raise ErreurValidation("Le lien ne doit pas contenir d'identifiant (« nom@site »).", "url")
    return propre


def est_probante(source: dict[str, Any]) -> bool:
    """Une source d'époque, localisable (lien ou cote d'archive)."""
    return source["type"] not in config.TYPES_SOURCE_NON_PROBANTS and bool(source["url"] or source["reference"])


def valider_union(donnees: object) -> dict[str, Any]:
    """Nettoie la date, la précision et le lieu d'une union."""
    brut = _objet(donnees, "Union")
    inconnus = set(brut) - {"date", "precision", "lieu"}
    if inconnus:
        raise ErreurValidation(f"Champs inconnus : {', '.join(sorted(inconnus))}.")
    return {
        "date": _date(brut.get("date"), "date"),
        "precision": _choix(brut.get("precision", "exacte"), "precision", config.PRECISIONS),
        "lieu": _texte(brut.get("lieu"), "lieu", 160),
    }


def valider_souvenir(donnees: object) -> dict[str, Any]:
    """Nettoie un souvenir ou un signalement ; le texte est obligatoire."""
    brut = _objet(donnees, "Souvenir")
    propre = {
        "type": _choix(brut.get("type", "souvenir"), "type", config.TYPES_SOUVENIR),
        "auteur": _texte(brut.get("auteur"), "auteur", 80),
        "texte": _texte(brut.get("texte"), "texte", 5000),
    }
    if not propre["texte"]:
        raise ErreurValidation("Écrivez quelques mots avant d'envoyer.", "texte")
    return propre


def valider_proposition(donnees: object) -> dict[str, Any]:
    """Valide une proposition de l'IA (ou d'un import) avant mise en attente."""
    brut = _objet(donnees, "Proposition")
    type_ = _choix(brut.get("type"), "type", config.TYPES_PROPOSITION)
    personne_id = brut.get("personne_id")
    if not isinstance(personne_id, int) or isinstance(personne_id, bool):
        raise ErreurValidation("Indiquez la personne concernée.", "personne_id")
    contenu = _objet(brut.get("contenu"), "Contenu")
    sources_brutes = contenu.get("sources", [])
    if not isinstance(sources_brutes, list):
        raise ErreurValidation("Les sources doivent former une liste.", "sources")
    sources = [valider_source(source) for source in sources_brutes]
    if type_ == "ajout_proche":
        lien = _choix(contenu.get("lien"), "lien", config.LIENS)
        personne = valider_personne(contenu.get("personne"))
        verifier_coherence(personne)
        propre_contenu: dict[str, Any] = {"lien": lien, "personne": personne, "sources": sources}
        statut_vise = personne["statut"]
    else:
        champs = valider_personne(contenu.get("champs"), partiel=True)
        if not champs:
            raise ErreurValidation("Aucun champ à modifier.", "champs")
        propre_contenu = {"champs": champs, "sources": sources}
        statut_vise = champs.get("statut")
    if statut_vise == "verifie" and not any(est_probante(source) for source in sources):
        raise ErreurValidation(
            "Statut « vérifié » refusé : joignez l'acte lu (lien ou cote d'archive).", "sources"
        )
    return {
        "type": type_,
        "personne_id": personne_id,
        "contenu": propre_contenu,
        "justification": _texte(brut.get("justification"), "justification", 3000),
        "origine": _texte(brut.get("origine"), "origine", 80) or "ia",
    }
