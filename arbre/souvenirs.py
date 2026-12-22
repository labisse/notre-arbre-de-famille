"""Souvenirs et signalements d'erreur laissés par la famille."""

import sqlite3
from typing import Any

from . import config, stockage
from .validation import ErreurValidation, valider_souvenir


def ajouter(conn: sqlite3.Connection, personne_id: int, donnees: object) -> dict[str, Any]:
    """Enregistre un souvenir ou un signalement d'erreur, en attente de relecture."""
    stockage.lire_personne(conn, personne_id)
    propre = valider_souvenir(donnees)
    curseur = conn.execute(
        "INSERT INTO souvenirs (personne_id, type, auteur, texte, cree_le) VALUES (?, ?, ?, ?, ?)",
        (personne_id, propre["type"], propre["auteur"], propre["texte"], stockage.maintenant()),
    )
    return lire(conn, int(curseur.lastrowid or 0))


def lire(conn: sqlite3.Connection, souvenir_id: int) -> dict[str, Any]:
    """Un souvenir par son numéro. Lève `Introuvable` s'il n'existe pas."""
    ligne = conn.execute("SELECT * FROM souvenirs WHERE id = ?", (souvenir_id,)).fetchone()
    if ligne is None:
        raise stockage.Introuvable(f"Souvenir {souvenir_id} introuvable.")
    return dict(ligne)


def lister(conn: sqlite3.Connection, statut: str = "nouveau") -> list[dict[str, Any]]:
    """Souvenirs d'un statut donné."""
    if statut not in config.STATUTS_SOUVENIR:
        raise ErreurValidation("Statut de souvenir inconnu.", "statut")
    lignes = conn.execute("SELECT * FROM souvenirs WHERE statut = ? ORDER BY id", (statut,))
    return [dict(ligne) for ligne in lignes]


def changer_statut(conn: sqlite3.Connection, souvenir_id: int, statut: str) -> dict[str, Any]:
    """« publie » l'affiche sur la fiche ; « archive » le classe (correction traitée)."""
    if statut not in config.STATUTS_SOUVENIR:
        raise ErreurValidation("Statut de souvenir inconnu.", "statut")
    lire(conn, souvenir_id)
    conn.execute("UPDATE souvenirs SET statut = ? WHERE id = ?", (statut, souvenir_id))
    return lire(conn, souvenir_id)
