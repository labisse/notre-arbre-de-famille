"""Tests de l'import d'un lot familial (document de famille transcrit en JSON)."""

import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from arbre import cli, lot, stockage
from arbre.validation import ErreurValidation

SOURCE = {"type": "temoignage_famille", "titre": "Tableau de famille", "reference": "donnees/documents/tableau.xlsx"}


def lot_exemple(racine_id: int) -> dict:
    return {
        "sources": {"tableau": SOURCE},
        "personnes": [
            {"cle": "camille", "id": racine_id, "attendu": {"nom": "dupont", "annee": 1978}},
            {"cle": "bernard", "prenoms": "Bernard", "nom": "Dupont", "sexe": "H", "naissance_date": "1948", "sources": ["tableau"]},
            {"cle": "helene", "prenoms": "Hélène", "nom": "Moreau", "sexe": "F", "vivant": True, "sources": ["tableau"]},
            {"cle": "paul", "prenoms": "Paul", "nom": "Dupont", "sexe": "H", "naissance_date": "1980"},
        ],
        "familles": [
            {"pere": "bernard", "mere": "helene", "union": {"date": "1975", "lieu": "Cholet"}, "enfants": ["camille", "paul"]}
        ],
    }


class BaseLot(unittest.TestCase):
    def setUp(self) -> None:
        self._dossier = tempfile.TemporaryDirectory()
        self.addCleanup(self._dossier.cleanup)
        self.dossier = Path(self._dossier.name)
        self.depot = stockage.Depot(self.dossier / "test.sqlite")
        with self.depot.transaction() as conn:
            camille = stockage.creer_personne(
                conn, {"prenoms": "Camille", "nom": "dupont", "sexe": "F", "vivant": True, "naissance_date": "1978-06-14"}
            )
            stockage.definir_racine(conn, camille["id"])
        self.racine_id = camille["id"]

    def importer(self, contenu: object) -> dict:
        with self.depot.transaction() as conn:
            return lot.importer(conn, contenu)

    def personnes(self) -> dict[str, dict]:
        with self.depot.transaction(ecriture=False) as conn:
            return {personne["prenoms"]: personne for personne in stockage.lire_arbre(conn)["personnes"]}

    def refuse(self, contenu: object, extrait: str) -> None:
        with self.assertRaises(ErreurValidation) as contexte:
            self.importer(contenu)
        self.assertIn(extrait, contexte.exception.message)
        self.assertEqual(len(self.personnes()), 1, "un lot refusé ne doit rien laisser dans l'arbre")


