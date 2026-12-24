"""Crée une base de démonstration (famille fictive) : python3 scripts/creer_demo.py

Sert à essayer l'application sans toucher au véritable arbre (donnees/arbre.sqlite).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from arbre import propositions, souvenirs, stockage  # noqa: E402

CHEMIN = Path(__file__).resolve().parent.parent / "donnees" / "demo.sqlite"
ACTE = {"type": "acte_mariage", "titre": "Acte de mariage, Cholet, 1921", "reference": "Exemple fictif, vue 12"}


def principal() -> None:
    """Recrée la base de démonstration à partir de zéro."""
    CHEMIN.unlink(missing_ok=True)
    depot = stockage.Depot(CHEMIN)
    with depot.transaction() as conn:
        def proche(personne: dict, lien: str, **champs: object) -> dict:
            """Ajoute un proche « connu par la famille », sauf statut contraire."""
            return stockage.ajouter_proche(conn, personne["id"], lien, {"statut": "famille", **champs})

        camille = stockage.creer_personne(conn, {
            "prenoms": "Camille", "nom": "Dupont", "sexe": "F", "naissance_date": "1978-06-14",
            "naissance_lieu": "Angers", "vivant": True, "statut": "famille", "profession": "Professeure",
        })
        stockage.definir_racine(conn, camille["id"])
        pere = proche(camille, "pere", prenoms="Bernard", nom="Dupont", naissance_date="1948-02-03",
                      naissance_lieu="Cholet", deces_date="2015-11-20", deces_lieu="Angers", profession="Menuisier")
        mere = proche(camille, "mere", prenoms="Hélène", nom="Moreau", naissance_date="1951-09-30",
                      naissance_lieu="Saumur", vivant=True)
        stockage.creer_union(conn, pere["id"], mere["id"], {"date": "1974-07-06", "lieu": "Saumur"})
        julien = proche(pere, "enfant", prenoms="Julien", nom="Dupont", sexe="H", naissance_date="1981", vivant=True)
        stockage.lier_parent(conn, julien["id"], "mere", mere["id"])
        gp = proche(pere, "pere", prenoms="Marcel", nom="Dupont", naissance_date="1921", naissance_precision="vers",
                    naissance_lieu="Cholet", deces_date="1994", profession="Tisserand")
        gm = proche(pere, "mere", prenoms="Odette", nom="Lefèvre", naissance_date="1924-05-11", naissance_lieu="Nantes",
                    deces_date="2010-01-08", deces_lieu="Cholet")
        stockage.creer_union(conn, gp["id"], gm["id"], {"date": "1946", "lieu": "Cholet"})
        agp = stockage.ajouter_proche(conn, gp["id"], "pere", {
            "prenoms": "Auguste", "nom": "Dupont", "naissance_date": "1893-03-20", "naissance_lieu": "Le May-sur-Èvre",
            "deces_date": "1961", "profession": "Cultivateur", "statut": "verifie",
        }, sources=[ACTE])
        proche(gp, "mere", prenoms="Léontine", nom="Brossard", naissance_date="1897", statut="arbre_en_ligne")
        proche(agp, "pere", prenoms="Pierre", nom="Dupont", naissance_date="1860", naissance_precision="vers",
               statut="arbre_en_ligne")
        gpm = proche(mere, "pere", prenoms="Raymond", nom="Moreau", naissance_date="1920", naissance_lieu="Tours",
                     deces_date="1988", deces_lieu="Saumur")
        proche(mere, "mere", prenoms="Simone", nom="Girard", naissance_date="1925", naissance_lieu="Poitiers",
               statut="a_completer")
        proche(gpm, "mere", prenoms="Eugénie", nom="Martin", naissance_date="1895", naissance_precision="vers",
               statut="a_completer")
        mari = proche(camille, "conjoint", prenoms="Thomas", nom="Renaud", sexe="H", naissance_date="1976",
                      naissance_lieu="Quimper", vivant=True)
        for prenom, annee, sexe in (("Louise", "2006", "F"), ("Arthur", "2009", "H")):
            stockage.ajouter_proche(conn, camille["id"], "enfant", {
                "prenoms": prenom, "nom": "Renaud", "sexe": sexe, "naissance_date": annee, "vivant": True,
                "statut": "famille",
            }, autre_parent_id=mari["id"])
        souvenirs.ajouter(conn, gp["id"], {"auteur": "Hélène", "texte": "Il sifflait toujours en rentrant de l'atelier."})
        propositions.creer(conn, {
            "type": "ajout_proche", "personne_id": gm["id"], "origine": "ia",
            "justification": "Acte de naissance d'Odette : « fille de Jules Lefèvre, sabotier, âgé de 31 ans ».",
            "contenu": {
                "lien": "pere",
                "personne": {"prenoms": "Jules", "nom": "Lefèvre", "naissance_date": "1893", "naissance_precision": "vers",
                             "profession": "Sabotier", "statut": "verifie"},
                "sources": [{"type": "acte_naissance", "titre": "Acte de naissance d'Odette Lefèvre, 1924",
                             "reference": "Exemple fictif, vue 87"}],
            },
        })
    sys.stdout.write(f"Base de démonstration créée : {CHEMIN}\n")


if __name__ == "__main__":
    principal()
