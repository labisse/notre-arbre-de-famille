"""Propositions de l'IA : rien n'entre dans l'arbre sans validation humaine."""

import json
import sqlite3
from typing import Any

from . import config, stockage
from .validation import ErreurValidation, valider_proposition


def _vers_proposition(ligne: sqlite3.Row) -> dict[str, Any]:
    return {**dict(ligne), "contenu": json.loads(ligne["contenu"])}


def lire(conn: sqlite3.Connection, proposition_id: int) -> dict[str, Any]:
    """Une proposition par son numéro. Lève `Introuvable` si elle n'existe pas."""
    ligne = conn.execute("SELECT * FROM propositions WHERE id = ?", (proposition_id,)).fetchone()
    if ligne is None:
        raise stockage.Introuvable(f"Proposition {proposition_id} introuvable.")
    return _vers_proposition(ligne)


def lister(conn: sqlite3.Connection, statut: str = "en_attente") -> list[dict[str, Any]]:
    """Propositions d'un statut donné, de la plus ancienne à la plus récente."""
    if statut not in config.STATUTS_PROPOSITION:
        raise ErreurValidation("Statut de proposition inconnu.", "statut")
    lignes = conn.execute("SELECT * FROM propositions WHERE statut = ? ORDER BY id", (statut,))
    return [_vers_proposition(ligne) for ligne in lignes]


def liens_deja_proposes(conn: sqlite3.Connection, personne_id: int) -> set[str]:
    """Liens des documents déjà proposés pour cette personne, acceptés ou refusés compris."""
    lignes = conn.execute("SELECT contenu FROM propositions WHERE personne_id = ?", (personne_id,))
    return {
        source["url"]
        for ligne in lignes
        for source in json.loads(ligne["contenu"])["sources"]
        if source["url"]
    }


def creer(conn: sqlite3.Connection, donnees: object) -> dict[str, Any]:
    """Valide une proposition et la met en attente. L'arbre n'est pas modifié."""
    propre = valider_proposition(donnees)
    personne = stockage.lire_personne(conn, propre["personne_id"])
    if propre["type"] == "ajout_proche":
        stockage.verifier_ajout_possible(personne, propre["contenu"]["lien"])
    curseur = conn.execute(
        "INSERT INTO propositions (type, personne_id, contenu, justification, origine, cree_le)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (
            propre["type"],
            propre["personne_id"],
            json.dumps(propre["contenu"], ensure_ascii=False),
            propre["justification"],
            propre["origine"],
            stockage.maintenant(),
        ),
    )
    return lire(conn, int(curseur.lastrowid or 0))


def _cloturer(conn: sqlite3.Connection, proposition_id: int, statut: str) -> dict[str, Any]:
    conn.execute(
        "UPDATE propositions SET statut = ?, traite_le = ? WHERE id = ?",
        (statut, stockage.maintenant(), proposition_id),
    )
    return lire(conn, proposition_id)


def _en_attente(conn: sqlite3.Connection, proposition_id: int) -> dict[str, Any]:
    proposition = lire(conn, proposition_id)
    if proposition["statut"] != "en_attente":
        raise ErreurValidation("Cette proposition a déjà été traitée.")
    return proposition


def accepter(conn: sqlite3.Connection, proposition_id: int) -> dict[str, Any]:
    """Applique la proposition à l'arbre, dans la transaction en cours."""
    proposition = _en_attente(conn, proposition_id)
    contenu = proposition["contenu"]
    origine = f"proposition:{proposition_id}"
    if proposition["type"] == "ajout_proche":
        stockage.ajouter_proche(
            conn,
            proposition["personne_id"],
            contenu["lien"],
            contenu["personne"],
            sources=contenu["sources"],
            origine=origine,
        )
    else:
        for source in contenu["sources"]:
            stockage.ajouter_source(conn, proposition["personne_id"], source, origine)
        stockage.modifier_personne(conn, proposition["personne_id"], contenu["champs"], origine)
    acceptee = _cloturer(conn, proposition_id, "acceptee")
    if proposition["origine"] == "matchid":
        # Un seul homonyme peut être le bon : les autres candidats du fichier des décès sont écartés.
        conn.execute(
            "UPDATE propositions SET statut = 'rejetee', traite_le = ?"
            " WHERE personne_id = ? AND origine = 'matchid' AND statut = 'en_attente'",
            (stockage.maintenant(), proposition["personne_id"]),
        )
    return acceptee


def rejeter(conn: sqlite3.Connection, proposition_id: int) -> dict[str, Any]:
    """Refuse une proposition en attente ; l'arbre ne change pas."""
    _en_attente(conn, proposition_id)
    return _cloturer(conn, proposition_id, "rejetee")
