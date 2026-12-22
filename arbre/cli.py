"""Outils en ligne de commande, pour Claude Code, pour l'API Claude ou à la main.

    python3 -m arbre.cli frontiere            # où chercher ensuite (JSON)
    python3 -m arbre.cli proposer fichier.json  # dépose des propositions à valider
    python3 -m arbre.cli importer lot.json      # essai d'import d'un document de famille
    python3 -m arbre.cli importer lot.json --appliquer   # import réel, après sauvegarde
    python3 -m arbre.cli image LIEN page.jpg    # range l'image d'un acte (LIEN = lien ou référence de sa source)

Avec une clé de l'API Claude (voir docs/mode-api.md) :

    python3 -m arbre.cli chercher 12            # recherche web sur la personne n° 12
    python3 -m arbre.cli lire-acte 12 page.jpg --lien https://…   # transcription d'un acte
"""

import argparse
import json
import sqlite3
import sys
from collections.abc import Callable
from contextlib import closing
from datetime import datetime
from pathlib import Path

from . import assistant, config, images, lot, propositions, stockage
from .validation import ErreurValidation


def _ecrire(donnees: object) -> None:
    sys.stdout.write(json.dumps(donnees, ensure_ascii=False, indent=2) + "\n")


def commande_frontiere(depot: stockage.Depot) -> int:
    """Affiche les ancêtres à chercher ensuite, en JSON."""
    with depot.transaction() as conn:
        _ecrire(stockage.frontiere(conn))
    return 0


def commande_proposer(depot: stockage.Depot, fichier: Path) -> int:
    """Dépose une ou plusieurs propositions. Tout ou rien : une erreur annule le lot."""
    contenu = json.loads(fichier.read_text(encoding="utf-8"))
    lot = contenu if isinstance(contenu, list) else [contenu]
    try:
        with depot.transaction() as conn:
            creees = [propositions.creer(conn, brouillon) for brouillon in lot]
    except (ErreurValidation, stockage.Introuvable) as erreur:
        sys.stderr.write(f"Refusé, rien n'a été déposé : {erreur}\n")
        return 1
    _ecrire({"deposees": [proposition["id"] for proposition in creees]})
    return 0


def commande_image(depot: stockage.Depot, repere: str, fichier: Path) -> int:
    """Range l'image téléchargée d'un acte : elle s'affiche sous toutes les sources qui portent ce repère."""
    try:
        cible = images.ranger(depot.chemin.parent / images.NOM_DOSSIER, repere, fichier)
    except (ErreurValidation, OSError) as erreur:
        sys.stderr.write(f"Refusé, rien n'a été rangé : {erreur}\n")
        return 1
    _ecrire({"image": str(cible)})
    return 0


class _Essai(Exception):
    """Interrompt la transaction d'un essai : tout est annulé."""


def _sauvegarder(base: Path) -> Path:
    """Copie la base à côté d'elle, dans « sauvegardes », avant un import."""
    dossier = base.parent / "sauvegardes"
    dossier.mkdir(parents=True, exist_ok=True)
    copie = dossier / f"{base.stem}-{datetime.now():%Y%m%d-%H%M%S-%f}.sqlite"
    if copie.exists():
        raise FileExistsError(f"La sauvegarde {copie} existe déjà.")
    with closing(sqlite3.connect(base)) as origine, closing(sqlite3.connect(copie)) as cible:
        origine.backup(cible)
    return copie


def commande_importer(depot: stockage.Depot, fichier: Path, appliquer: bool) -> int:
    """Importe un lot familial. Sans `--appliquer`, c'est un essai : rien n'est écrit."""
    try:
        contenu = json.loads(fichier.read_text(encoding="utf-8"))
    except (OSError, ValueError) as erreur:
        sys.stderr.write(f"Fichier illisible : {erreur}\n")
        return 1
    sauvegarde: Path | None = None
    bilan: dict[str, object] = {}
    try:
        with depot.transaction() as conn:  # le verrou est pris : la copie est bien l'état d'avant l'import
            sauvegarde = _sauvegarder(depot.chemin) if appliquer else None
            bilan = lot.importer(conn, contenu)
            if not appliquer:
                raise _Essai
    except _Essai:
        pass
    except (ErreurValidation, stockage.Introuvable, OSError, sqlite3.Error) as erreur:
        if sauvegarde is not None:
            sauvegarde.unlink(missing_ok=True)  # rien n'a changé : la copie ne sert à rien
        sys.stderr.write(f"Refusé, rien n'a été importé : {erreur}\n")
        return 1
    resume = {cle: valeur for cle, valeur in bilan.items() if cle != "fiches"}
    _ecrire({"applique": appliquer, **resume, "sauvegarde": str(sauvegarde) if sauvegarde else None})
    return 0


