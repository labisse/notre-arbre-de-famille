"""Export GEDCOM 5.5.1, pour réimporter l'arbre dans Geneanet, Heredis, Gramps, etc."""

from typing import Any

_MOIS = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
_PREFIXES = {"exacte": "", "vers": "ABT ", "avant": "BEF ", "apres": "AFT "}
_SEXES = {"H": "M", "F": "F", "?": "U"}


def date_gedcom(date: str | None, precision: str = "exacte") -> str:
    """« 1836-03-20 », « vers » -> « ABT 20 MAR 1836 »."""
    if not date:
        return ""
    parties = date.split("-")
    morceaux = [parties[0]]
    if len(parties) > 1:
        morceaux.insert(0, _MOIS[int(parties[1]) - 1])
    if len(parties) > 2:
        morceaux.insert(0, str(int(parties[2])))
    return _PREFIXES.get(precision, "") + " ".join(morceaux)


def _propre(texte: str) -> str:
    """Sur une seule ligne, et sans « @ » isolé (réservé aux renvois en GEDCOM)."""
    return " ".join(str(texte).split()).replace("@", "@@")


def _nom(texte: str) -> str:
    """Le « / » délimite le nom de famille en GEDCOM : il ne doit pas apparaître dans un nom."""
    return _propre(str(texte).replace("/", " "))


def _evenement(balise: str, date: str | None, precision: str, lieu: str) -> list[str]:
    if not date and not lieu:
        return []
    lignes = [f"1 {balise}"]
    if date:
        lignes.append(f"2 DATE {date_gedcom(date, precision)}")
    if lieu:
        lignes.append(f"2 PLAC {_propre(lieu)}")
    return lignes


def _familles(arbre: dict[str, Any]) -> list[dict[str, Any]]:
    """Regroupe les enfants par couple de parents, et y rattache les unions."""
    sexes = {personne["id"]: personne["sexe"] for personne in arbre["personnes"]}
    familles: dict[tuple[int | None, int | None], dict[str, Any]] = {}
    for personne in arbre["personnes"]:
        cle = (personne["pere_id"], personne["mere_id"])
        if cle != (None, None):
            familles.setdefault(cle, {"pere": cle[0], "mere": cle[1], "enfants": [], "union": None})
            familles[cle]["enfants"].append(personne["id"])
    for union in arbre["unions"]:
        un, deux = union["personne1_id"], union["personne2_id"]
        pere, mere = (deux, un) if sexes.get(un) == "F" or sexes.get(deux) == "H" else (un, deux)
        famille = familles.setdefault((pere, mere), {"pere": pere, "mere": mere, "enfants": [], "union": None})
        famille["union"] = union
    return list(familles.values())


def exporter(arbre: dict[str, Any]) -> str:
    """Construit le fichier GEDCOM complet à partir de `stockage.lire_arbre`."""
    familles = _familles(arbre)
    famille_enfant: dict[int, int] = {}
    familles_conjoint: dict[int, list[int]] = {}
    for numero, famille in enumerate(familles, start=1):
        for enfant in famille["enfants"]:
            famille_enfant[enfant] = numero
        for parent in (famille["pere"], famille["mere"]):
            if parent is not None:
                familles_conjoint.setdefault(parent, []).append(numero)

    lignes = ["0 HEAD", "1 SOUR ARBRE_FAMILIAL", "1 GEDC", "2 VERS 5.5.1", "2 FORM LINEAGE-LINKED", "1 CHAR UTF-8"]
    for personne in arbre["personnes"]:
        identifiant = personne["id"]
        lignes.append(f"0 @I{identifiant}@ INDI")
        lignes.append(f"1 NAME {_nom(personne['prenoms'])} /{_nom(personne['nom'])}/")
        lignes.append(f"1 SEX {_SEXES[personne['sexe']]}")
        lignes += _evenement(
            "BIRT", personne["naissance_date"], personne["naissance_precision"], personne["naissance_lieu"]
        )
        lignes += _evenement("DEAT", personne["deces_date"], personne["deces_precision"], personne["deces_lieu"])
        if personne["profession"]:
            lignes.append(f"1 OCCU {_propre(personne['profession'])}")
        if personne["notes"]:
            lignes.append(f"1 NOTE {_propre(personne['notes'])[:240]}")
        if identifiant in famille_enfant:
            lignes.append(f"1 FAMC @F{famille_enfant[identifiant]}@")
        lignes += [f"1 FAMS @F{numero}@" for numero in familles_conjoint.get(identifiant, [])]
    for numero, famille in enumerate(familles, start=1):
        lignes.append(f"0 @F{numero}@ FAM")
        if famille["pere"] is not None:
            lignes.append(f"1 HUSB @I{famille['pere']}@")
        if famille["mere"] is not None:
            lignes.append(f"1 WIFE @I{famille['mere']}@")
        union = famille["union"]
        if union:
            lignes += _evenement("MARR", union["date"], union["precision"], union["lieu"]) or ["1 MARR"]
        lignes += [f"1 CHIL @I{enfant}@" for enfant in famille["enfants"]]
    lignes.append("0 TRLR")
    return "\n".join(lignes) + "\n"
