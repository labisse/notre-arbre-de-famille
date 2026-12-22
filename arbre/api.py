"""Routes de l'API JSON, indépendantes du serveur HTTP (donc testables directement).

Toutes les réponses suivent la même enveloppe :
`{"succes": bool, "donnees": ..., "erreur": str | None, "champ": str | None}`.
"""

import logging
import re
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from . import depart, gedcom, images, matchid, propositions, souvenirs, stockage
from .stockage import Depot, Introuvable
from .validation import ErreurValidation

journal = logging.getLogger(__name__)

Corps = dict[str, Any]
Parametres = dict[str, str]
Gestionnaire = Callable[[sqlite3.Connection, tuple[int, ...], Corps, Parametres], Any]


@dataclass(frozen=True)
class Fichier:
    """Fichier à télécharger, renvoyé tel quel (export GEDCOM)."""
    nom: str
    type_mime: str
    contenu: bytes


@dataclass(frozen=True)
class Reponse:
    """Réponse d'une route : un code HTTP, puis un corps JSON ou un fichier."""
    code: int
    corps: dict[str, Any] | None = None
    fichier: Fichier | None = None


def _entier(valeur: object, champ: str, facultatif: bool = False) -> int | None:
    if valeur is None and facultatif:
        return None
    if not isinstance(valeur, int) or isinstance(valeur, bool):
        raise ErreurValidation("Un identifiant est attendu.", champ)
    return valeur


