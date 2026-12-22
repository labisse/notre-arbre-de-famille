"""Tests du mode API : un faux client rejoue les réponses de Claude, aucun appel réseau."""

import io
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from types import SimpleNamespace as Objet
from typing import Any

from arbre import assistant, cli, images, propositions, stockage

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
LIEN = "https://archives.example/ark:/1/abc"


def texte(contenu: str) -> Objet:
    return Objet(type="text", text=contenu)


def resultats(*urls: str) -> Objet:
    return Objet(type="web_search_tool_result", content=[Objet(type="web_search_result", url=url) for url in urls])


def appel(entree: dict[str, Any], identifiant: str = "toolu_1") -> Objet:
    return Objet(type="tool_use", id=identifiant, name=assistant.NOM_OUTIL, input=entree)


def reponse(arret: str, *blocs: Objet) -> Objet:
    usage = Objet(input_tokens=100, output_tokens=20, server_tool_use=Objet(web_search_requests=1))
    return Objet(stop_reason=arret, content=list(blocs), usage=usage)


class FauxClient:
    """Imite `anthropic.Anthropic()` : renvoie les réponses prévues et garde les requêtes reçues."""

    def __init__(self, *reponses: Objet) -> None:
        self._reponses = iter(reponses)
        self.requetes: list[dict[str, Any]] = []
        self.messages = Objet(create=self._creer)

    def _creer(self, **requete: Any) -> Objet:
        self.requetes.append({**requete, "messages": list(requete["messages"])})
        return next(self._reponses)


def pere(**champs: Any) -> dict[str, Any]:
    return {
        "type": "ajout_proche",
        "lien": "pere",
        "personne": {"prenoms": "Paul", "nom": "Martin", "naissance_date": "1850", "naissance_precision": "vers", **champs},
        "justification": "« fils de Paul Martin, tisserand »",
        "sources": [{"type": "arbre_en_ligne", "titre": "Relevé de Cholet", "url": LIEN}],
    }


class BaseAssistant(unittest.TestCase):
    def setUp(self) -> None:
        dossier = tempfile.TemporaryDirectory()
        self.addCleanup(dossier.cleanup)
        self.dossier = Path(dossier.name)
        self.depot = stockage.Depot(self.dossier / "test.sqlite")
        with self.depot.transaction() as conn:
            self.ancetre = stockage.creer_personne(
                conn, {"prenoms": "Jean", "nom": "Martin", "sexe": "H", "naissance_date": "1880", "naissance_lieu": "Cholet"}
            )["id"]
        self.page = self.dossier / "page.jpg"
        self.page.write_bytes(JPEG)

    def en_attente(self) -> list[dict[str, Any]]:
        with self.depot.transaction(ecriture=False) as conn:
            return propositions.lister(conn)

    def dernier_resultat(self, client: FauxClient) -> dict[str, Any]:
        """Dernier `tool_result` renvoyé à Claude."""
        return client.requetes[-1]["messages"][-1]["content"][0]


