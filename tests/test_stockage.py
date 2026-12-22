"""Tests du stockage et des règles de preuve (unittest, compatible pytest)."""

import tempfile
import unittest
from pathlib import Path

from arbre import gedcom, propositions, souvenirs, stockage
from arbre.dates import depuis_compact, est_avant, normaliser_date
from arbre.validation import ErreurValidation

ACTE = {"type": "acte_mariage", "titre": "Acte de mariage, 1862", "url": "https://archives.example/acte/1"}


class BaseTemporaire(unittest.TestCase):
    def setUp(self) -> None:
        self._dossier = tempfile.TemporaryDirectory()
        self.addCleanup(self._dossier.cleanup)
        self.depot = stockage.Depot(Path(self._dossier.name) / "test.sqlite")

    def creer(self, **champs: object) -> dict:
        with self.depot.transaction() as conn:
            return stockage.creer_personne(conn, {"prenoms": "Jean", "nom": "Martin", "sexe": "H", **champs})


class TestDates(unittest.TestCase):
    def test_dates_partielles_acceptees(self) -> None:
        for valeur in ("1836", "1836-03", "1836-03-20"):
            self.assertEqual(normaliser_date(valeur), valeur)
        self.assertIsNone(normaliser_date("  "))

    def test_dates_invalides_refusees(self) -> None:
        for valeur in ("20/03/1836", "1836-13", "1836-02-30", "0999", "3000", "١٨٥٠"):
            with self.assertRaises(ValueError, msg=valeur):
                normaliser_date(valeur)

    def test_comparaison_sur_la_precision_commune(self) -> None:
        self.assertTrue(est_avant("1835-12-31", "1836"))
        self.assertFalse(est_avant("1836-03-20", "1836"))

    def test_format_compact_matchid(self) -> None:
        self.assertEqual(depuis_compact("19321129"), "1932-11-29")
        self.assertEqual(depuis_compact("19320000"), "1932")
        self.assertIsNone(depuis_compact("inconnu"))


class TestPersonnes(BaseTemporaire):
    def test_creation_et_lecture(self) -> None:
        personne = self.creer(naissance_date="1834", naissance_precision="vers")
        self.assertEqual(personne["statut"], "a_completer")
        self.assertFalse(personne["vivant"])

    def test_nom_ou_prenom_obligatoire(self) -> None:
        with self.assertRaises(ErreurValidation):
            self.creer(prenoms="", nom="")

    def test_deces_avant_naissance_refuse(self) -> None:
        with self.assertRaises(ErreurValidation):
            self.creer(naissance_date="1900", deces_date="1899-12-31")

    def test_personne_trop_ancienne_ecartee(self) -> None:
        with self.assertRaises(ErreurValidation):
            self.creer(naissance_date="1540")

    def test_champ_inconnu_refuse(self) -> None:
        with self.assertRaises(ErreurValidation):
            self.creer(pere_id=3)

    def test_verifie_exige_un_acte(self) -> None:
        personne = self.creer()
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            stockage.modifier_personne(conn, personne["id"], {"statut": "verifie"})
        with self.depot.transaction() as conn:
            stockage.ajouter_source(conn, personne["id"], ACTE)
            modifiee = stockage.modifier_personne(conn, personne["id"], {"statut": "verifie"})
        self.assertEqual(modifiee["statut"], "verifie")

    def test_un_arbre_en_ligne_ne_prouve_rien(self) -> None:
        personne = self.creer()
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            stockage.ajouter_source(
                conn, personne["id"], {"type": "arbre_en_ligne", "titre": "Arbre", "url": "https://exemple.org/a"}
            )
            stockage.modifier_personne(conn, personne["id"], {"statut": "verifie"})

    def test_dernier_acte_d_un_verifie_protege(self) -> None:
        personne = self.creer()
        with self.depot.transaction() as conn:
            source = stockage.ajouter_source(conn, personne["id"], ACTE)
            stockage.modifier_personne(conn, personne["id"], {"statut": "verifie"})
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            stockage.supprimer_source(conn, source["id"])

    def test_modification_journalisee(self) -> None:
        personne = self.creer(deces_date="1902")
        with self.depot.transaction() as conn:
            stockage.modifier_personne(conn, personne["id"], {"deces_date": None}, origine="script")
            ligne = conn.execute(
                "SELECT avant, origine FROM historique WHERE action = 'modification'"
            ).fetchone()
        self.assertIn('"deces_date": "1902"', ligne["avant"])
        self.assertEqual(ligne["origine"], "script")


