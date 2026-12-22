"""Tests de l'accès par mot de passe et du serveur en mode « en ligne »."""

import http.client
import json
import socket
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import urlencode

import serveur
from arbre import acces, config, stockage

HOTE = "arbre.example"
FAMILLE = "les cerises de juin"
GESTION = "un grenier plein de lettres"
CLE = b"k" * 32


class Horloge:
    """Temps simulé, avancé à la main."""

    def __init__(self) -> None:
        self.maintenant = 1_000_000.0

    def __call__(self) -> float:
        return self.maintenant


class TestJetons(unittest.TestCase):
    def setUp(self) -> None:
        self.horloge = Horloge()
        self.acces = acces.Acces(FAMILLE, GESTION, CLE, self.horloge)

    def test_chaque_mot_de_passe_donne_son_role(self) -> None:
        self.assertEqual(self.acces.role_du_mot_de_passe(FAMILLE), "famille")
        self.assertEqual(self.acces.role_du_mot_de_passe(GESTION), "gestion")
        self.assertEqual(self.acces.role_du_mot_de_passe(f"  {FAMILLE} "), "famille")
        for faux in ("", "faux", FAMILLE.upper(), "é" * 20):
            self.assertIsNone(self.acces.role_du_mot_de_passe(faux), faux)

    def test_jeton_valable_puis_expire(self) -> None:
        jeton = self.acces.creer_jeton("famille")
        self.assertEqual(self.acces.role_du_jeton(jeton), "famille")
        self.horloge.maintenant += acces.DUREE_SESSION_SECONDES + 1
        self.assertIsNone(self.acces.role_du_jeton(jeton))

    def test_jeton_falsifie_refuse(self) -> None:
        role, expiration, signature = self.acces.creer_jeton("famille").split(".")
        for faux in (
            f"gestion.{expiration}.{signature}",
            f"{role}.{int(expiration) + 1}.{signature}",
            f"{role}.{expiration}.{'0' * 64}",
            f"{role}.{expiration}.é",
            f"{role}.²³.{signature}",
            "famille",
            "",
            "a.b.c.d",
        ):
            self.assertIsNone(self.acces.role_du_jeton(faux), faux)

    def test_changer_un_mot_de_passe_ferme_les_sessions(self) -> None:
        jeton = self.acces.creer_jeton("famille")
        nouvel_acces = acces.Acces("un autre mot de passe", GESTION, CLE, self.horloge)
        self.assertIsNone(nouvel_acces.role_du_jeton(jeton))

    def test_un_autre_cookie_mal_forme_ne_ferme_pas_la_session(self) -> None:
        cookie = acces.entete_cookie(self.acces.creer_jeton("famille")).split(";")[0]
        self.assertEqual(self.acces.role_du_cookie(f'_ga={{"a":1}}; {cookie}; reste'), "famille")
        self.assertIsNone(self.acces.role_du_cookie("_ga=1"))


class TestOuverture(unittest.TestCase):
    def test_ferme_tant_que_les_mots_de_passe_ne_conviennent_pas(self) -> None:
        for famille, gestion in (("", ""), (FAMILLE, ""), ("", GESTION), ("abc", GESTION), (FAMILLE, FAMILLE)):
            self.assertIsNone(acces.ouvrir(famille, gestion, CLE), (famille, gestion))
        self.assertIsNotNone(acces.ouvrir(FAMILLE, GESTION, CLE))
        self.assertIsNotNone(acces.ouvrir("chat", "chien", CLE))  # des mots simples suffisent

    def test_cle_creee_une_fois_et_illisible_pour_les_autres(self) -> None:
        with tempfile.TemporaryDirectory() as dossier:
            chemin = Path(dossier) / "cle"
            cle = acces.cle_de_session(chemin)
            self.assertEqual(len(cle), 32)
            self.assertEqual(acces.cle_de_session(chemin), cle)
            self.assertEqual(chemin.stat().st_mode & 0o777, 0o600)


