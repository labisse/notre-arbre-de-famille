"""Fichier des personnes décédées de l'INSEE (depuis 1970), via le service public matchID.

Les résultats deviennent des propositions : les homonymes sont fréquents,
c'est donc toujours un humain qui tranche.
"""

import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from .dates import annee, depuis_compact, en_clair

URL_RECHERCHE = "https://deces.matchid.io/deces/api/v1/search"
URL_FICHE = "https://deces.matchid.io/id/{identifiant}"
DELAI_SECONDES = 15
NB_CANDIDATS_MAX = 5
TAILLE_MAX_REPONSE = 1_000_000
LONGUEUR_MAX_TEXTE = 80

journal = logging.getLogger(__name__)


class ErreurRecherche(RuntimeError):
    """Le service n'a pas répondu correctement."""


def _telecharger(url: str) -> dict[str, Any]:
    requete = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(requete, timeout=DELAI_SECONDES) as reponse:  # noqa: S310 (URL fixe https)
            contenu = json.loads(reponse.read(TAILLE_MAX_REPONSE).decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError, RecursionError) as erreur:
        journal.warning("matchID injoignable : %s", erreur)
        raise ErreurRecherche("Le fichier des décès ne répond pas. Réessayez dans un instant.") from erreur
    if not isinstance(contenu, dict):
        raise ErreurRecherche("Le fichier des décès a renvoyé une réponse inattendue.")
    return contenu


def _objet(valeur: object) -> dict[str, Any]:
    return valeur if isinstance(valeur, dict) else {}


def _texte(valeur: object) -> str:
    """Texte court sur une ligne ; tout autre type (réponse inattendue du service) devient vide."""
    return " ".join(valeur.split())[:LONGUEUR_MAX_TEXTE] if isinstance(valeur, str) else ""


def _ville(lieu: object) -> str:
    ville = _objet(lieu).get("city")
    if isinstance(ville, list):
        ville = ville[0] if ville else ""
    ville, departement = _texte(ville), _texte(_objet(lieu).get("departmentCode"))
    if ville and departement:
        return f"{ville} ({departement})"
    return ville


def _date(valeur: object) -> str | None:
    return depuis_compact(valeur) if isinstance(valeur, str) else None


def _vers_candidat(brut: dict[str, Any]) -> dict[str, Any]:
    nom, naissance, deces = _objet(brut.get("name")), _objet(brut.get("birth")), _objet(brut.get("death"))
    prenoms = nom.get("first")
    if isinstance(prenoms, list):
        prenoms = " ".join(prenom for prenom in prenoms if isinstance(prenom, str))
    return {
        "identifiant": _texte(brut.get("id")),
        "prenoms": _texte(prenoms),
        "nom": _texte(nom.get("last")),
        "naissance_date": _date(naissance.get("date")),
        "naissance_lieu": _ville(naissance.get("location")),
        "deces_date": _date(deces.get("date")),
        "deces_lieu": _ville(deces.get("location")),
    }


def chercher_deces(
    personne: dict[str, Any], telecharger: Callable[[str], dict[str, Any]] | None = None
) -> list[dict[str, Any]]:
    """Cherche les décès correspondant à une personne (nom, premier prénom, année de naissance)."""
    if not personne.get("nom") or not personne.get("prenoms"):
        raise ErreurRecherche("Il faut au moins un prénom et un nom pour chercher.")
    parametres = {
        "firstName": personne["prenoms"].split()[0],
        "lastName": personne["nom"],
        "size": str(NB_CANDIDATS_MAX),
    }
    annee_naissance = annee(personne.get("naissance_date"))
    if annee_naissance is not None:
        parametres["birthDate"] = str(annee_naissance)
    reponse = (telecharger or _telecharger)(f"{URL_RECHERCHE}?{urllib.parse.urlencode(parametres)}")
    bruts = _objet(_objet(reponse).get("response")).get("persons")
    candidats = [_vers_candidat(brut) for brut in bruts if isinstance(brut, dict)] if isinstance(bruts, list) else []
    return [candidat for candidat in candidats if candidat["identifiant"] and candidat["deces_date"]]


def vers_proposition(personne: dict[str, Any], candidat: dict[str, Any]) -> dict[str, Any]:
    """Transforme un candidat en proposition de modification, source INSEE jointe."""
    champs = {"deces_date": candidat["deces_date"], "deces_lieu": candidat["deces_lieu"], "vivant": False}
    for champ in ("naissance_date", "naissance_lieu"):
        if candidat[champ] and len(candidat[champ]) > len(personne.get(champ) or ""):
            champs[champ] = candidat[champ]
    return {
        "type": "modification",
        "personne_id": personne["id"],
        "origine": "matchid",
        "justification": (
            f"Fichier des décès INSEE : {candidat['prenoms']} {candidat['nom']}, "
            f"naissance le {en_clair(candidat['naissance_date'])} à {candidat['naissance_lieu'] or 'lieu inconnu'}, "
            f"décès le {en_clair(candidat['deces_date'])} à {candidat['deces_lieu'] or 'lieu inconnu'}. "
            "Attention aux homonymes : vérifiez la date et le lieu de naissance."
        ),
        "contenu": {
            "champs": {champ: valeur for champ, valeur in champs.items() if valeur not in (None, "")},
            "sources": [
                {
                    "type": "fichier_deces_insee",
                    "titre": f"Fichier des décès INSEE — {candidat['prenoms']} {candidat['nom']}",
                    "url": URL_FICHE.format(identifiant=urllib.parse.quote(candidat["identifiant"])),
                }
            ],
        },
    }