class TestLiens(BaseTemporaire):
    def test_ajout_des_parents_force_le_sexe(self) -> None:
        enfant = self.creer()
        with self.depot.transaction() as conn:
            mere = stockage.ajouter_proche(conn, enfant["id"], "mere", {"prenoms": "Marie", "sexe": "?"})
            relu = stockage.lire_personne(conn, enfant["id"])
        self.assertEqual(mere["sexe"], "F")
        self.assertEqual(relu["mere_id"], mere["id"])

    def test_parent_deja_renseigne(self) -> None:
        enfant = self.creer()
        with self.depot.transaction() as conn:
            stockage.ajouter_proche(conn, enfant["id"], "pere", {"prenoms": "Paul"})
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            stockage.ajouter_proche(conn, enfant["id"], "pere", {"prenoms": "Pierre"})

    def test_boucle_de_parente_refusee(self) -> None:
        grand_pere = self.creer(prenoms="Louis")
        with self.depot.transaction() as conn:
            fils = stockage.ajouter_proche(conn, grand_pere["id"], "enfant", {"prenoms": "Paul", "sexe": "H"})
            petit_fils = stockage.ajouter_proche(conn, fils["id"], "enfant", {"prenoms": "Luc", "sexe": "H"})
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            stockage.lier_parent(conn, grand_pere["id"], "pere", petit_fils["id"])

    def test_enfant_avec_autre_parent_et_conjoint(self) -> None:
        pere = self.creer()
        with self.depot.transaction() as conn:
            mere = stockage.ajouter_proche(conn, pere["id"], "conjoint", {"prenoms": "Anne", "sexe": "F"})
            enfant = stockage.ajouter_proche(
                conn, pere["id"], "enfant", {"prenoms": "Lucie", "sexe": "F"}, autre_parent_id=mere["id"]
            )
            arbre = stockage.lire_arbre(conn)
        self.assertEqual((enfant["pere_id"], enfant["mere_id"]), (pere["id"], mere["id"]))
        self.assertEqual(len(arbre["unions"]), 1)

    def test_suppression_detache_les_enfants(self) -> None:
        enfant = self.creer()
        with self.depot.transaction() as conn:
            pere = stockage.ajouter_proche(conn, enfant["id"], "pere", {"prenoms": "Paul"})
            stockage.supprimer_personne(conn, pere["id"])
            self.assertIsNone(stockage.lire_personne(conn, enfant["id"])["pere_id"])

    def test_frontiere_par_generation(self) -> None:
        racine = self.creer()
        with self.depot.transaction() as conn:
            stockage.definir_racine(conn, racine["id"])
            pere = stockage.ajouter_proche(conn, racine["id"], "pere", {"prenoms": "Paul"})
            frontiere = stockage.frontiere(conn)
        manquants = {(ligne["id"], ligne["generation"]): ligne["manquants"] for ligne in frontiere["parents_manquants"]}
        self.assertEqual(manquants[(racine["id"], 0)], ["mere"])
        self.assertEqual(manquants[(pere["id"], 1)], ["pere", "mere"])