class TestRecherche(BaseAssistant):
    def test_depose_une_proposition_sans_toucher_a_l_arbre(self) -> None:
        client = FauxClient(
            reponse("tool_use", resultats(LIEN), appel(pere())), reponse("end_turn", texte("Père proposé."))
        )
        bilan = assistant.chercher(client, self.depot, self.ancetre)
        self.assertEqual((bilan.texte, bilan.recherches, bilan.jetons_entree), ("Père proposé.", 2, 200))
        carte = self.en_attente()[0]
        self.assertEqual((carte["id"], carte["origine"]), (bilan.propositions[0], assistant.ORIGINE))
        with self.depot.transaction(ecriture=False) as conn:
            self.assertEqual(len(stockage.lire_arbre(conn)["personnes"]), 1)

    def test_les_sites_interdits_sont_bloques_dans_la_requete(self) -> None:
        client = FauxClient(reponse("end_turn", texte("Rien trouvé.")))
        assistant.chercher(client, self.depot, self.ancetre)
        recherche = next(outil for outil in client.requetes[0]["tools"] if outil["name"] == "web_search")
        for site in ("geneanet.org", "filae.com", "ancestry.com", "myheritage.com", "familysearch.org"):
            self.assertIn(site, recherche["blocked_domains"])

    def test_refuse_un_lien_absent_des_resultats(self) -> None:
        client = FauxClient(
            reponse("tool_use", resultats("https://autre.example/"), appel(pere())), reponse("end_turn", texte("Fin."))
        )
        assistant.chercher(client, self.depot, self.ancetre)
        self.assertEqual(self.en_attente(), [])
        self.assertTrue(self.dernier_resultat(client)["is_error"])

    def test_refuse_verifie_sans_image_de_l_acte(self) -> None:
        proposition = pere(statut="verifie")
        proposition["sources"][0]["type"] = "acte_mariage"
        client = FauxClient(reponse("tool_use", resultats(LIEN), appel(proposition)), reponse("end_turn", texte("Fin.")))
        assistant.chercher(client, self.depot, self.ancetre)
        self.assertEqual(self.en_attente(), [])
        self.assertIn("vérifié", self.dernier_resultat(client)["content"])

    def test_refuse_de_proposer_une_personne_peut_etre_vivante(self) -> None:
        enfant = {**pere(naissance_date="1960"), "lien": "enfant"}
        client = FauxClient(reponse("tool_use", resultats(LIEN), appel(enfant)), reponse("end_turn", texte("Fin.")))
        assistant.chercher(client, self.depot, self.ancetre)
        self.assertEqual(self.en_attente(), [])

    def refuse(self, entree: dict[str, Any], personne_id: int | None = None) -> None:
        """L'appel d'outil est refusé, rendu à Claude, et rien n'est déposé."""
        client = FauxClient(reponse("tool_use", resultats(LIEN), appel(entree)), reponse("end_turn", texte("Fin.")))
        assistant.chercher(client, self.depot, personne_id or self.ancetre)
        self.assertTrue(self.dernier_resultat(client)["is_error"], entree)
        self.assertEqual(self.en_attente(), [])

    def test_refuse_un_parent_peut_etre_vivant(self) -> None:
        for champs in ({"vivant": True}, {"naissance_date": "1990"}, {"naissance_date": "1960", "deces_date": " "}):
            with self.subTest(champs=champs):
                self.refuse(pere(**champs))

    def test_parents_sans_date(self) -> None:
        sans_date = pere(naissance_date=None)
        with self.depot.transaction() as conn:
            recente = stockage.creer_personne(conn, {"prenoms": "Rose", "naissance_date": "1990", "deces_date": "1995"})
        self.refuse(sans_date, recente["id"])
        client = FauxClient(reponse("tool_use", resultats(LIEN), appel(sans_date)), reponse("end_turn", texte("Fin.")))
        self.assertEqual(len(assistant.chercher(client, self.depot, self.ancetre).propositions), 1)

    def modification(self, **champs: Any) -> dict[str, Any]:
        return {"type": "modification", "champs": champs, "justification": "…", "sources": pere()["sources"]}

    def test_refuse_une_modification_qui_rend_vivant(self) -> None:
        for champs in ({"vivant": True}, {"naissance_date": "1960"}):
            with self.subTest(champs=champs):
                self.refuse(self.modification(**champs))

    def test_une_fiche_verifiee_n_est_pas_modifiee_d_apres_le_web(self) -> None:
        acte = {"type": "acte_naissance", "titre": "Naissance, 1870", "reference": "vue 3"}
        with self.depot.transaction() as conn:
            verifiee = stockage.creer_personne(
                conn, {"prenoms": "Rose", "naissance_date": "1870", "statut": "verifie"}, sources=[acte]
            )
        self.refuse(self.modification(naissance_lieu="Angers"), verifiee["id"])

    def test_un_resultat_web_ne_vaut_jamais_un_acte(self) -> None:
        proposition = pere()
        proposition["sources"][0] |= {"type": "acte_mariage", "reference": "Cote inventée"}
        client = FauxClient(reponse("tool_use", resultats(LIEN), appel(proposition)), reponse("end_turn", texte("Fin.")))
        assistant.chercher(client, self.depot, self.ancetre)
        source = self.en_attente()[0]["contenu"]["sources"][0]
        self.assertEqual((source["type"], source["reference"]), ("autre", ""))

    def test_entree_mal_formee_rendue_a_claude(self) -> None:
        sources = pere()["sources"]
        for entree in (
            {},
            {"type": "ajout_proche", "personne": "x"},
            {**pere(), "sources": "x"},
            {**pere(), "sources": ["x"]},
            {**pere(), "sources": [{**sources[0], "url": ["x"]}]},
            {**pere(), "lien": ["pere"]},
            pere(naissance_date=["1850"]),
        ):
            with self.subTest(entree=entree):
                client = FauxClient(reponse("tool_use", appel(entree)), reponse("end_turn", texte("Fin.")))
                assistant.chercher(client, self.depot, self.ancetre)
                self.assertTrue(self.dernier_resultat(client)["is_error"])
        self.assertEqual(self.en_attente(), [])

    def test_reprend_un_tour_en_pause(self) -> None:
        client = FauxClient(reponse("pause_turn", texte("Je cherche…")), reponse("end_turn", texte("Fin.")))
        self.assertEqual(assistant.chercher(client, self.depot, self.ancetre).texte, "Fin.")
        self.assertEqual(client.requetes[1]["messages"][-1]["role"], "assistant")

    def test_reponse_coupee_ou_refusee_signalee(self) -> None:
        for arret in ("max_tokens", "refusal"):
            with self.subTest(arret=arret), self.assertRaises(assistant.ErreurAssistant):
                assistant.chercher(FauxClient(reponse(arret, appel(pere()))), self.depot, self.ancetre)
        self.assertEqual(self.en_attente(), [])

    def test_nombre_d_echanges_limite(self) -> None:
        client = FauxClient(*[reponse("pause_turn", texte("…"))] * (assistant.ECHANGES_MAX + 1))
        with self.assertRaises(assistant.ErreurAssistant):
            assistant.chercher(client, self.depot, self.ancetre)
        self.assertEqual(len(client.requetes), assistant.ECHANGES_MAX)