class TestFrein(unittest.TestCase):
    def test_bloque_une_adresse_apres_trop_d_echecs_puis_la_libere(self) -> None:
        horloge = Horloge()
        frein = acces.Frein(horloge)
        for _ in range(acces.ECHECS_MAX_PAR_ADRESSE):
            self.assertTrue(frein.essai_permis("1.1.1.1"))
        self.assertFalse(frein.essai_permis("1.1.1.1"))
        self.assertTrue(frein.essai_permis("2.2.2.2"))
        horloge.maintenant += acces.FENETRE_ECHECS_SECONDES + 1
        self.assertTrue(frein.essai_permis("1.1.1.1"))

    def test_une_reussite_n_efface_pas_les_echecs_precedents(self) -> None:
        """Sinon, connaître le mot de passe de la famille permettrait d'essayer celui de gestion sans limite."""
        frein = acces.Frein(Horloge())
        for _ in range(acces.ECHECS_MAX_PAR_ADRESSE - 1):
            frein.essai_permis("1.1.1.1")
        for _ in range(3):
            self.assertTrue(frein.essai_permis("1.1.1.1"))
            frein.oublier_dernier("1.1.1.1")
        self.assertTrue(frein.essai_permis("1.1.1.1"))
        self.assertFalse(frein.essai_permis("1.1.1.1"))

    def test_plafond_global_contre_les_adresses_multiples(self) -> None:
        frein = acces.Frein(Horloge())
        for numero in range(acces.ECHECS_MAX_TOTAL):
            self.assertTrue(frein.essai_permis(f"adresse-{numero}"))
        self.assertFalse(frein.essai_permis("adresse-0"))
        self.assertTrue(frein.essai_permis("la famille"))  # une attaque ne ferme pas la porte aux autres

    def test_un_meme_acces_ipv6_compte_pour_une_seule_adresse(self) -> None:
        self.assertEqual(acces.adresse_a_freiner("2001:db8:1:2:3:4:5:6"), acces.adresse_a_freiner("2001:db8:1:2::9"))
        self.assertNotEqual(acces.adresse_a_freiner("2001:db8:1:2::1"), acces.adresse_a_freiner("2001:db8:1:3::1"))
        self.assertEqual(acces.adresse_a_freiner("1.2.3.4"), "1.2.3.4")
        self.assertEqual(acces.adresse_a_freiner("n'importe quoi"), "inconnue")


class BaseEnLigne(unittest.TestCase):
    mots_de_passe = (FAMILLE, GESTION)

    def setUp(self) -> None:
        dossier = tempfile.TemporaryDirectory()
        self.addCleanup(dossier.cleanup)
        depot = stockage.Depot(Path(dossier.name) / "test.sqlite")
        with depot.transaction() as conn:
            self.personne = stockage.creer_personne(conn, {"prenoms": "Jeanne", "nom": "Martin"})
        self.serveur = serveur.creer_serveur(
            depot, port=0, origine_publique=f"https://{HOTE}", controle=acces.ouvrir(*self.mots_de_passe, CLE)
        )
        threading.Thread(target=self.serveur.serve_forever, daemon=True).start()
        self.addCleanup(self.serveur.server_close)
        self.addCleanup(self.serveur.shutdown)

    def requete(
        self, methode: str, chemin: str, corps: str | None = None, **entetes: str
    ) -> tuple[int, str, http.client.HTTPMessage]:
        connexion = http.client.HTTPConnection("127.0.0.1", self.serveur.server_address[1], timeout=5)
        self.addCleanup(connexion.close)
        connexion.request(methode, chemin, corps, {"Host": HOTE, **entetes})
        reponse = connexion.getresponse()
        return reponse.status, reponse.read().decode("utf-8", "replace"), reponse.headers

    def connecter(self, mot_de_passe: str, suite: str = "/", **entetes: str) -> tuple[int, str, http.client.HTTPMessage]:
        corps = urlencode({"mot_de_passe": mot_de_passe, "suite": suite})
        entetes = {"Content-Type": "application/x-www-form-urlencoded", "Origin": f"https://{HOTE}", **entetes}
        return self.requete("POST", "/connexion", corps, **entetes)

    def cookie(self, mot_de_passe: str) -> str:
        return self.connecter(mot_de_passe)[2]["Set-Cookie"].split(";")[0]


