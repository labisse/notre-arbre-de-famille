"""Tests de l'API, du client matchID et du serveur HTTP local."""

import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

import serveur
from arbre import api, images, matchid, stockage

REPONSE_MATCHID = {
    "response": {
        "persons": [
            {
                "id": "abc123",
                "name": {"first": ["Jeanne", "Marie"], "last": "Martin"},
                "birth": {"date": "19310412", "location": {"city": ["Cholet"], "departmentCode": "49"}},
                "death": {"date": "19920501", "location": {"city": "Angers", "departmentCode": "49"}},
            },
            {
                "id": "homonyme",
                "name": {"first": ["Jeanne"], "last": "Martin"},
                "birth": {"date": "19310000", "location": {"city": ["Lille"], "departmentCode": "59"}},
                "death": {"date": "20010203", "location": {}},
            },
        ]
    }
}


class BaseApi(unittest.TestCase):
    def setUp(self) -> None:
        self._dossier = tempfile.TemporaryDirectory()
        self.addCleanup(self._dossier.cleanup)
        self.depot = stockage.Depot(Path(self._dossier.name) / "test.sqlite")

    def appeler(self, methode: str, chemin: str, corps: dict | None = None, **parametres: str) -> api.Reponse:
        return api.traiter(self.depot, methode, chemin, parametres, corps or {})

    def creer(self, **champs: object) -> dict:
        reponse = self.appeler("POST", "/api/personnes", {"prenoms": "Jeanne", "nom": "Martin", "sexe": "F", **champs})
        self.assertEqual(reponse.code, 201)
        return reponse.corps["donnees"]


class TestRoutes(BaseApi):
    def test_premiere_personne_devient_la_racine(self) -> None:
        personne = self.creer()
        self.creer(prenoms="Autre")
        arbre = self.appeler("GET", "/api/arbre").corps["donnees"]
        self.assertEqual(arbre["racine_id"], personne["id"])
        self.assertEqual(len(arbre["personnes"]), 2)

    def test_image_d_acte_signalee_sur_la_fiche_et_sur_la_proposition(self) -> None:
        personne = self.creer()
        source = {"type": "acte_naissance", "titre": "Acte de naissance, 1931", "url": "https://archives.example/acte/1"}
        self.assertEqual(self.appeler("POST", f"/api/personnes/{personne['id']}/sources", source).code, 201)
        proposition = {"type": "modification", "personne_id": personne["id"], "justification": "Acte lu.",
                       "contenu": {"champs": {"profession": "Tisserande"}, "sources": [source]}}
        self.assertEqual(self.appeler("POST", "/api/propositions", proposition).code, 201)

        def images_vues() -> tuple[object, object]:
            fiche = self.appeler("GET", f"/api/personnes/{personne['id']}").corps["donnees"]
            carte = self.appeler("GET", "/api/propositions").corps["donnees"][0]
            return fiche["sources"][0]["image"], carte["contenu"]["sources"][0]["image"]

        self.assertEqual(images_vues(), (None, None))
        telecharge = Path(self._dossier.name) / "page.jpg"
        telecharge.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 16)
        images.ranger(Path(self._dossier.name) / "images", source["url"], telecharge)
        attendu = f"/images/{images.nom_image(source['url'])}"
        self.assertEqual(images_vues(), (attendu, attendu))

    def test_erreur_de_validation_lisible(self) -> None:
        reponse = self.appeler("POST", "/api/personnes", {"prenoms": "", "nom": ""})
        self.assertEqual(reponse.code, 400)
        self.assertFalse(reponse.corps["succes"])
        self.assertEqual(reponse.corps["champ"], "prenoms")

    def test_introuvable(self) -> None:
        self.assertEqual(self.appeler("GET", "/api/personnes/999").code, 404)
        self.assertEqual(self.appeler("GET", "/api/inconnu").code, 404)

    def test_echec_annule_toute_la_transaction(self) -> None:
        personne = self.creer()
        reponse = self.appeler(
            "POST",
            f"/api/personnes/{personne['id']}/proches",
            {"lien": "pere", "personne": {"prenoms": "Paul", "statut": "verifie"}},
        )
        self.assertEqual(reponse.code, 400)
        arbre = self.appeler("GET", "/api/arbre").corps["donnees"]
        self.assertEqual(len(arbre["personnes"]), 1)

    def test_souvenir_compte_dans_les_elements_a_valider(self) -> None:
        personne = self.creer()
        self.appeler("POST", f"/api/personnes/{personne['id']}/souvenirs", {"texte": "Elle tenait un café."})
        self.assertEqual(self.appeler("GET", "/api/arbre").corps["donnees"]["nb_a_valider"], 1)
        en_attente = self.appeler("GET", f"/api/personnes/{personne['id']}").corps["donnees"]
        self.assertEqual(en_attente["souvenirs"], [])  # rien sur la fiche avant d'être publié
        souvenir = self.appeler("GET", "/api/souvenirs").corps["donnees"][0]
        self.appeler("PUT", f"/api/souvenirs/{souvenir['id']}", {"statut": "publie"})
        detail = self.appeler("GET", f"/api/personnes/{personne['id']}").corps["donnees"]
        self.assertEqual(detail["souvenirs"][0]["statut"], "publie")

    def test_export_gedcom_en_fichier(self) -> None:
        self.creer()
        reponse = self.appeler("GET", "/api/export/gedcom")
        self.assertEqual(reponse.fichier.nom, "arbre-familial.ged")
        self.assertIn(b"/Martin/", reponse.fichier.contenu)