class TestImport(BaseLot):
    def test_cree_les_personnes_et_les_relie(self) -> None:
        bilan = self.importer(lot_exemple(self.racine_id))
        self.assertEqual((bilan["creees"], bilan["reprises"], bilan["unions"]), (3, 1, 1))
        personnes = self.personnes()
        camille, bernard, helene, paul = (personnes[p] for p in ("Camille", "Bernard", "Hélène", "Paul"))
        self.assertEqual((camille["pere_id"], camille["mere_id"]), (bernard["id"], helene["id"]))
        self.assertEqual((paul["pere_id"], paul["mere_id"]), (bernard["id"], helene["id"]))
        self.assertEqual(bernard["statut"], "famille")
        self.assertEqual(camille["prenoms"], "Camille", "une fiche déjà saisie n'est pas réécrite")
        with self.depot.transaction(ecriture=False) as conn:
            arbre = stockage.lire_arbre(conn)
            sources = stockage.lire_sources(conn, bernard["id"])
        self.assertEqual([(u["date"], u["lieu"]) for u in arbre["unions"]], [("1975", "Cholet")])
        self.assertEqual([s["titre"] for s in sources], ["Tableau de famille"])
        self.assertEqual(arbre["racine_id"], self.racine_id)

    def test_un_seul_parent_connu(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["familles"] = [{"mere": "helene", "enfants": ["camille"]}]
        bilan = self.importer(contenu)
        self.assertEqual(bilan["unions"], 0)
        personnes = self.personnes()
        self.assertEqual(personnes["Camille"]["mere_id"], personnes["Hélène"]["id"])
        self.assertIsNone(personnes["Camille"]["pere_id"])

    def test_couple_sans_enfant(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["familles"] = [{"pere": "bernard", "mere": "helene"}]
        self.assertEqual(self.importer(contenu)["unions"], 1)

    def test_le_statut_verifie_reste_soumis_a_la_preuve(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["personnes"][1]["statut"] = "verifie"
        self.refuse(contenu, "Bernard")


class TestRefus(BaseLot):
    def test_fiche_existante_qui_ne_correspond_pas(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["personnes"][0]["attendu"] = {"nom": "martin", "annee": 1978}
        self.refuse(contenu, "ne correspond pas")

    def test_fiche_existante_sans_controle(self) -> None:
        contenu = lot_exemple(self.racine_id)
        del contenu["personnes"][0]["attendu"]
        self.refuse(contenu, "attendu")

    def test_doublon_d_une_personne_deja_dans_l_arbre(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["personnes"].append({"cle": "double", "prenoms": "camille", "nom": "Dupont", "naissance_date": "1978-06-14"})
        self.refuse(contenu, "déjà dans l'arbre")

    def test_second_import_du_meme_lot(self) -> None:
        self.importer(lot_exemple(self.racine_id))
        with self.assertRaises(ErreurValidation) as contexte:
            self.importer(lot_exemple(self.racine_id))
        self.assertIn("déjà dans l'arbre", contexte.exception.message)
        self.assertEqual(len(self.personnes()), 4)

    def test_second_import_d_un_lot_sans_dates(self) -> None:
        contenu = {
            "personnes": [
                {"cle": "a", "prenoms": "Louis", "nom": "Roy", "sexe": "H"},
                {"cle": "b", "prenoms": "Louis", "nom": "Roy", "sexe": "H"},
            ],
            "familles": [{"pere": "a", "enfants": ["b"]}],
        }
        self.assertEqual(self.importer(contenu)["creees"], 2, "deux homonymes sans date dans un même lot")
        with self.assertRaises(ErreurValidation) as contexte:
            self.importer(contenu)
        self.assertIn("déjà dans l'arbre", contexte.exception.message)
        with self.depot.transaction(ecriture=False) as conn:
            self.assertEqual(len(stockage.lire_arbre(conn)["personnes"]), 3)

    def test_cle_inconnue_dans_une_famille(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["familles"][0]["enfants"].append("inconnu")
        self.refuse(contenu, "inconnu")

    def test_cle_en_double(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["personnes"].append({"cle": "paul", "prenoms": "Autre", "nom": "Dupont"})
        self.refuse(contenu, "paul")

    def test_source_inconnue(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["personnes"][1]["sources"] = ["absente"]
        self.refuse(contenu, "absente")

    def test_enfant_qui_a_deja_un_autre_pere(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["personnes"].append({"cle": "marcel", "prenoms": "Marcel", "nom": "Dupont", "sexe": "H"})
        contenu["familles"].append({"pere": "marcel", "enfants": ["paul"]})
        self.refuse(contenu, "déjà un autre père")

    def test_sexe_incompatible_avec_le_role(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["familles"] = [{"pere": "helene", "enfants": ["paul"]}]
        self.refuse(contenu, "Hélène")

    def test_meme_personne_pere_et_mere(self) -> None:
        contenu = lot_exemple(self.racine_id)
        contenu["familles"] = [{"pere": "bernard", "mere": "bernard", "enfants": ["paul"]}]
        self.refuse(contenu, "à la fois")

    def test_lots_mal_formes(self) -> None:
        for contenu in (None, [], {"personnes": "x"}, {"personnes": [], "familles": []}, {"personnes": [{"prenoms": "Sans clé"}]}):
            with self.subTest(contenu=contenu):
                with self.assertRaises(ErreurValidation):
                    self.importer(contenu)
        contenu = lot_exemple(self.racine_id)
        contenu["familles"] = [{"enfants": ["paul"]}]
        self.refuse(contenu, "père ou une mère")

    def test_types_inattendus(self) -> None:
        def avec(chemin: tuple, valeur: object) -> dict:
            contenu = lot_exemple(self.racine_id)
            cible = contenu
            for etape in chemin[:-1]:
                cible = cible[etape]
            cible[chemin[-1]] = valeur
            return contenu

        cas = [
            (("familles", 0, "pere"), ["bernard"]),
            (("familles", 0, "enfants"), "paul"),
            (("familles", 0, "enfants"), [["paul"]]),
            (("familles", 0, "union"), "1975"),
            (("personnes", 1, "sources"), "tableau"),
            (("personnes", 1, "sources"), [{}]),
            (("personnes", 0, "id"), "1"),
            (("personnes", 0, "id"), True),
            (("personnes", 0, "id"), 10**30),
            (("sources",), ["tableau"]),
            (("sources", "tableau"), "texte"),
        ]
        for chemin, valeur in cas:
            with self.subTest(chemin=chemin, valeur=valeur):
                with self.assertRaises(ErreurValidation):
                    self.importer(avec(chemin, valeur))
                self.assertEqual(len(self.personnes()), 1)


class TestCommande(BaseLot):
    def lancer(self, *arguments: str) -> tuple[int, str, str]:
        fichier = self.dossier / "lot.json"
        fichier.write_text(json.dumps(lot_exemple(self.racine_id)), encoding="utf-8")
        sortie, erreurs = io.StringIO(), io.StringIO()
        with redirect_stdout(sortie), redirect_stderr(erreurs):
            code = cli.principal(["--base", str(self.depot.chemin), "importer", str(fichier), *arguments])
        return code, sortie.getvalue(), erreurs.getvalue()

    def test_par_defaut_rien_n_est_ecrit(self) -> None:
        code, sortie, _ = self.lancer()
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(sortie)["creees"], 3)
        self.assertFalse(json.loads(sortie)["applique"])
        self.assertEqual(len(self.personnes()), 1)
        self.assertEqual(list(self.dossier.glob("sauvegardes/*")), [])

    def test_appliquer_ecrit_apres_une_sauvegarde(self) -> None:
        code, sortie, _ = self.lancer("--appliquer")
        self.assertEqual(code, 0)
        bilan = json.loads(sortie)
        self.assertTrue(bilan["applique"])
        self.assertEqual(len(self.personnes()), 4)
        sauvegarde = Path(bilan["sauvegarde"])
        self.assertTrue(sauvegarde.is_file())
        with stockage.Depot(sauvegarde).transaction(ecriture=False) as conn:
            self.assertEqual(len(stockage.lire_arbre(conn)["personnes"]), 1)

    def test_lot_refuse(self) -> None:
        self.lancer("--appliquer")
        code, _, erreurs = self.lancer("--appliquer")
        self.assertEqual(code, 1)
        self.assertIn("déjà dans l'arbre", erreurs)
        self.assertEqual(len(self.personnes()), 4)
        self.assertEqual(len(list(self.dossier.glob("sauvegardes/*"))), 1, "pas de copie pour un lot refusé")


if __name__ == "__main__":
    unittest.main()