def _arbre(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    en_attente = conn.execute(
        "SELECT (SELECT COUNT(*) FROM propositions WHERE statut = 'en_attente')"
        " + (SELECT COUNT(*) FROM souvenirs WHERE statut = 'nouveau') AS nb"
    ).fetchone()["nb"]
    return {**stockage.lire_arbre(conn), "nb_a_valider": en_attente}


def _detail(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    detail = stockage.detail_personne(conn, ids[0])
    return {**detail, "sources": images.annoter(images.dossier_de(conn), detail["sources"])}


def _creer_personne(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    personne = stockage.creer_personne(conn, corps)
    if stockage.lire_racine(conn) is None:
        stockage.definir_racine(conn, personne["id"])  # la première personne saisie sert de point de départ
    return personne


def _saisir_depart(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return depart.saisir(conn, corps.get("personnes"))


def _modifier_personne(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return stockage.modifier_personne(conn, ids[0], corps)


def _supprimer_personne(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    stockage.supprimer_personne(conn, ids[0])
    return None


def _ajouter_proche(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return stockage.ajouter_proche(
        conn,
        ids[0],
        str(corps.get("lien")),
        corps.get("personne"),
        existant_id=_entier(corps.get("existant_id"), "existant_id", facultatif=True),
        autre_parent_id=_entier(corps.get("autre_parent_id"), "autre_parent_id", facultatif=True),
    )


def _changer_parent(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    parent_id = _entier(corps.get("parent_id"), "parent_id", facultatif=True)
    return stockage.lier_parent(conn, ids[0], str(corps.get("role")), parent_id)


def _ajouter_source(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return stockage.ajouter_source(conn, ids[0], corps)


def _supprimer_source(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    stockage.supprimer_source(conn, ids[0])
    return None


def _modifier_union(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return stockage.modifier_union(conn, ids[0], corps)


def _supprimer_union(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    stockage.supprimer_union(conn, ids[0])
    return None


def _ajouter_souvenir(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return souvenirs.ajouter(conn, ids[0], corps)


def _lister_souvenirs(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return souvenirs.lister(conn, parametres.get("statut", "nouveau"))


def _statut_souvenir(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return souvenirs.changer_statut(conn, ids[0], str(corps.get("statut")))


def _lister_propositions(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    dossier = images.dossier_de(conn)
    return [
        {**carte, "contenu": {**carte["contenu"], "sources": images.annoter(dossier, carte["contenu"]["sources"])}}
        for carte in propositions.lister(conn, parametres.get("statut", "en_attente"))
    ]


def _creer_proposition(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return propositions.creer(conn, corps)


def _accepter(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return propositions.accepter(conn, ids[0])


def _rejeter(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return propositions.rejeter(conn, ids[0])


def _definir_racine(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return {"racine_id": stockage.definir_racine(conn, _entier(corps.get("personne_id"), "personne_id") or 0)}


def _frontiere(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    return stockage.frontiere(conn)


def _recherche_deces(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    """Interroge le fichier des décès et met chaque candidat en attente de validation."""
    personne = stockage.lire_personne(conn, ids[0])
    # Un candidat déjà accepté ou refusé n'est pas reproposé à chaque recherche.
    deja_proposees = propositions.liens_deja_proposes(conn, personne["id"]) | {
        source["url"] for source in stockage.lire_sources(conn, personne["id"])
    }
    creees = []
    for candidat in matchid.chercher_deces(personne):
        brouillon = matchid.vers_proposition(personne, candidat)
        if brouillon["contenu"]["sources"][0]["url"] not in deja_proposees:
            creees.append(propositions.creer(conn, brouillon))
    return creees


def _export_gedcom(conn: sqlite3.Connection, ids: tuple[int, ...], corps: Corps, parametres: Parametres) -> Any:
    contenu = gedcom.exporter(stockage.lire_arbre(conn)).encode("utf-8")
    return Fichier("arbre-familial.ged", "text/plain; charset=utf-8", contenu)


_ROUTES: tuple[tuple[str, re.Pattern[str], Gestionnaire, int], ...] = tuple(
    (methode, re.compile(motif), gestionnaire, code)
    for methode, motif, gestionnaire, code in (
        ("GET", r"/api/arbre", _arbre, 200),
        ("GET", r"/api/personnes/(\d+)", _detail, 200),
        ("POST", r"/api/personnes", _creer_personne, 201),
        ("POST", r"/api/depart", _saisir_depart, 201),
        ("PUT", r"/api/personnes/(\d+)", _modifier_personne, 200),
        ("DELETE", r"/api/personnes/(\d+)", _supprimer_personne, 200),
        ("POST", r"/api/personnes/(\d+)/proches", _ajouter_proche, 201),
        ("PUT", r"/api/personnes/(\d+)/parents", _changer_parent, 200),
        ("POST", r"/api/personnes/(\d+)/sources", _ajouter_source, 201),
        ("DELETE", r"/api/sources/(\d+)", _supprimer_source, 200),
        ("PUT", r"/api/unions/(\d+)", _modifier_union, 200),
        ("DELETE", r"/api/unions/(\d+)", _supprimer_union, 200),
        ("POST", r"/api/personnes/(\d+)/souvenirs", _ajouter_souvenir, 201),
        ("GET", r"/api/souvenirs", _lister_souvenirs, 200),
        ("PUT", r"/api/souvenirs/(\d+)", _statut_souvenir, 200),
        ("GET", r"/api/propositions", _lister_propositions, 200),
        ("POST", r"/api/propositions", _creer_proposition, 201),
        ("POST", r"/api/propositions/(\d+)/accepter", _accepter, 200),
        ("POST", r"/api/propositions/(\d+)/rejeter", _rejeter, 200),
        ("PUT", r"/api/racine", _definir_racine, 200),
        ("GET", r"/api/frontiere", _frontiere, 200),
        ("POST", r"/api/personnes/(\d+)/recherche-deces", _recherche_deces, 201),
        ("GET", r"/api/export/gedcom", _export_gedcom, 200),
    )
)


def _echec(code: int, message: str, champ: str | None = None) -> Reponse:
    return Reponse(code, {"succes": False, "donnees": None, "erreur": message, "champ": champ})


def traiter(depot: Depot, methode: str, chemin: str, parametres: Parametres, corps: Corps) -> Reponse:
    """Aiguille une requête vers sa route et convertit les erreurs en réponses lisibles."""
    for methode_route, motif, gestionnaire, code in _ROUTES:
        trouve = motif.fullmatch(chemin)
        if methode_route != methode or not trouve:
            continue
        try:
            with depot.transaction(ecriture=methode != "GET") as conn:
                resultat = gestionnaire(conn, tuple(int(groupe) for groupe in trouve.groups()), corps, parametres)
        except ErreurValidation as erreur:
            return _echec(400, erreur.message, erreur.champ)
        except Introuvable as erreur:
            return _echec(404, str(erreur))
        except matchid.ErreurRecherche as erreur:
            return _echec(502, str(erreur))
        except sqlite3.Error:
            journal.exception("Erreur de base de données sur %s %s", methode, chemin)
            return _echec(500, "L'enregistrement a échoué. Rien n'a été modifié.")
        except Exception:  # noqa: BLE001 (dernier filet : toujours une réponse lisible, la trace va au journal)
            journal.exception("Erreur inattendue sur %s %s", methode, chemin)
            return _echec(500, "Une erreur inattendue est survenue. Rien n'a été modifié.")
        if isinstance(resultat, Fichier):
            return Reponse(code, fichier=resultat)
        return Reponse(code, {"succes": True, "donnees": resultat, "erreur": None, "champ": None})
    return _echec(404, "Adresse inconnue.")