class TestIntegrite(BaseApi):
    """Corrections issues de la relecture : rien ne s'écrase ni ne se double en silence."""

    def proposer_pere(self, personne_id: int, **contenu: object) -> api.Reponse:
        corps = {
            "type": "ajout_proche",
            "personne_id": personne_id,
            "contenu": {"lien": "pere", "personne": {"prenoms": "Paul", "nom": "Martin"}, **contenu},
        }
        return self.appeler("POST", "/api/propositions", corps)

    def test_acceptations_simultanees_une_seule_reussit(self) -> None:
        personne = self.creer()
        proposition = self.proposer_pere(personne["id"]).corps["donnees"]
        chemin = f"/api/propositions/{proposition['id']}/accepter"
        depart = threading.Barrier(4)
        codes: list[int] = []

        def accepter() -> None:
            depart.wait()
            codes.append(self.appeler("POST", chemin).code)

        fils = [threading.Thread(target=accepter) for _ in range(4)]
        for fil in fils:
            fil.start()
        for fil in fils:
            fil.join()
        self.assertEqual(sorted(codes), [200, 400, 400, 400])
        self.assertEqual(len(self.appeler("GET", "/api/arbre").corps["donnees"]["personnes"]), 2)
        self.assertEqual(self.appeler("POST", chemin.replace("accepter", "rejeter")).code, 400)

    def test_proposition_mal_formee_toujours_refusee_proprement(self) -> None:
        personne = self.creer()
        for sources in (5, None, "texte", [5], [{"titre": 3}]):
            reponse = self.proposer_pere(personne["id"], sources=sources)
            self.assertEqual(reponse.code, 400, sources)
            self.assertFalse(reponse.corps["succes"])
        for corps in ({"type": "ajout_proche", "personne_id": personne["id"], "contenu": []},
                      {"type": "modification", "personne_id": personne["id"], "contenu": {"champs": [1]}},
                      {"type": "modification", "personne_id": True, "contenu": {}}):
            self.assertEqual(self.appeler("POST", "/api/propositions", corps).code, 400, corps)

    def test_erreur_inattendue_donne_une_reponse_lisible(self) -> None:
        with mock.patch.object(stockage, "lire_arbre", side_effect=RuntimeError("panne")), self.assertLogs("arbre.api"):
            reponse = self.appeler("GET", "/api/arbre")
        self.assertEqual(reponse.code, 500)
        self.assertNotIn("panne", reponse.corps["erreur"])

    def test_proposition_impossible_refusee_des_le_depot(self) -> None:
        enfant = self.creer()
        self.appeler("POST", f"/api/personnes/{enfant['id']}/proches", {"lien": "pere", "personne": {"prenoms": "Paul"}})
        self.assertEqual(self.proposer_pere(enfant["id"]).code, 400)

    def test_changer_le_sexe_d_un_parent_refuse(self) -> None:
        enfant = self.creer()
        pere = self.appeler(
            "POST", f"/api/personnes/{enfant['id']}/proches", {"lien": "pere", "personne": {"prenoms": "Paul"}}
        ).corps["donnees"]
        reponse = self.appeler("PUT", f"/api/personnes/{pere['id']}", {"sexe": "F"})
        self.assertEqual((reponse.code, reponse.corps["champ"]), (400, "sexe"))
        self.assertEqual(self.appeler("PUT", f"/api/personnes/{pere['id']}", {"sexe": "?"}).code, 200)

    def test_rattacher_un_enfant_n_efface_pas_son_parent(self) -> None:
        enfant = self.creer()
        chemin_proches = "/api/personnes/{}/proches"
        pere = self.appeler(
            "POST", chemin_proches.format(enfant["id"]), {"lien": "pere", "personne": {"prenoms": "Paul"}}
        ).corps["donnees"]
        autre = self.creer(prenoms="Louis", sexe="H")
        reponse = self.appeler("POST", chemin_proches.format(autre["id"]), {"lien": "enfant", "existant_id": enfant["id"]})
        self.assertEqual(reponse.code, 400)
        detail = self.appeler("GET", f"/api/personnes/{enfant['id']}").corps["donnees"]
        self.assertEqual(detail["pere_id"], pere["id"])

    def test_retirer_un_parent_garde_les_deux_fiches_et_l_autre_parent(self) -> None:
        enfant = self.creer(prenoms="Julien", sexe="H")
        chemin = f"/api/personnes/{enfant['id']}"
        pere = self.appeler("POST", f"{chemin}/proches", {"lien": "pere", "personne": {"prenoms": "Louis"}}).corps["donnees"]
        mere = self.appeler("POST", f"{chemin}/proches", {"lien": "mere", "personne": {"prenoms": "Anne"}}).corps["donnees"]
        reponse = self.appeler("PUT", f"{chemin}/parents", {"role": "pere", "parent_id": None})
        self.assertEqual(reponse.code, 200)
        relu = self.appeler("GET", chemin).corps["donnees"]
        self.assertEqual((relu["pere_id"], relu["mere_id"]), (None, mere["id"]))
        self.assertEqual(self.appeler("GET", f"/api/personnes/{pere['id']}").code, 200)
        # Une erreur se répare : le même lien peut être refait.
        self.appeler("PUT", f"{chemin}/parents", {"role": "pere", "parent_id": pere["id"]})
        self.assertEqual(self.appeler("GET", chemin).corps["donnees"]["pere_id"], pere["id"])

    def test_point_de_depart_protege(self) -> None:
        racine = self.creer()
        autre = self.creer(prenoms="Autre")
        self.assertEqual(self.appeler("DELETE", f"/api/personnes/{racine['id']}").code, 400)
        self.assertLess(self.appeler("DELETE", f"/api/personnes/{autre['id']}").code, 300)
        self.assertLess(self.appeler("DELETE", f"/api/personnes/{racine['id']}").code, 300)
        self.assertIsNone(self.appeler("GET", "/api/arbre").corps["donnees"]["racine_id"])


