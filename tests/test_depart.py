"""Tests de la saisie groupée du point de départ (soi, parents, grands-parents)."""

import tempfile
import unittest
from pathlib import Path

from arbre import api, depart, stockage
from arbre.validation import ErreurValidation


class BaseDepart(unittest.TestCase):
    def setUp(self) -> None:
        self._dossier = tempfile.TemporaryDirectory()
        self.addCleanup(self._dossier.cleanup)
        self.depot = stockage.Depot(Path(self._dossier.name) / "test.sqlite")

    def saisir(self, personnes: object) -> api.Reponse:
        return api.traiter(self.depot, "POST", "/api/depart", {}, {"personnes": personnes})

    def arbre(self) -> dict:
        return api.traiter(self.depot, "GET", "/api/arbre", {}, {}).corps["donnees"]


class TestSaisieGroupee(BaseDepart):
    def test_famille_complete_en_une_fois(self) -> None:
        reponse = self.saisir(
            {
                "moi": {"prenoms": "Camille", "nom": "Dupont", "sexe": "F", "vivant": True, "naissance_date": "1978"},
                "pere": {"prenoms": "Bernard", "nom": "Dupont"},
                "mere": {"prenoms": "Hélène", "nom": "Moreau", "sexe": "H"},
                "pere_pere": {"prenoms": "Marcel", "nom": "Dupont", "naissance_date": "1921", "naissance_precision": "vers"},
                "mere_mere": {"prenoms": "Simone", "nom": "Girard"},
            }
        )
        self.assertEqual(reponse.code, 201)
        self.assertEqual(len(reponse.corps["donnees"]["creees"]), 5)
        arbre = self.arbre()
        par_prenom = {personne["prenoms"]: personne for personne in arbre["personnes"]}
        camille, bernard, helene = par_prenom["Camille"], par_prenom["Bernard"], par_prenom["Hélène"]
        self.assertEqual(arbre["racine_id"], camille["id"])
        self.assertEqual(reponse.corps["donnees"]["racine_id"], camille["id"])
        self.assertEqual((camille["pere_id"], camille["mere_id"]), (bernard["id"], helene["id"]))
        self.assertEqual(bernard["pere_id"], par_prenom["Marcel"]["id"])
        self.assertEqual(helene["mere_id"], par_prenom["Simone"]["id"])
        # Le sexe vient de la place dans la famille, pas de ce qui est envoyé.
        self.assertEqual((bernard["sexe"], helene["sexe"], par_prenom["Simone"]["sexe"]), ("H", "F", "F"))
        self.assertEqual({personne["statut"] for personne in arbre["personnes"]}, {"famille"})

    def test_complete_une_famille_deja_commencee(self) -> None:
        self.saisir({"moi": {"prenoms": "Camille"}, "pere": {"prenoms": "Bernard"}})
        reponse = self.saisir({"mere": {"prenoms": "Hélène"}, "pere_mere": {"prenoms": "Odette"}})
        self.assertEqual(reponse.code, 201)
        par_prenom = {personne["prenoms"]: personne for personne in self.arbre()["personnes"]}
        self.assertEqual(par_prenom["Camille"]["mere_id"], par_prenom["Hélène"]["id"])
        self.assertEqual(par_prenom["Bernard"]["mere_id"], par_prenom["Odette"]["id"])

    def test_place_deja_occupee_refusee(self) -> None:
        self.saisir({"moi": {"prenoms": "Camille"}, "pere": {"prenoms": "Bernard"}})
        reponse = self.saisir({"pere": {"prenoms": "Un autre"}})
        self.assertEqual(reponse.code, 400)
        self.assertEqual(len(self.arbre()["personnes"]), 2)

    def test_grand_parent_sans_parent_refuse_et_rien_n_est_cree(self) -> None:
        reponse = self.saisir({"moi": {"prenoms": "Camille"}, "pere_pere": {"prenoms": "Marcel"}})
        self.assertEqual((reponse.code, reponse.corps["champ"]), (400, "pere.prenoms"))
        self.assertEqual(self.arbre()["personnes"], [])

    def test_erreur_situee_sur_la_bonne_personne(self) -> None:
        reponse = self.saisir({"moi": {"prenoms": "Camille"}, "mere": {"prenoms": "Hélène", "naissance_date": "hier"}})
        self.assertEqual((reponse.code, reponse.corps["champ"]), (400, "mere.naissance_date"))
        self.assertTrue(reponse.corps["erreur"].startswith("Mère : "), reponse.corps["erreur"])
        self.assertEqual(self.arbre()["personnes"], [])

    def test_saisies_vides_ou_malformees_refusees(self) -> None:
        for personnes in ({}, None, 5, [], {"moi": 5}, {"cousin": {"prenoms": "Luc"}}, {"moi": {"prenoms": ""}}):
            reponse = self.saisir(personnes)
            self.assertEqual(reponse.code, 400, personnes)
            self.assertFalse(reponse.corps["succes"])
        self.assertEqual(self.arbre()["personnes"], [])

    def test_statut_verifie_impossible_par_cette_voie(self) -> None:
        reponse = self.saisir({"moi": {"prenoms": "Camille", "statut": "verifie"}})
        self.assertEqual(reponse.code, 400)


class TestOccupants(BaseDepart):
    def test_places_occupees_depuis_le_point_de_depart(self) -> None:
        with self.depot.transaction() as conn:
            self.assertEqual(set(depart.occupants(conn).values()), {None})
            depart.saisir(conn, {"moi": {"prenoms": "Camille"}, "mere": {"prenoms": "Hélène"}})
            places = depart.occupants(conn)
        self.assertEqual(places["moi"]["prenoms"], "Camille")
        self.assertEqual(places["mere"]["prenoms"], "Hélène")
        self.assertIsNone(places["pere"])
        self.assertIsNone(places["mere_pere"])

    def test_rien_a_enregistrer(self) -> None:
        with self.depot.transaction() as conn, self.assertRaises(ErreurValidation):
            depart.saisir(conn, {})


if __name__ == "__main__":
    unittest.main()
