"""Stockage SQLite : personnes, liens de parenté, unions et sources.

Chaque fonction reçoit une connexion ouverte par `Depot.transaction()`,
ce qui permet d'enchaîner plusieurs écritures dans une même transaction.
"""

import json
import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

from . import config
from .validation import (
    ErreurValidation,
    est_probante,
    valider_personne,
    valider_source,
    valider_union,
    verifier_coherence,
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS personnes (
    id INTEGER PRIMARY KEY,
    prenoms TEXT NOT NULL DEFAULT '',
    nom TEXT NOT NULL DEFAULT '',
    sexe TEXT NOT NULL DEFAULT '?',
    naissance_date TEXT,
    naissance_precision TEXT NOT NULL DEFAULT 'exacte',
    naissance_lieu TEXT NOT NULL DEFAULT '',
    deces_date TEXT,
    deces_precision TEXT NOT NULL DEFAULT 'exacte',
    deces_lieu TEXT NOT NULL DEFAULT '',
    vivant INTEGER NOT NULL DEFAULT 0,
    profession TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    statut TEXT NOT NULL DEFAULT 'a_completer',
    pere_id INTEGER REFERENCES personnes(id) ON DELETE SET NULL,
    mere_id INTEGER REFERENCES personnes(id) ON DELETE SET NULL,
    cree_le TEXT NOT NULL,
    modifie_le TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS unions (
    id INTEGER PRIMARY KEY,
    personne1_id INTEGER NOT NULL REFERENCES personnes(id) ON DELETE CASCADE,
    personne2_id INTEGER NOT NULL REFERENCES personnes(id) ON DELETE CASCADE,
    date TEXT,
    precision TEXT NOT NULL DEFAULT 'exacte',
    lieu TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sources (
    id INTEGER PRIMARY KEY,
    personne_id INTEGER NOT NULL REFERENCES personnes(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    titre TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    reference TEXT NOT NULL DEFAULT '',
    transcription TEXT NOT NULL DEFAULT '',
    cree_le TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS souvenirs (
    id INTEGER PRIMARY KEY,
    personne_id INTEGER NOT NULL REFERENCES personnes(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    auteur TEXT NOT NULL DEFAULT '',
    texte TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'nouveau',
    cree_le TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS propositions (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    personne_id INTEGER NOT NULL REFERENCES personnes(id) ON DELETE CASCADE,
    contenu TEXT NOT NULL,
    justification TEXT NOT NULL DEFAULT '',
    origine TEXT NOT NULL DEFAULT 'ia',
    statut TEXT NOT NULL DEFAULT 'en_attente',
    cree_le TEXT NOT NULL,
    traite_le TEXT
);
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT);
CREATE TABLE IF NOT EXISTS historique (
    id INTEGER PRIMARY KEY,
    table_nom TEXT NOT NULL,
    ligne_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    avant TEXT,
    apres TEXT,
    origine TEXT NOT NULL,
    cree_le TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_personnes_pere ON personnes(pere_id);
CREATE INDEX IF NOT EXISTS idx_personnes_mere ON personnes(mere_id);
CREATE INDEX IF NOT EXISTS idx_sources_personne ON sources(personne_id);
"""

_ROLE_PAR_SEXE = {"H": "pere", "F": "mere"}
_SEXE_PAR_ROLE = {"pere": "H", "mere": "F"}


class Introuvable(LookupError):
    """L'élément demandé n'existe pas (ou plus)."""


class Depot:
    """Point d'accès à la base : crée le schéma et ouvre les transactions."""

    def __init__(self, chemin: Path) -> None:
        self.chemin = Path(chemin)
        self.chemin.parent.mkdir(parents=True, exist_ok=True)
        with self.transaction() as conn:
            conn.executescript(SCHEMA)

    @contextmanager
    def transaction(self, ecriture: bool = True) -> Iterator[sqlite3.Connection]:
        """Ouvre une transaction. En écriture, le verrou est pris dès le début : deux
        requêtes simultanées (double appui sur « Accepter ») passent l'une après l'autre."""
        conn = sqlite3.connect(self.chemin)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            if ecriture:
                conn.execute("BEGIN IMMEDIATE")
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()


def maintenant() -> str:
    """Date et heure locales, à la seconde, au format ISO."""
    return datetime.now().isoformat(timespec="seconds")


def journaliser(
    conn: sqlite3.Connection,
    table: str,
    ligne_id: int,
    action: str,
    avant: dict[str, Any] | None,
    apres: dict[str, Any] | None,
    origine: str,
) -> None:
    """Garde la trace de chaque écriture, pour pouvoir rétablir une valeur effacée."""
    conn.execute(
        "INSERT INTO historique (table_nom, ligne_id, action, avant, apres, origine, cree_le)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        (
            table,
            ligne_id,
            action,
            json.dumps(avant, ensure_ascii=False) if avant is not None else None,
            json.dumps(apres, ensure_ascii=False) if apres is not None else None,
            origine,
            maintenant(),
        ),
    )


def _vers_personne(ligne: sqlite3.Row) -> dict[str, Any]:
    return {**dict(ligne), "vivant": bool(ligne["vivant"])}


def lire_personne(conn: sqlite3.Connection, personne_id: int) -> dict[str, Any]:
    """Une fiche par son numéro. Lève `Introuvable` si elle n'existe pas."""
    ligne = conn.execute("SELECT * FROM personnes WHERE id = ?", (personne_id,)).fetchone()
    if ligne is None:
        raise Introuvable(f"Personne {personne_id} introuvable.")
    return _vers_personne(ligne)


def lire_sources(conn: sqlite3.Connection, personne_id: int) -> list[dict[str, Any]]:
    """Documents joints à une fiche, dans l'ordre d'ajout."""
    lignes = conn.execute("SELECT * FROM sources WHERE personne_id = ? ORDER BY id", (personne_id,))
    return [dict(ligne) for ligne in lignes]


def _exiger_preuve(conn: sqlite3.Connection, personne: dict[str, Any]) -> None:
    """Garde-fou central : pas de statut « vérifié » sans acte consultable."""
    if personne["statut"] != "verifie":
        return
    if not any(est_probante(source) for source in lire_sources(conn, personne["id"])):
        raise ErreurValidation(
            "Pour le statut « Vérifié sur les registres », ajoutez d'abord l'acte lu"
            " (avec son lien ou sa cote d'archive).",
            "statut",
        )


def creer_personne(
    conn: sqlite3.Connection,
    donnees: object,
    origine: str = "manuel",
    sources: Iterable[object] = (),
) -> dict[str, Any]:
    """Valide puis crée une fiche avec ses sources, et note l'écriture dans l'historique."""
    propre = valider_personne(donnees)
    verifier_coherence(propre)
    instant = maintenant()
    colonnes = [*propre, "cree_le", "modifie_le"]
    valeurs = [*(int(v) if isinstance(v, bool) else v for v in propre.values()), instant, instant]
    curseur = conn.execute(
        f"INSERT INTO personnes ({', '.join(colonnes)}) VALUES ({', '.join('?' * len(colonnes))})",
        valeurs,
    )
    personne_id = int(curseur.lastrowid or 0)
    for source in sources:
        ajouter_source(conn, personne_id, source, origine)
    personne = lire_personne(conn, personne_id)
    _exiger_preuve(conn, personne)
    journaliser(conn, "personnes", personne_id, "creation", None, personne, origine)
    return personne


def _verifier_sexe_des_parents(conn: sqlite3.Connection, personne_id: int, sexe: str) -> None:
    """Un père reste un homme, une mère une femme : sinon il faut d'abord détacher ses enfants."""
    for role, sexe_attendu in _SEXE_PAR_ROLE.items():
        if sexe in (sexe_attendu, "?"):
            continue
        if conn.execute(f"SELECT 1 FROM personnes WHERE {role}_id = ? LIMIT 1", (personne_id,)).fetchone():
            libelle = "le père" if role == "pere" else "la mère"
            raise ErreurValidation(
                f"Cette personne est {libelle} de quelqu'un dans l'arbre : détachez d'abord ses enfants.", "sexe"
            )


def modifier_personne(
    conn: sqlite3.Connection, personne_id: int, champs: object, origine: str = "manuel"
) -> dict[str, Any]:
    """Modifie les seuls champs fournis, après les mêmes contrôles qu'à la création."""
    avant = lire_personne(conn, personne_id)
    propre = valider_personne(champs, partiel=True)
    if not propre:
        return avant
    verifier_coherence({**avant, **propre})
    _verifier_sexe_des_parents(conn, personne_id, propre.get("sexe", avant["sexe"]))
    affectations = ", ".join(f"{champ} = ?" for champ in propre)
    valeurs = [int(v) if isinstance(v, bool) else v for v in propre.values()]
    conn.execute(
        f"UPDATE personnes SET {affectations}, modifie_le = ? WHERE id = ?",
        (*valeurs, maintenant(), personne_id),
    )
    apres = lire_personne(conn, personne_id)
    _exiger_preuve(conn, apres)
    journaliser(conn, "personnes", personne_id, "modification", avant, apres, origine)
    return apres


def supprimer_personne(conn: sqlite3.Connection, personne_id: int, origine: str = "manuel") -> None:
    """Supprime une fiche ; l'historique en garde une copie, sans ses documents ni ses souvenirs."""
    avant = lire_personne(conn, personne_id)
    if lire_racine(conn) == personne_id:
        if conn.execute("SELECT 1 FROM personnes WHERE id != ? LIMIT 1", (personne_id,)).fetchone():
            raise ErreurValidation(
                "Cette personne est le point de départ de l'arbre. Choisissez d'abord un autre point de départ."
            )
        conn.execute("DELETE FROM reglages WHERE cle = 'racine_id'")
    conn.execute("DELETE FROM personnes WHERE id = ?", (personne_id,))
    journaliser(conn, "personnes", personne_id, "suppression", avant, None, origine)


def _descendants(conn: sqlite3.Connection, personne_id: int) -> set[int]:
    trouves: set[int] = set()
    a_visiter = [personne_id]
    while a_visiter:
        courant = a_visiter.pop()
        lignes = conn.execute(
            "SELECT id FROM personnes WHERE pere_id = ? OR mere_id = ?", (courant, courant)
        )
        for ligne in lignes:
            if ligne["id"] not in trouves:
                trouves.add(ligne["id"])
                a_visiter.append(ligne["id"])
    return trouves


def lier_parent(
    conn: sqlite3.Connection, enfant_id: int, role: str, parent_id: int | None, origine: str = "manuel"
) -> dict[str, Any]:
    """Rattache (ou détache avec `parent_id=None`) le père ou la mère d'une personne."""
    if role not in _SEXE_PAR_ROLE:
        raise ErreurValidation("Le lien doit être « père » ou « mère ».", "lien")
    avant = lire_personne(conn, enfant_id)
    if parent_id is not None:
        parent = lire_personne(conn, parent_id)
        if parent_id == enfant_id or parent_id in _descendants(conn, enfant_id):
            raise ErreurValidation("Impossible : cette personne est un descendant de l'enfant.", "lien")
        if parent["sexe"] not in (_SEXE_PAR_ROLE[role], "?"):
            raise ErreurValidation("Le sexe de cette personne ne correspond pas à ce lien.", "lien")
        autre_role = "mere" if role == "pere" else "pere"
        if avant[f"{autre_role}_id"] == parent_id:
            raise ErreurValidation("Cette personne est déjà l'autre parent.", "lien")
    conn.execute(
        f"UPDATE personnes SET {role}_id = ?, modifie_le = ? WHERE id = ?",
        (parent_id, maintenant(), enfant_id),
    )
    apres = lire_personne(conn, enfant_id)
    journaliser(conn, "personnes", enfant_id, "lien_parent", avant, apres, origine)
    return apres


def creer_union(
    conn: sqlite3.Connection, personne1_id: int, personne2_id: int, donnees: object = None
) -> dict[str, Any]:
    """Unit deux personnes (mariage ou vie commune)."""
    if personne1_id == personne2_id:
        raise ErreurValidation("Une personne ne peut pas être unie à elle-même.", "lien")
    lire_personne(conn, personne1_id)
    lire_personne(conn, personne2_id)
    existante = conn.execute(
        "SELECT id FROM unions WHERE (personne1_id = ? AND personne2_id = ?)"
        " OR (personne1_id = ? AND personne2_id = ?)",
        (personne1_id, personne2_id, personne2_id, personne1_id),
    ).fetchone()
    if existante:
        raise ErreurValidation("Ces deux personnes sont déjà unies.", "lien")
    propre = valider_union(donnees or {})
    curseur = conn.execute(
        "INSERT INTO unions (personne1_id, personne2_id, date, precision, lieu) VALUES (?, ?, ?, ?, ?)",
        (personne1_id, personne2_id, propre["date"], propre["precision"], propre["lieu"]),
    )
    return lire_union(conn, int(curseur.lastrowid or 0))


def lire_union(conn: sqlite3.Connection, union_id: int) -> dict[str, Any]:
    """Une union par son numéro. Lève `Introuvable` si elle n'existe pas."""
    ligne = conn.execute("SELECT * FROM unions WHERE id = ?", (union_id,)).fetchone()
    if ligne is None:
        raise Introuvable(f"Union {union_id} introuvable.")
    return dict(ligne)


def modifier_union(conn: sqlite3.Connection, union_id: int, donnees: object) -> dict[str, Any]:
    """Change la date, la précision ou le lieu d'une union."""
    lire_union(conn, union_id)
    propre = valider_union(donnees)
    conn.execute(
        "UPDATE unions SET date = ?, precision = ?, lieu = ? WHERE id = ?",
        (propre["date"], propre["precision"], propre["lieu"], union_id),
    )
    return lire_union(conn, union_id)


def supprimer_union(conn: sqlite3.Connection, union_id: int) -> None:
    """Supprime une union, sans toucher aux deux personnes."""
    lire_union(conn, union_id)
    conn.execute("DELETE FROM unions WHERE id = ?", (union_id,))


def verifier_ajout_possible(personne: dict[str, Any], lien: str) -> None:
    """Refuse d'emblée un ajout qui ne pourrait pas aboutir (parent déjà connu, sexe inconnu)."""
    if lien not in config.LIENS:
        raise ErreurValidation("Lien de parenté inconnu.", "lien")
    if lien in _SEXE_PAR_ROLE and personne[f"{lien}_id"] is not None:
        raise ErreurValidation("Ce parent est déjà renseigné. Modifiez sa fiche ou détachez-le d'abord.", "lien")
    if lien == "enfant" and personne["sexe"] not in _ROLE_PAR_SEXE:
        raise ErreurValidation("Précisez d'abord si cette personne est un homme ou une femme.", "sexe")


def _exiger_parents_libres(enfant: dict[str, Any], parents_voulus: set[int | None]) -> None:
    """Rattacher un enfant existant ne doit jamais effacer un parent qu'il a déjà."""
    for role in _SEXE_PAR_ROLE:
        if enfant[f"{role}_id"] is not None and enfant[f"{role}_id"] not in parents_voulus:
            raise ErreurValidation(
                "Cette personne a déjà un autre parent dans l'arbre. Détachez-le d'abord sur sa fiche.", "lien"
            )


def ajouter_proche(
    conn: sqlite3.Connection,
    personne_id: int,
    lien: str,
    donnees: object = None,
    existant_id: int | None = None,
    autre_parent_id: int | None = None,
    sources: Iterable[object] = (),
    origine: str = "manuel",
) -> dict[str, Any]:
    """Ajoute un père, une mère, un conjoint ou un enfant à une personne.

    Le proche est créé à partir de `donnees`, ou repris d'une personne
    existante (`existant_id`) pour éviter les doublons.
    """
    personne = lire_personne(conn, personne_id)
    verifier_ajout_possible(personne, lien)

    if existant_id is not None:
        proche = lire_personne(conn, existant_id)
        if lien == "enfant":
            _exiger_parents_libres(proche, {personne_id, autre_parent_id})
    else:
        brut = dict(donnees) if isinstance(donnees, dict) else donnees
        if isinstance(brut, dict) and lien in _SEXE_PAR_ROLE:
            brut = {**brut, "sexe": _SEXE_PAR_ROLE[lien]}
        proche = creer_personne(conn, brut, origine, sources)

    if lien in _SEXE_PAR_ROLE:
        lier_parent(conn, personne_id, lien, proche["id"], origine)
    elif lien == "conjoint":
        creer_union(conn, personne_id, proche["id"])
    else:
        role = _ROLE_PAR_SEXE[personne["sexe"]]
        lier_parent(conn, proche["id"], role, personne_id, origine)
        if autre_parent_id is not None:
            autre_role = "mere" if role == "pere" else "pere"
            lier_parent(conn, proche["id"], autre_role, autre_parent_id, origine)
    return lire_personne(conn, proche["id"])


def ajouter_source(
    conn: sqlite3.Connection, personne_id: int, donnees: object, origine: str = "manuel"
) -> dict[str, Any]:
    """Joint un document à une fiche."""
    lire_personne(conn, personne_id)
    propre = valider_source(donnees)
    curseur = conn.execute(
        "INSERT INTO sources (personne_id, type, titre, url, reference, transcription, cree_le)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        (
            personne_id,
            propre["type"],
            propre["titre"],
            propre["url"],
            propre["reference"],
            propre["transcription"],
            maintenant(),
        ),
    )
    source_id = int(curseur.lastrowid or 0)
    source = dict(conn.execute("SELECT * FROM sources WHERE id = ?", (source_id,)).fetchone())
    journaliser(conn, "sources", source_id, "creation", None, source, origine)
    return source


def supprimer_source(conn: sqlite3.Connection, source_id: int, origine: str = "manuel") -> None:
    """Retire un document, sauf s'il est la seule preuve d'une fiche « vérifiée »."""
    ligne = conn.execute("SELECT * FROM sources WHERE id = ?", (source_id,)).fetchone()
    if ligne is None:
        raise Introuvable(f"Source {source_id} introuvable.")
    conn.execute("DELETE FROM sources WHERE id = ?", (source_id,))
    try:
        _exiger_preuve(conn, lire_personne(conn, ligne["personne_id"]))
    except ErreurValidation as erreur:
        raise ErreurValidation(
            "C'est le seul acte qui justifie le statut « vérifié » : changez d'abord le statut.", "statut"
        ) from erreur
    journaliser(conn, "sources", source_id, "suppression", dict(ligne), None, origine)


def lire_racine(conn: sqlite3.Connection) -> int | None:
    """Numéro de la personne qui sert de point de départ, ou None."""
    ligne = conn.execute("SELECT valeur FROM reglages WHERE cle = 'racine_id'").fetchone()
    return int(ligne["valeur"]) if ligne else None


def definir_racine(conn: sqlite3.Connection, personne_id: int) -> int:
    """Choisit la personne qui sert de point de départ à l'arbre."""
    lire_personne(conn, personne_id)
    conn.execute(
        "INSERT INTO reglages (cle, valeur) VALUES ('racine_id', ?)"
        " ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur",
        (str(personne_id),),
    )
    return personne_id


def lire_arbre(conn: sqlite3.Connection) -> dict[str, Any]:
    """Tout l'arbre en une fois : il reste petit (quelques centaines de personnes)."""
    nb_sources = {
        ligne["personne_id"]: ligne["nb"]
        for ligne in conn.execute("SELECT personne_id, COUNT(*) AS nb FROM sources GROUP BY personne_id")
    }
    personnes = [
        {**_vers_personne(ligne), "nb_sources": nb_sources.get(ligne["id"], 0)}
        for ligne in conn.execute("SELECT * FROM personnes ORDER BY id")
    ]
    unions = [dict(ligne) for ligne in conn.execute("SELECT * FROM unions ORDER BY id")]
    return {"personnes": personnes, "unions": unions, "racine_id": lire_racine(conn)}


def detail_personne(conn: sqlite3.Connection, personne_id: int) -> dict[str, Any]:
    """Fiche complète : champs, documents et souvenirs publiés."""
    souvenirs = conn.execute(
        "SELECT * FROM souvenirs WHERE personne_id = ? AND statut = 'publie' AND type = 'souvenir' ORDER BY id DESC",
        (personne_id,),
    )
    return {
        **lire_personne(conn, personne_id),
        "sources": lire_sources(conn, personne_id),
        "souvenirs": [dict(ligne) for ligne in souvenirs],
    }


def frontiere(conn: sqlite3.Connection) -> dict[str, list[dict[str, Any]]]:
    """Où chercher ensuite : ancêtres sans parents connus, puis ancêtres non vérifiés.

    Parcourt l'ascendance de la personne racine, génération par génération.
    """
    racine_id = lire_racine(conn)
    if racine_id is None:
        return {"parents_manquants": [], "a_verifier": []}
    parents_manquants: list[dict[str, Any]] = []
    a_verifier: list[dict[str, Any]] = []
    generation, courants, vus = 0, [racine_id], {racine_id}
    while courants:
        suivants: list[int] = []
        for personne_id in courants:
            personne = lire_personne(conn, personne_id)
            resume = {
                champ: personne[champ]
                for champ in ("id", "prenoms", "nom", "naissance_date", "naissance_lieu", "statut")
            }
            manquants = [role for role in ("pere", "mere") if personne[f"{role}_id"] is None]
            if manquants:
                parents_manquants.append({**resume, "generation": generation, "manquants": manquants})
            if personne["statut"] != "verifie":
                a_verifier.append({**resume, "generation": generation})
            for role in ("pere", "mere"):
                parent_id = personne[f"{role}_id"]
                if parent_id is not None and parent_id not in vus:
                    vus.add(parent_id)
                    suivants.append(parent_id)
        generation, courants = generation + 1, suivants
    return {"parents_manquants": parents_manquants, "a_verifier": a_verifier}
