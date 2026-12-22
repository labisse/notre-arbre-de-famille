"""Choisit les deux mots de passe du site en ligne : `python3 scripts/definir_mots_de_passe.py`

La saisie est masquée ; rien n'est écrit sur cet ordinateur. Fly.io redémarre ensuite le site,
et toutes les personnes déjà connectées doivent retaper leur mot de passe.
"""

import getpass
import subprocess
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))

from arbre import acces  # noqa: E402 (le chemin du projet doit être connu avant)


def demander(libelle: str, interdit: str = "") -> str:
    """Demande un mot de passe deux fois, sans l'afficher, jusqu'à ce qu'il convienne."""
    while True:
        premier = getpass.getpass(f"{libelle} : ")
        longueur = len(premier.strip())
        if longueur < acces.LONGUEUR_MIN_MOT_DE_PASSE:
            sys.stdout.write(f"Trop court : {longueur} caractères, il en faut au moins {acces.LONGUEUR_MIN_MOT_DE_PASSE}. Recommençons.\n")
            continue
        if premier == interdit:
            sys.stdout.write("C'est le même que celui de la famille : il en faut un autre. Recommençons.\n")
            continue
        if premier == getpass.getpass("Le même, encore une fois : "):
            return premier
        sys.stdout.write("Les deux saisies sont différentes. Recommençons.\n")


def principal() -> int:
    """Demande les deux mots de passe, puis les confie à Fly.io."""
    sys.stdout.write(
        f"Au moins {acces.LONGUEUR_MIN_MOT_DE_PASSE} caractères. Un mot simple suffit.\n"
        "Rien ne s'affiche pendant la frappe : c'est normal. Ctrl+C pour annuler.\n\n"
    )
    try:
        famille = demander("Mot de passe de la famille (consulter)")
        gestion = demander("Mot de passe de gestion (modifier)", interdit=famille)
    except (KeyboardInterrupt, EOFError):
        sys.stdout.write("\nAnnulé : rien n'a changé.\n")
        return 1
    if acces.ouvrir(famille, gestion, b"") is None:
        sys.stdout.write("Refusé : deux mots de passe différents, assez longs, sont nécessaires. Rien n'a changé.\n")
        return 1
    commande = ["fly", "secrets", "set", f"ARBRE_MOT_DE_PASSE_FAMILLE={famille}", f"ARBRE_MOT_DE_PASSE_GESTION={gestion}"]
    return subprocess.run(commande, cwd=RACINE, check=False).returncode


if __name__ == "__main__":
    sys.exit(principal())