class TestMatchid(BaseApi):
    def test_candidats_et_proposition(self) -> None:
        personne = {"id": 1, "prenoms": "Jeanne Marie", "nom": "Martin", "naissance_date": "1931"}
        urls: list[str] = []

        def faux_telechargement(url: str) -> dict:
            urls.append(url)
            return REPONSE_MATCHID

        candidats = matchid.chercher_deces(personne, faux_telechargement)
        self.assertIn("firstName=Jeanne&lastName=Martin", urls[0])
        self.assertIn("birthDate=1931", urls[0])
        self.assertEqual(candidats[0]["deces_date"], "1992-05-01")
        self.assertEqual(candidats[0]["naissance_lieu"], "Cholet (49)")
        proposition = matchid.vers_proposition(personne, candidats[0])
        self.assertEqual(proposition["contenu"]["champs"]["naissance_date"], "1931-04-12")
        self.assertIs(proposition["contenu"]["champs"]["vivant"], False)

    def test_reponse_inattendue_ignoree_sans_plantage(self) -> None:
        personne = {"id": 1, "prenoms": "Jeanne", "nom": "Martin"}
        hostile = {
            "response": {
                "persons": [
                    "texte",
                    {"id": "x1", "name": ["liste"], "birth": "?", "death": {"date": 19920501}},
                    {"id": "x2", "name": {"first": [1, "Jeanne\n0 TRLR"], "last": "M" * 500}, "death": {"date": "19920501"}},
                ]
            }
        }
        candidats = matchid.chercher_deces(personne, lambda url: hostile)
        self.assertEqual([candidat["identifiant"] for candidat in candidats], ["x2"])
        self.assertEqual(candidats[0]["prenoms"], "Jeanne 0 TRLR")
        self.assertEqual(len(candidats[0]["nom"]), matchid.LONGUEUR_MAX_TEXTE)
        self.assertEqual(matchid.chercher_deces(personne, lambda url: {"response": []}), [])

    def test_recherche_sans_nom_refusee(self) -> None:
        with self.assertRaises(matchid.ErreurRecherche):
            matchid.chercher_deces({"prenoms": "Jeanne", "nom": ""})

    def test_route_cree_des_propositions_sans_doublon(self) -> None:
        personne = self.creer(naissance_date="1931")
        chemin = f"/api/personnes/{personne['id']}/recherche-deces"
        with mock.patch.object(matchid, "_telecharger", return_value=REPONSE_MATCHID):
            self.assertEqual(len(self.appeler("POST", chemin).corps["donnees"]), 2)
            self.assertEqual(len(self.appeler("POST", chemin).corps["donnees"]), 0)
        en_attente = self.appeler("GET", "/api/propositions").corps["donnees"]
        self.assertEqual(en_attente[0]["origine"], "matchid")
        # Le décès n'est appliqué qu'après acceptation humaine.
        self.assertIsNone(self.appeler("GET", f"/api/personnes/{personne['id']}").corps["donnees"]["deces_date"])
        self.appeler("POST", f"/api/propositions/{en_attente[0]['id']}/accepter")
        detail = self.appeler("GET", f"/api/personnes/{personne['id']}").corps["donnees"]
        self.assertEqual(detail["deces_date"], "1992-05-01")
        self.assertEqual(detail["sources"][0]["type"], "fichier_deces_insee")
        # L'homonyme restant est écarté d'office.
        self.assertEqual(self.appeler("GET", "/api/propositions").corps["donnees"], [])
        # Une nouvelle recherche ne repropose ni le candidat accepté ni celui écarté.
        with mock.patch.object(matchid, "_telecharger", return_value=REPONSE_MATCHID):
            self.assertEqual(self.appeler("POST", chemin).corps["donnees"], [])
        # Le fichier des décès renseigne mais ne « vérifie » pas : il faut un acte.
        self.assertEqual(self.appeler("PUT", f"/api/personnes/{personne['id']}", {"statut": "verifie"}).code, 400)
        self.assertIn("naissance le 12/04/1931 à Cholet (49)", en_attente[0]["justification"])


