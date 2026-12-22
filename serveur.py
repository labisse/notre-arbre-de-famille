"""Serveur de l'arbre généalogique : `python3 serveur.py` puis http://127.0.0.1:8765

Sert l'interface (dossier web/) et l'API JSON. Par défaut il n'écoute que sur cette machine, sans
mot de passe. En ligne (ARBRE_ORIGINE_PUBLIQUE défini), tout passe par les mots de passe de
`arbre/acces.py`, et le site reste fermé tant qu'ils ne sont pas définis.
"""

import json
import logging
import mimetypes
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import SplitResult, parse_qs, parse_qsl, quote, urlsplit

from arbre import acces, api, config, images
from arbre.stockage import Depot

journal = logging.getLogger("arbre.serveur")

_PAGES = {"/": "index.html", "/gestion": "index.html"}
_ENTETES_SECURITE = {
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",  # « no-referrer » viderait l'en-tête Origin du formulaire de connexion
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control": "no-store",
}
_ENTETES_EN_LIGNE = {
    "Strict-Transport-Security": "max-age=31536000",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
}
_TYPE_HTML = "text/html; charset=utf-8"
_TYPE_TEXTE = "text/plain; charset=utf-8"
_TAILLE_MAX_CONNEXION = 2_000  # octets
_DELAI_CONNEXION_SECONDES = 15  # par lecture
_DELAI_CORPS_SECONDES = 10  # au total, contre un envoi au compte-gouttes
_SANS_MOT_DE_PASSE = re.compile(r"/styles/[a-z-]+\.css|/favicon\.svg|/icone\.png")
_CARACTERES_DE_CONTROLE = {code: f"\\x{code:02x}" for code in (*range(0x20), *range(0x7F, 0xA0))}


def chemin_statique(dossier: Path, chemin_url: str) -> Path | None:
    """Fichier du dossier web correspondant à l'URL, ou None s'il sort du dossier."""
    relatif = _PAGES.get(chemin_url, chemin_url.lstrip("/"))
    try:
        cible = (dossier / relatif).resolve()
        if dossier.resolve() not in cible.parents or not cible.is_file():
            return None
    except (ValueError, OSError):  # octet nul, nom trop long…
        return None
    return cible