class TestPropositions(BaseTemporaire):
    def _ajout_pere(self, personne_id: int, **surcharge: object) -> dict:
        return {
            "type": "ajout_proche",
            "personne_id": personne_id,
            "justification": "Acte de mariage : « fils de Paul Martin, tisserand ».",
            "contenu": {
                "lien": "pere",
                "personne": {"prenoms": "Paul", "nom": "Martin", "statut": "verifie", "profession": "tisserand"},
                "sources": [ACTE],
                **surcharge,
            },
        }

    def test_rien_n_entre_sans_validation(self) -> None:
        enfant = self.creer()
        with self.depot.transaction() as conn:
            proposition = propositions.creer(conn, self._ajout_pere(enfant["id"]))
            self.assertIsNone(stockage.lire_personne(conn, enfant["id"])["pere_id"])
            propositions.accepter(conn, proposition["id"])
            pere_id = stockage.lire_personne(conn, enfant["id"])["pere_id"]
            pere = stockage.detail_personne(conn, pere_id)
        self.assertEqual(pere["statut"], "verifie")
        self.assertEqual(len(pere["sources"]), 1)

    def test_verifie_sans_acte_refuse_des_le_depot(self) -> None:
        enfant = self.creer()
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            propositions.creer(conn, self._ajout_pere(enfant["id"], sources=[]))

    def test_rejet_puis_traitement_unique(self) -> None:
        enfant = self.creer()
        with self.depot.transaction() as conn:
            proposition = propositions.creer(conn, self._ajout_pere(enfant["id"]))
            propositions.rejeter(conn, proposition["id"])
            self.assertEqual(propositions.lister(conn), [])
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            propositions.accepter(conn, proposition["id"])

    def test_modification_avec_source(self) -> None:
        personne = self.creer(vivant=True)
        brouillon = {
            "type": "modification",
            "personne_id": personne["id"],
            "contenu": {"champs": {"deces_date": "1992-05-01", "vivant": False}, "sources": []},
        }
        with self.depot.transaction() as conn:
            proposition = propositions.creer(conn, brouillon)
            propositions.accepter(conn, proposition["id"])
            self.assertEqual(stockage.lire_personne(conn, personne["id"])["deces_date"], "1992-05-01")


class TestSouvenirsEtExport(BaseTemporaire):
    def test_souvenir_puis_publication(self) -> None:
        personne = self.creer()
        with self.depot.transaction() as conn:
            souvenir = souvenirs.ajouter(conn, personne["id"], {"texte": "Il tenait un café.", "auteur": "Hélène"})
            self.assertEqual(len(souvenirs.lister(conn)), 1)
            souvenirs.changer_statut(conn, souvenir["id"], "publie")
            self.assertEqual(souvenirs.lister(conn), [])

    def test_souvenir_vide_refuse(self) -> None:
        personne = self.creer()
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            souvenirs.ajouter(conn, personne["id"], {"texte": "   "})

    def test_meme_personne_pere_et_mere_refusee(self) -> None:
        enfant = self.creer()
        parent = self.creer(prenoms="Claude", sexe="?")
        with self.depot.transaction() as conn:
            stockage.lier_parent(conn, enfant["id"], "pere", parent["id"])
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            stockage.lier_parent(conn, enfant["id"], "mere", parent["id"])

    def test_export_gedcom(self) -> None:
        pere = self.creer(naissance_date="1836-03-20", naissance_precision="vers", naissance_lieu="Cholet")
        with self.depot.transaction() as conn:
            mere = stockage.ajouter_proche(conn, pere["id"], "conjoint", {"prenoms": "Anne", "sexe": "F"})
            stockage.ajouter_proche(conn, pere["id"], "enfant", {"prenoms": "Luc", "sexe": "H"}, autre_parent_id=mere["id"])
            texte = gedcom.exporter(stockage.lire_arbre(conn))
        self.assertIn("1 NAME Jean /Martin/", texte)
        self.assertIn("2 DATE ABT 20 MAR 1836", texte)
        self.assertIn(f"1 HUSB @I{pere['id']}@", texte)
        self.assertIn(f"1 WIFE @I{mere['id']}@", texte)
        self.assertEqual(texte.count(" FAM\n"), 1)
        self.assertTrue(texte.endswith("0 TRLR\n"))

    def test_export_gedcom_neutralise_les_caracteres_reserves(self) -> None:
        self.creer(prenoms="Jean/Paul", nom="Mar/tin", profession="@I1@ tisserand", notes="ligne 1\n0 TRLR")
        with self.depot.transaction() as conn:
            texte = gedcom.exporter(stockage.lire_arbre(conn))
        self.assertIn("1 NAME Jean Paul /Mar tin/", texte)
        self.assertIn("1 OCCU @@I1@@ tisserand", texte)
        self.assertEqual(texte.count("0 TRLR"), 2)  # celui de la note reste sur sa ligne NOTE
        self.assertIn("1 NOTE ligne 1 0 TRLR", texte)

    def test_lien_avec_identifiant_refuse(self) -> None:
        personne = self.creer()
        for url in ("https://archives@evil.example/acte", "javascript:alert(1)", "https://"):
            with self.depot.transaction() as conn, self.assertRaises(ErreurValidation, msg=url):
                stockage.ajouter_source(conn, personne["id"], {"type": "autre", "titre": "Acte", "url": url})


if __name__ == "__main__":
    unittest.main()
