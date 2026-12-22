"""Constantes et chemins de l'application."""

import os
from pathlib import Path

RACINE_PROJET = Path(__file__).resolve().parent.parent
CHEMIN_BASE = Path(os.environ.get("ARBRE_BASE", RACINE_PROJET / "donnees" / "arbre.sqlite"))
DOSSIER_WEB = RACINE_PROJET / "web"

HOTE = "127.0.0.1"
PORT = int(os.environ.get("ARBRE_PORT", "8765"))
# Version en ligne : adresse publique (https://…). Vide = usage local, sans mot de passe.
ORIGINE_PUBLIQUE = os.environ.get("ARBRE_ORIGINE_PUBLIQUE", "").rstrip("/")
MOT_DE_PASSE_FAMILLE = os.environ.get("ARBRE_MOT_DE_PASSE_FAMILLE", "")
MOT_DE_PASSE_GESTION = os.environ.get("ARBRE_MOT_DE_PASSE_GESTION", "")
TAILLE_MAX_REQUETE = 200_000  # octets
# Mode API (facultatif) : la clé, elle, se lit dans ANTHROPIC_API_KEY et n'est jamais écrite dans un fichier suivi.
MODELE_CLAUDE = os.environ.get("ARBRE_MODELE_CLAUDE", "claude-opus-5-6")

SEXES = ("H", "F", "?")
PRECISIONS = ("exacte", "vers", "avant", "apres")

# Les quatre statuts de preuve de la méthode.
STATUTS_PREUVE = ("verifie", "famille", "arbre_en_ligne", "a_completer")

TYPES_SOURCE = (
    "acte_naissance",
    "acte_bapteme",
    "acte_mariage",
    "acte_deces",
    "acte_sepulture",
    "recensement",
    "fiche_matricule",
    "fichier_deces_insee",
    "arbre_en_ligne",
    "temoignage_famille",
    "autre",
)
# Une source « d'époque » est exigée pour le statut « vérifié ».
# Le fichier des décès n'est pas un acte : il renseigne, mais ne « vérifie » pas (homonymes).
TYPES_SOURCE_NON_PROBANTS = ("arbre_en_ligne", "temoignage_famille", "fichier_deces_insee", "autre")

LIENS = ("pere", "mere", "conjoint", "enfant")
TYPES_PROPOSITION = ("ajout_proche", "modification")
STATUTS_PROPOSITION = ("en_attente", "acceptee", "rejetee")
TYPES_SOUVENIR = ("souvenir", "correction")
STATUTS_SOUVENIR = ("nouveau", "publie", "archive")

# Les personnes nées avant cette année sont écartées (trop peu fiables).
ANNEE_MIN = 1550