class TestViePrivee(BaseAssistant):
    def test_personne_vivante_jamais_envoyee(self) -> None:
        cas = (
            {"vivant": True},
            {"naissance_date": "1960"},
            {"naissance_date": "1900", "naissance_precision": "apres"},
            {},
        )
        for champs in cas:
            with self.subTest(champs=champs), self.depot.transaction() as conn:
                personne = stockage.creer_personne(conn, {"prenoms": "Camille", "nom": "Dupont", **champs})
            client = FauxClient()
            with self.assertRaises(assistant.ErreurAssistant):
                assistant.chercher(client, self.depot, personne["id"])
            self.assertEqual(client.requetes, [])

    def test_proches_vivants_et_notes_absents_de_la_requete(self) -> None:
        with self.depot.transaction() as conn:
            stockage.ajouter_proche(conn, self.ancetre, "enfant", {"prenoms": "Zéphyrine", "sexe": "F", "vivant": True})
            stockage.ajouter_proche(
                conn, self.ancetre, "enfant", {"prenoms": "Isidore", "sexe": "H", "naissance_date": "1905"}
            )
            stockage.modifier_personne(conn, self.ancetre, {"notes": "Confidence de famille"})
        client = FauxClient(reponse("end_turn", texte("Fin.")))
        assistant.chercher(client, self.depot, self.ancetre)
        envoi = str(client.requetes[0]["messages"])
        self.assertIn("Isidore", envoi)
        self.assertNotIn("Zéphyrine", envoi)
        self.assertNotIn("Confidence", envoi)


class TestLectureActe(BaseAssistant):
    def lire(self, *reponses: Objet, **acte: Any) -> tuple[FauxClient, assistant.Bilan]:
        client = FauxClient(*reponses)
        return client, assistant.lire_acte(client, self.depot, self.ancetre, assistant.Acte(self.page, **acte))

    def test_l_image_permet_le_statut_verifie(self) -> None:
        proposition = pere(statut="verifie")
        proposition["sources"] = [{"type": "acte_mariage", "titre": "Mariage, 1878", "url": "https://invente.example/"}]
        client, _ = self.lire(
            reponse("tool_use", appel(proposition)), reponse("end_turn", texte("Fin.")), reference="AD49, vue 12"
        )
        source = self.en_attente()[0]["contenu"]["sources"][0]
        self.assertEqual((source["url"], source["reference"]), ("", "AD49, vue 12"), "seul le repère donné par l'humain compte")
        self.assertNotIn("web_search", [outil["name"] for outil in client.requetes[0]["tools"]])
        image = client.requetes[0]["messages"][0]["content"][0]
        self.assertEqual(image["source"]["media_type"], "image/jpeg")
        self.assertTrue((self.dossier / "images" / images.nom_image("AD49, vue 12")).is_file())

    def test_l_image_reste_meme_si_la_lecture_s_interrompt(self) -> None:
        with self.assertRaises(assistant.ErreurAssistant):
            self.lire(reponse("tool_use", appel(pere())), reponse("max_tokens"), reference="vue 12")
        self.assertEqual(len(self.en_attente()), 1)
        self.assertTrue((self.dossier / "images" / images.nom_image("vue 12")).is_file())

    def test_acte_sans_repere_ou_image_invalide(self) -> None:
        for acte in ({}, {"reference": "  "}):
            with self.subTest(acte=acte), self.assertRaises(assistant.ErreurAssistant):
                self.lire(**acte)
        self.page.write_bytes(b"<html>")
        with self.assertRaises(assistant.ErreurAssistant):
            self.lire(lien=LIEN)


class TestCommande(BaseAssistant):
    def lancer(self, *arguments: str, client: object) -> tuple[int, str, str]:
        sortie, erreurs = io.StringIO(), io.StringIO()
        with redirect_stdout(sortie), redirect_stderr(erreurs):
            code = cli.principal(["--base", str(self.depot.chemin), *arguments], creer_client=lambda: client)
        return code, sortie.getvalue(), erreurs.getvalue()

    def test_chercher(self) -> None:
        client = FauxClient(reponse("end_turn", texte("Rien de probant.")))
        code, sortie, _ = self.lancer("chercher", str(self.ancetre), client=client)
        self.assertEqual(code, 0)
        self.assertIn("Rien de probant.", sortie)

    def test_lire_acte_puis_erreur_lisible(self) -> None:
        client = FauxClient(reponse("end_turn", texte("Illisible.")))
        code, _, _ = self.lancer("lire-acte", str(self.ancetre), str(self.page), "--lien", LIEN, client=client)
        self.assertEqual(code, 0)
        code, _, erreurs = self.lancer("chercher", "999", client=FauxClient())
        self.assertEqual(code, 1)
        self.assertIn("introuvable", erreurs)


if __name__ == "__main__":
    unittest.main()