class TestServeurHttp(BaseApi):
    def setUp(self) -> None:
        super().setUp()
        self.serveur = serveur.creer_serveur(self.depot, port=0)
        self.port = self.serveur.server_address[1]
        fil = threading.Thread(target=self.serveur.serve_forever, daemon=True)
        fil.start()
        self.addCleanup(self.serveur.server_close)
        self.addCleanup(self.serveur.shutdown)

    def requete(self, methode: str, chemin: str, corps: bytes | None = None, **entetes: str) -> tuple[int, bytes, dict]:
        requete = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{chemin}", data=corps, method=methode, headers=entetes
        )
        try:
            with urllib.request.urlopen(requete, timeout=5) as reponse:  # noqa: S310 (serveur de test local)
                return reponse.status, reponse.read(), dict(reponse.headers)
        except urllib.error.HTTPError as erreur:
            with erreur:
                return erreur.code, erreur.read(), dict(erreur.headers)

    def test_page_et_entetes_de_securite(self) -> None:
        for chemin in ("/", "/gestion"):
            code, contenu, entetes = self.requete("GET", chemin)
            self.assertEqual(code, 200)
            self.assertIn(b"<!doctype html>", contenu.lower())
            self.assertEqual(entetes["X-Content-Type-Options"], "nosniff")
            self.assertIn("default-src 'self'", entetes["Content-Security-Policy"])

    def test_sortie_du_dossier_web_refusee(self) -> None:
        for chemin in ("/../serveur.py", "/%2e%2e/serveur.py", "/js/../../serveur.py"):
            self.assertEqual(self.requete("GET", chemin)[0], 404, chemin)

    def test_ecriture_json_uniquement(self) -> None:
        corps = json.dumps({"prenoms": "Jeanne"}).encode()
        self.assertEqual(self.requete("POST", "/api/personnes", corps, **{"Content-Type": "text/plain"})[0], 415)
        code, contenu, _ = self.requete("POST", "/api/personnes", corps, **{"Content-Type": "application/json"})
        self.assertEqual(code, 201)
        self.assertEqual(json.loads(contenu)["donnees"]["prenoms"], "Jeanne")
        self.assertEqual(self.requete("POST", "/api/personnes", b"{", **{"Content-Type": "application/json"})[0], 400)

    def test_image_d_acte_servie(self) -> None:
        contenu = b"\xff\xd8\xff\xe0" + b"\x00" * 16
        telecharge = Path(self._dossier.name) / "page.jpg"
        telecharge.write_bytes(contenu)
        nom = images.ranger(Path(self._dossier.name) / "images", "https://archives.example/acte/1", telecharge).name
        code, recu, entetes = self.requete("GET", f"/images/{nom}")
        self.assertEqual((code, recu, entetes["Content-Type"]), (200, contenu, "image/jpeg"))
        self.assertEqual(entetes["X-Content-Type-Options"], "nosniff")
        for chemin in ("/images/absente.jpg", "/images/../test.sqlite", f"/images/{'0' * 24}.jpg", "/images/"):
            self.assertEqual(self.requete("GET", chemin)[0], 404, chemin)

    def test_hote_etranger_refuse(self) -> None:
        self.assertEqual(self.requete("GET", "/api/arbre", Host="evil.example")[0], 403)

    def test_ecriture_venue_d_un_autre_site_refusee(self) -> None:
        entetes = {"Content-Type": "application/json"}
        corps = json.dumps({"prenoms": "Jeanne"}).encode()
        self.assertEqual(self.requete("POST", "/api/personnes", corps, Origin="https://evil.example", **entetes)[0], 403)
        origine = f"http://127.0.0.1:{self.port}"
        self.assertEqual(self.requete("POST", "/api/personnes", corps, Origin=origine, **entetes)[0], 201)

    def test_entrees_malformees_sans_plantage(self) -> None:
        entetes = {"Content-Type": "application/json"}
        self.assertEqual(self.requete("POST", "/api/personnes", b"[" * 100_000, **entetes)[0], 400)
        self.assertEqual(self.requete("POST", "/api/personnes", b"9" * 5000, **entetes)[0], 400)
        self.assertEqual(self.requete("GET", "/js/%00app.js")[0], 404)
        self.assertIsNone(serveur.chemin_statique(Path(self._dossier.name), "/a\x00b"))


if __name__ == "__main__":
    unittest.main()