def commande_assistant(demande: Callable[[object], assistant.Bilan], creer_client: Callable[[], object]) -> int:
    """Lance une recherche par l'API Claude, puis affiche le bilan et la consommation."""
    try:
        bilan = demande(creer_client())
    except (assistant.ErreurAssistant, ErreurValidation, stockage.Introuvable, OSError) as erreur:
        sys.stderr.write(f"{erreur}\n")
        return 1
    except Exception as erreur:  # noqa: BLE001 (erreurs du client de l'API : clé, quota, réseau…)
        sys.stderr.write(f"L'API Claude a renvoyé une erreur : {erreur}\nLes propositions déjà déposées sont conservées.\n")
        return 1
    sys.stdout.write(
        f"{bilan.texte}\n\n"
        f"{len(bilan.propositions)} proposition(s) à valider dans /gestion. "
        f"Consommation : {bilan.jetons_entree} jetons lus, {bilan.jetons_sortie} écrits, "
        f"{bilan.recherches} recherche(s) web.\n"
    )
    return 0


def _creer_analyseur() -> argparse.ArgumentParser:
    analyseur = argparse.ArgumentParser(description="Outils de recherche généalogique.")
    analyseur.add_argument("--base", type=Path, default=config.CHEMIN_BASE, help="Chemin de la base SQLite.")
    commandes = analyseur.add_subparsers(dest="commande", required=True)
    commandes.add_parser("frontiere", help="Ancêtres sans parents connus ou non vérifiés.")
    proposer = commandes.add_parser("proposer", help="Dépose des propositions à valider dans l'application.")
    proposer.add_argument("fichier", type=Path)
    importer = commandes.add_parser("importer", help="Importe un document de famille transcrit (lot JSON).")
    importer.add_argument("fichier", type=Path)
    importer.add_argument("--appliquer", action="store_true", help="Écrit vraiment (sinon simple essai).")
    image = commandes.add_parser("image", help="Range l'image d'un acte, repérée par le lien de sa source.")
    image.add_argument("repere", help="Lien de la source ; à défaut, sa référence.")
    image.add_argument("fichier", type=Path)
    chercher = commandes.add_parser("chercher", help="API Claude : cherche sur le web à partir d'un ancêtre.")
    chercher.add_argument("personne_id", type=int, help="Numéro donné par « frontiere ».")
    lire_acte = commandes.add_parser("lire-acte", help="API Claude : transcrit la photo d'un acte.")
    lire_acte.add_argument("personne_id", type=int, help="Personne que l'acte concerne.")
    lire_acte.add_argument("fichier", type=Path, help="Image JPEG de la page.")
    lire_acte.add_argument("--lien", default="", help="Adresse de la page sur le site des archives.")
    lire_acte.add_argument("--reference", default="", help="Cote et numéro de vue.")
    return analyseur


def principal(arguments: list[str] | None = None, creer_client: Callable[[], object] = assistant.creer_client) -> int:
    """Point d'entrée. `creer_client` permet aux tests de remplacer le client de l'API."""
    options = _creer_analyseur().parse_args(arguments)
    depot = stockage.Depot(options.base)
    if options.commande == "frontiere":
        return commande_frontiere(depot)
    if options.commande == "image":
        return commande_image(depot, options.repere, options.fichier)
    if options.commande == "importer":
        return commande_importer(depot, options.fichier, options.appliquer)
    if options.commande == "chercher":
        return commande_assistant(lambda client: assistant.chercher(client, depot, options.personne_id), creer_client)
    if options.commande == "lire-acte":
        acte = assistant.Acte(options.fichier, options.lien, options.reference)
        return commande_assistant(
            lambda client: assistant.lire_acte(client, depot, options.personne_id, acte), creer_client
        )
    return commande_proposer(depot, options.fichier)


if __name__ == "__main__":
    sys.exit(principal())