def creer_gestionnaire(
    depot: Depot,
    dossier_web: Path,
    origines_autorisees: frozenset[str],
    en_ligne: bool = False,
    controle: acces.Acces | None = None,
) -> type:
    """Classe de traitement des requêtes, réglée pour cette base, ces origines et ce contrôle d'accès."""
    hotes_autorises = frozenset(urlsplit(origine).netloc for origine in origines_autorisees)
    entetes_communs = {**_ENTETES_SECURITE, **(_ENTETES_EN_LIGNE if en_ligne else {})}
    frein = acces.Frein()
    dossier_images = depot.chemin.parent / images.NOM_DOSSIER

    class Gestionnaire(BaseHTTPRequestHandler):
        """Une requête HTTP : contrôles d'accès, puis fichier du dossier web ou route de l'API."""
        server_version = "ArbreFamilial"
        timeout = _DELAI_CONNEXION_SECONDES

        def log_message(self, format: str, *args: object) -> None:  # noqa: A002 (signature héritée)
            """Journal sur une ligne, sans caractère de contrôle venu du visiteur."""
            message = (format % args).translate(_CARACTERES_DE_CONTROLE)
            journal.info("%s - %s", self.address_string(), message)

        def _envoyer(self, code: int, type_mime: str, contenu: bytes, **entetes: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", type_mime)
            self.send_header("Content-Length", str(len(contenu)))
            for entete, valeur in {**entetes_communs, **entetes}.items():
                self.send_header(entete.replace("_", "-"), valeur)
            self.end_headers()
            self.wfile.write(contenu)

        def _envoyer_json(self, code: int, corps: dict) -> None:
            self._envoyer(code, "application/json; charset=utf-8", json.dumps(corps, ensure_ascii=False).encode())

        def _refuser(self, code: int, message: str) -> None:
            self._envoyer_json(code, {"succes": False, "donnees": None, "erreur": message, "champ": None})

        def _lire_octets(self, taille_max: int) -> bytes | None:
            """Contenu envoyé. None (et réponse d'erreur envoyée) s'il est trop gros ou trop lent."""
            try:
                reste = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                reste = -1
            if not 0 <= reste <= taille_max:
                self._refuser(413, "Requête trop volumineuse.")
                return None
            limite = time.monotonic() + _DELAI_CORPS_SECONDES
            morceaux: list[bytes] = []
            while reste:
                morceau = self.rfile.read1(reste)
                if not morceau or time.monotonic() > limite:
                    self._refuser(408, "La connexion est trop lente. Réessayez.")
                    return None
                morceaux.append(morceau)
                reste -= len(morceau)
            return b"".join(morceaux)

        def _lire_corps(self) -> dict | None:
            """Corps JSON de la requête. None (et réponse d'erreur envoyée) s'il est invalide."""
            if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
                self._refuser(415, "Le contenu doit être du JSON.")
                return None
            contenu = self._lire_octets(config.TAILLE_MAX_REQUETE)
            if contenu is None:
                return None
            try:
                corps = json.loads(contenu or b"{}")
            except (ValueError, RecursionError):  # JSON invalide, mal encodé ou démesurément imbriqué
                self._refuser(400, "JSON illisible.")
                return None
            if not isinstance(corps, dict):
                self._refuser(400, "Un objet JSON est attendu.")
                return None
            return corps

        def _rediriger(self, cible: str, **entetes: str) -> None:
            self._envoyer(303, _TYPE_HTML, b"", Location=cible, **entetes)

        def _connecter(self) -> None:
            """Reçoit le formulaire du mot de passe et ouvre la session."""
            assert controle is not None
            # L'hébergeur écrit lui-même cet en-tête : un visiteur ne peut pas le falsifier.
            adresse = acces.adresse_a_freiner(self.headers.get("Fly-Client-IP") or self.client_address[0])
            contenu = self._lire_octets(_TAILLE_MAX_CONNEXION)
            if contenu is None:
                return
            champs = parse_qs(contenu.decode("utf-8", "replace"))
            suite = acces.suite_sure(champs.get("suite", ["/"])[0])
            if not frein.essai_permis(adresse):
                message = "Trop d'essais. Attendez un quart d'heure, puis réessayez."
                self._envoyer(429, _TYPE_HTML, acces.page_connexion(suite, message))
                return
            role = controle.role_du_mot_de_passe(champs.get("mot_de_passe", [""])[0])
            if role is None:
                message = "Ce n'est pas le bon mot de passe. Vérifiez les majuscules et réessayez."
                self._envoyer(401, _TYPE_HTML, acces.page_connexion(suite, message))
                return
            frein.oublier_dernier(adresse)
            cible = suite if role == acces.GESTION else "/"
            self._rediriger(cible, Set_Cookie=acces.entete_cookie(controle.creer_jeton(role)))

        def _laisser_passer(self, url: SplitResult) -> bool:
            """En ligne : True si la requête peut continuer ; sinon la réponse est déjà envoyée."""
            if self.command == "GET" and _SANS_MOT_DE_PASSE.fullmatch(url.path):
                return True
            if controle is None:
                self._envoyer(503, _TYPE_HTML, acces.page_fermee())
                return False
            if url.path == acces.PAGE_CONNEXION:
                if self.command == "POST":
                    self._connecter()
                else:
                    suite = parse_qs(url.query).get("suite", ["/"])[0]
                    self._envoyer(200, _TYPE_HTML, acces.page_connexion(suite))
                return False
            role = controle.role_du_cookie(self.headers.get("Cookie", ""))
            if url.path in _PAGES:
                if role == acces.GESTION or (role == acces.FAMILLE and url.path != acces.PAGE_GESTION):
                    return True
                self._rediriger(f"{acces.PAGE_CONNEXION}?suite={quote(url.path, safe='')}")
                return False
            if role is None:
                self._refuser(401, "Tapez le mot de passe pour continuer.")
                return False
            if url.path.startswith("/api/") and not acces.api_permise(role, self.command, url.path):
                self._refuser(403, "Cette action demande le mot de passe de gestion.")
                return False
            return True

        def _traiter(self, avec_corps: bool) -> None:
            try:
                url = urlsplit(self.path)
            except ValueError:
                self._refuser(400, "Adresse illisible.")
                return
            if en_ligne and url.path == "/sante":  # contrôle de l'hébergeur : aucune donnée
                self._envoyer(200, _TYPE_TEXTE, b"ok")
                return
            # Refuse les requêtes venues d'un autre nom d'hôte (protection contre le DNS rebinding).
            if self.headers.get("Host", "") not in hotes_autorises:
                self._refuser(403, "Hôte non autorisé.")
                return
            # Seconde barrière contre une page d'un autre site : aucune écriture venue d'ailleurs.
            origine = self.headers.get("Origin")
            if avec_corps and origine is not None and origine not in origines_autorisees:
                self._refuser(403, "Origine non autorisée.")
                return
            if en_ligne and url.path == "/robots.txt":
                self._envoyer(200, _TYPE_TEXTE, b"User-agent: *\nDisallow: /\n")
                return
            if en_ligne and not self._laisser_passer(url):
                return
            if not url.path.startswith("/api/"):
                if self.command != "GET":
                    self._refuser(405, "Méthode non autorisée.")
                    return
                if url.path.startswith(images.PREFIXE_URL):
                    image = images.lire(dossier_images, url.path.removeprefix(images.PREFIXE_URL))
                    if image is None:
                        self._refuser(404, "Image introuvable.")
                    else:
                        self._envoyer(200, images.TYPE_MIME, image)
                    return
                fichier = chemin_statique(dossier_web, url.path)
                if fichier is None:
                    self._refuser(404, "Page introuvable.")
                    return
                type_mime = mimetypes.guess_type(fichier.name)[0] or "application/octet-stream"
                if type_mime.startswith("text/") or type_mime.endswith(("javascript", "json")):
                    type_mime += "; charset=utf-8"
                self._envoyer(200, type_mime, fichier.read_bytes())
                return
            corps: dict | None = {}
            if avec_corps:
                corps = self._lire_corps()
                if corps is None:
                    return
            reponse = api.traiter(depot, self.command, url.path, dict(parse_qsl(url.query)), corps or {})
            if reponse.fichier is not None:
                fichier_api = reponse.fichier
                telechargement = f'attachment; filename="{fichier_api.nom}"'
                self._envoyer(
                    reponse.code, fichier_api.type_mime, fichier_api.contenu, Content_Disposition=telechargement
                )
            else:
                self._envoyer_json(reponse.code, reponse.corps or {})

        def do_GET(self) -> None:  # noqa: N802 (nom imposé par http.server)
            self._traiter(avec_corps=False)

        def do_POST(self) -> None:  # noqa: N802
            self._traiter(avec_corps=True)

        def do_PUT(self) -> None:  # noqa: N802
            self._traiter(avec_corps=True)

        def do_DELETE(self) -> None:  # noqa: N802
            self._traiter(avec_corps=True)

    return Gestionnaire


def adresse_d_ecoute() -> str:
    """Cette machine seulement, sauf en ligne où l'hébergeur transmet les visites."""
    return "0.0.0.0" if config.ORIGINE_PUBLIQUE else config.HOTE  # noqa: S104


def creer_serveur(
    depot: Depot,
    hote: str = config.HOTE,
    port: int = config.PORT,
    origine_publique: str = "",
    controle: acces.Acces | None = None,
) -> ThreadingHTTPServer:
    """Serveur local, ou serveur en ligne (et protégé) si `origine_publique` est donnée."""
    serveur = ThreadingHTTPServer((hote, port), BaseHTTPRequestHandler)
    port_reel = serveur.server_address[1]
    origines = {origine_publique} if origine_publique else {f"http://{nom}:{port_reel}" for nom in ("127.0.0.1", "localhost")}
    serveur.RequestHandlerClass = creer_gestionnaire(
        depot, config.DOSSIER_WEB, frozenset(origines), bool(origine_publique), controle
    )
    return serveur


def principal() -> None:
    """Démarre le serveur, local ou en ligne selon `ARBRE_ORIGINE_PUBLIQUE`."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    depot = Depot(config.CHEMIN_BASE)
    controle = None
    if config.ORIGINE_PUBLIQUE:
        cle = acces.cle_de_session(depot.chemin.with_name("cle-session"))
        controle = acces.ouvrir(config.MOT_DE_PASSE_FAMILLE, config.MOT_DE_PASSE_GESTION, cle)
        if controle is None:
            journal.warning(
                "Site fermé : définissez deux mots de passe différents d'au moins %d caractères.",
                acces.LONGUEUR_MIN_MOT_DE_PASSE,
            )
    serveur = creer_serveur(depot, adresse_d_ecoute(), config.PORT, config.ORIGINE_PUBLIQUE, controle)
    journal.info("Arbre familial : %s  (gestion : /gestion)", config.ORIGINE_PUBLIQUE or f"http://{config.HOTE}:{config.PORT}")
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        journal.info("Arrêt du serveur.")
    finally:
        serveur.server_close()


if __name__ == "__main__":
    principal()