class TestServeurEnLigne(BaseEnLigne):
    def test_rien_n_est_visible_sans_mot_de_passe(self) -> None:
        for chemin in ("/", "/gestion"):
            code, contenu, entetes = self.requete("GET", chemin)
            self.assertEqual((code, entetes["Location"], contenu), (303, f"/connexion?suite={chemin.replace('/', '%2F')}", ""))
        for chemin in ("/api/arbre", "/api/personnes/1", "/api/export/gedcom", f"/images/{'0' * 24}.jpg", "/js/app.js",
                       "/styles/../js/app.js", "/styles/../index.html"):
            code, contenu, _ = self.requete("GET", chemin)
            self.assertEqual(code, 401, chemin)
            self.assertNotIn("Jeanne", contenu)

    def test_page_de_connexion_et_entetes(self) -> None:
        code, contenu, entetes = self.requete("GET", "/connexion?suite=/gestion")
        self.assertEqual(code, 200)
        self.assertIn('type="password"', contenu)
        self.assertIn('value="/gestion"', contenu)
        self.assertIn("max-age=", entetes["Strict-Transport-Security"])
        self.assertIn("noindex", entetes["X-Robots-Tag"])
        self.assertEqual(self.requete("GET", "/styles/connexion.css")[0], 200)
        self.assertIn("Disallow: /", self.requete("GET", "/robots.txt")[1])
        self.assertIn('href="/favicon.svg"', contenu)
        self.assertEqual(self.requete("GET", "/favicon.svg")[2]["Content-Type"], "image/svg+xml")

    def test_adresse_de_retour_limitee_aux_pages_du_site(self) -> None:
        for suite in ("https://evil.example", "//evil.example", '"><script>', "/api/arbre"):
            contenu = self.requete("GET", f"/connexion?{urlencode({'suite': suite})}")[1]
            self.assertIn('name="suite" value="/"', contenu)
            self.assertEqual(self.connecter(FAMILLE, suite)[2]["Location"], "/")

    def test_cookie_de_session_protege(self) -> None:
        code, _, entetes = self.connecter(FAMILLE)
        self.assertEqual((code, entetes["Location"]), (303, "/"))
        for attribut in ("__Host-arbre=", "Secure", "HttpOnly", "SameSite=Lax", "Path=/"):
            self.assertIn(attribut, entetes["Set-Cookie"])

    def test_la_famille_consulte_et_raconte_mais_ne_modifie_pas(self) -> None:
        entetes = {"Cookie": self.cookie(FAMILLE), "Content-Type": "application/json", "Origin": f"https://{HOTE}"}
        self.assertEqual(self.requete("GET", "/", **entetes)[0], 200)
        self.assertIn("Jeanne", self.requete("GET", "/api/arbre", **entetes)[1])
        chemin = f"/api/personnes/{self.personne['id']}"
        self.assertEqual(self.requete("GET", chemin, **entetes)[0], 200)
        souvenir = json.dumps({"auteur": "Mamie", "texte": "Elle chantait.", "type": "souvenir"})
        self.assertEqual(self.requete("POST", f"{chemin}/souvenirs", souvenir, **entetes)[0], 201)
        for methode, interdit in (
            ("PUT", chemin), ("DELETE", chemin), ("POST", "/api/personnes"), ("POST", "/api/propositions/1/accepter"),
            ("GET", "/api/propositions"), ("GET", "/api/souvenirs"), ("GET", "/api/export/gedcom"), ("PUT", "/api/racine"),
        ):
            corps = None if methode == "GET" else "{}"
            self.assertEqual(self.requete(methode, interdit, corps, **entetes)[0], 403, interdit)
        self.assertEqual(self.requete("GET", "/gestion", **entetes)[2]["Location"], "/connexion?suite=%2Fgestion")

    def test_la_gestion_peut_modifier(self) -> None:
        entetes = {"Cookie": self.cookie(GESTION), "Content-Type": "application/json", "Origin": f"https://{HOTE}"}
        self.assertEqual(self.requete("GET", "/gestion", **entetes)[0], 200)
        self.assertEqual(self.requete("GET", "/api/propositions", **entetes)[0], 200)
        self.assertEqual(self.requete("POST", "/api/personnes", '{"prenoms": "Paul"}', **entetes)[0], 201)
        entetes["Origin"] = "https://evil.example"
        self.assertEqual(self.requete("POST", "/api/personnes", '{"prenoms": "Paul"}', **entetes)[0], 403)

    def test_mauvais_mot_de_passe_puis_blocage(self) -> None:
        for _ in range(acces.ECHECS_MAX_PAR_ADRESSE):
            code, contenu, entetes = self.connecter("faux", **{"Fly-Client-IP": "1.1.1.1"})
            self.assertEqual((code, entetes["Set-Cookie"]), (401, None))
            self.assertNotIn("faux", contenu)
        self.assertEqual(self.connecter(FAMILLE, **{"Fly-Client-IP": "1.1.1.1"})[0], 429)
        self.assertEqual(self.connecter(FAMILLE, **{"Fly-Client-IP": "2.2.2.2"})[0], 303)

    def test_connexion_depuis_un_autre_site_refusee(self) -> None:
        self.assertEqual(self.connecter(FAMILLE, Origin="https://evil.example")[0], 403)

    def test_formulaire_malforme_ou_demesure(self) -> None:
        entetes = {"Content-Type": "application/x-www-form-urlencoded", "Origin": f"https://{HOTE}"}
        self.assertEqual(self.requete("POST", "/connexion", "mot_de_passe=" + "a" * 5000, **entetes)[0], 413)
        self.assertEqual(self.requete("POST", "/connexion", "%ff=%fe&mot_de_passe=%ff", **entetes)[0], 401)

    def test_adresse_illisible(self) -> None:
        self.assertEqual(self.requete("GET", "http://[/")[0], 400)

    def test_envoi_au_compte_gouttes_interrompu(self) -> None:
        with mock.patch.object(serveur, "_DELAI_CORPS_SECONDES", 0.5):
            with socket.create_connection(("127.0.0.1", self.serveur.server_address[1]), timeout=5) as prise:
                debut = time.monotonic()
                prise.sendall(f"POST /connexion HTTP/1.1\r\nHost: {HOTE}\r\nContent-Length: 1000\r\n\r\n".encode())
                reponse = b""
                while not reponse and time.monotonic() - debut < 4:
                    prise.sendall(b"a")
                    prise.settimeout(0.1)
                    try:
                        reponse = prise.recv(100)
                    except TimeoutError:
                        continue
        self.assertIn(b" 408 ", reponse)

    def test_hote_etranger_refuse_mais_controle_de_sante_permis(self) -> None:
        self.assertEqual(self.requete("GET", "/connexion", Host="evil.example")[0], 403)
        self.assertEqual(self.requete("GET", "/sante", Host="172.19.0.2:8080")[:2], (200, "ok"))


class TestServeurFerme(BaseEnLigne):
    mots_de_passe = ("", "")

    def test_ferme_sans_mots_de_passe(self) -> None:
        for chemin in ("/", "/gestion", "/connexion", "/api/arbre", "/js/app.js"):
            code, contenu, _ = self.requete("GET", chemin)
            self.assertEqual(code, 503, chemin)
            self.assertNotIn("Jeanne", contenu)
        self.assertEqual(self.connecter("")[0], 503)
        self.assertEqual(self.requete("GET", "/styles/connexion.css")[0], 200)
        self.assertEqual(self.requete("GET", "/sante")[0], 200)


class TestDemarrage(unittest.TestCase):
    def test_en_local_le_serveur_n_ecoute_que_sur_cette_machine(self) -> None:
        with mock.patch.object(config, "ORIGINE_PUBLIQUE", ""):
            self.assertEqual(serveur.adresse_d_ecoute(), "127.0.0.1")
        with mock.patch.object(config, "ORIGINE_PUBLIQUE", f"https://{HOTE}"):
            self.assertEqual(serveur.adresse_d_ecoute(), "0.0.0.0")  # noqa: S104 (derrière le proxy de l'hébergeur)


if __name__ == "__main__":
    unittest.main()
