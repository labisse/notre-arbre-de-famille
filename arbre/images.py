"""Images des actes, rangées dans le dossier « images » à côté de la base.

Le nom du fichier est calculé à partir du lien de la source (ou de sa référence, pour un papier de
famille sans lien) : rien n'est écrit dans la base, et une image vaut pour toutes les fiches qui
citent le même document.
"""

import hashlib
import re
import shutil
import sqlite3
from pathlib import Path
from typing import Any

from .validation import ErreurValidation

NOM_DOSSIER = "images"
PREFIXE_URL = "/images/"
TYPE_MIME = "image/jpeg"
SIGNATURE_JPEG = b"\xff\xd8\xff"
_NOM_VALIDE = re.compile(r"[0-9a-f]{24}\.jpg")


def nom_image(repere: str) -> str:
    """Nom de fichier de l'image d'un document, déduit du lien de sa source (ou de sa référence)."""
    return hashlib.sha256(repere.encode("utf-8")).hexdigest()[:24] + ".jpg"


def dossier_de(conn: sqlite3.Connection) -> Path:
    """Dossier des images de la base ouverte par cette connexion."""
    return Path(conn.execute("PRAGMA database_list").fetchone()[2]).parent / NOM_DOSSIER


def ranger(dossier: Path, repere: str, fichier: Path) -> Path:
    """Copie une image JPEG téléchargée à sa place. Renvoie le chemin de la copie."""
    if not repere.strip():
        raise ErreurValidation("Indiquez le lien ou la référence de la source à laquelle l'image se rapporte.", "url")
    with fichier.open("rb") as flux:
        if flux.read(len(SIGNATURE_JPEG)) != SIGNATURE_JPEG:
            raise ErreurValidation(f"{fichier.name} n'est pas une image JPEG.", "fichier")
    dossier.mkdir(parents=True, exist_ok=True)
    cible = dossier / nom_image(repere.strip())
    provisoire = cible.with_suffix(".partiel")
    shutil.copyfile(fichier, provisoire)
    provisoire.replace(cible)  # jamais d'image à moitié copiée sous son nom définitif
    return cible


def lire(dossier: Path, nom: str) -> bytes | None:
    """Contenu de l'image, ou None si le nom n'est pas celui d'une image rangée."""
    if not _NOM_VALIDE.fullmatch(nom):
        return None
    try:
        return (dossier / nom).read_bytes()
    except OSError:
        return None


def annoter(dossier: Path, sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Copie des sources avec, pour chacune, l'adresse de son image (None s'il n'y en a pas)."""

    def adresse(source: dict[str, Any]) -> str | None:
        repere = source.get("url") or source.get("reference")
        if not repere:
            return None
        nom = nom_image(repere)
        return PREFIXE_URL + nom if (dossier / nom).is_file() else None

    return [{**source, "image": adresse(source)} for source in sources]
