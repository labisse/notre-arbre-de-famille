"""Accès par mot de passe, pour la version en ligne uniquement.

Deux mots de passe, donc deux rôles : « famille » (consulter, laisser un souvenir) et « gestion »
(tout). La session tient dans un cookie signé ; changer un mot de passe ferme toutes les sessions.
"""

import hashlib
import hmac
import html
import ipaddress
import os
import re
import secrets
import threading
import time
import unicodedata
from collections import deque
from collections.abc import Callable
from pathlib import Path

FAMILLE = "famille"
GESTION = "gestion"
PAGE_CONNEXION = "/connexion"
PAGE_GESTION = "/gestion"

LONGUEUR_MIN_MOT_DE_PASSE = 4
DUREE_SESSION_SECONDES = 90 * 24 * 3600  # trois mois : personne ne doit retaper le mot de passe chaque jour
ECHECS_MAX_PAR_ADRESSE = 10
ECHECS_MAX_TOTAL = 200
FENETRE_ECHECS_SECONDES = 15 * 60

_NOM_COOKIE = "__Host-arbre"
_OCTETS_CLE = 32
_JETON = re.compile(r"(famille|gestion)\.([0-9]{1,12})\.([0-9a-f]{64})")
# Ce que la famille peut faire ; toute autre adresse de l'API est réservée à la gestion.
_API_FAMILLE = (
    ("GET", re.compile(r"/api/arbre")),
    ("GET", re.compile(r"/api/personnes/\d+")),
    ("POST", re.compile(r"/api/personnes/\d+/souvenirs")),
)


def _normaliser(mot_de_passe: str) -> bytes:
    """Un accent tapé sur un Mac ou sur un PC, une espace en trop : même mot de passe."""
    return unicodedata.normalize("NFC", mot_de_passe.strip()).encode()


class Acces:
    """Vérifie les mots de passe et les jetons de session."""

    def __init__(
        self, mot_de_passe_famille: str, mot_de_passe_gestion: str, cle: bytes, horloge: Callable[[], float] = time.time
    ) -> None:
        self._famille = _normaliser(mot_de_passe_famille)
        self._gestion = _normaliser(mot_de_passe_gestion)
        self._cle = hmac.digest(cle, self._famille + b"\0" + self._gestion, "sha256")
        self._horloge = horloge

    def role_du_mot_de_passe(self, saisie: str) -> str | None:
        """Rôle ouvert par ce mot de passe, ou None s'il est faux."""
        propose = _normaliser(saisie)
        est_famille = hmac.compare_digest(propose, self._famille)
        est_gestion = hmac.compare_digest(propose, self._gestion)
        return GESTION if est_gestion else FAMILLE if est_famille else None

    def _signer(self, contenu: str) -> str:
        return hmac.new(self._cle, contenu.encode(), hashlib.sha256).hexdigest()

    def creer_jeton(self, role: str) -> str:
        """Jeton de session signé : rôle, expiration, signature."""
        contenu = f"{role}.{int(self._horloge()) + DUREE_SESSION_SECONDES}"
        return f"{contenu}.{self._signer(contenu)}"

    def role_du_jeton(self, jeton: str) -> str | None:
        """Rôle porté par un jeton valide et non expiré, sinon None."""
        trouve = _JETON.fullmatch(jeton)
        if trouve is None:
            return None
        role, expiration, signature = trouve.groups()
        if not hmac.compare_digest(signature, self._signer(f"{role}.{expiration}")):
            return None
        return role if int(expiration) > self._horloge() else None

    def role_du_cookie(self, entete: str) -> str | None:
        """Rôle porté par l'en-tête `Cookie`, sinon None."""
        prefixe = f"{_NOM_COOKIE}="
        jetons = (morceau.strip().removeprefix(prefixe) for morceau in entete.split(";") if prefixe in morceau)
        return next((role for role in map(self.role_du_jeton, jetons) if role), None)


def ouvrir(mot_de_passe_famille: str, mot_de_passe_gestion: str, cle: bytes) -> Acces | None:
    """Accès prêt à servir, ou None : le site reste fermé si un mot de passe manque, est court ou répété."""
    propres = {_normaliser(mot_de_passe_famille).decode(), _normaliser(mot_de_passe_gestion).decode()}
    if len(propres) < 2 or any(len(propre) < LONGUEUR_MIN_MOT_DE_PASSE for propre in propres):
        return None
    return Acces(mot_de_passe_famille, mot_de_passe_gestion, cle)


def cle_de_session(chemin: Path) -> bytes:
    """Clé aléatoire gardée à côté de la base ; créée au premier démarrage."""
    try:
        descripteur = os.open(chemin, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        cle = chemin.read_bytes()
        if len(cle) != _OCTETS_CLE:
            raise ValueError(f"Clé de session abîmée : supprimez {chemin}, elle sera recréée.") from None
        return cle
    with os.fdopen(descripteur, "wb") as flux:
        cle = secrets.token_bytes(_OCTETS_CLE)
        flux.write(cle)
    return cle


def adresse_a_freiner(adresse: str) -> str:
    """Une connexion IPv6 dispose d'une infinité d'adresses : elles comptent pour une seule."""
    try:
        ip = ipaddress.ip_address(adresse)
    except ValueError:
        return "inconnue"
    return str(ip) if ip.version == 4 else str(ipaddress.ip_network(f"{adresse}/64", strict=False))


class Frein:
    """Limite les essais de mot de passe, par adresse et au total."""

    def __init__(self, horloge: Callable[[], float] = time.time) -> None:
        self._horloge = horloge
        self._essais: deque[tuple[float, str]] = deque()
        self._verrou = threading.Lock()

    def essai_permis(self, adresse: str) -> bool:
        """Compte cet essai et dit s'il est permis. Un essai refusé n'allonge pas l'attente."""
        with self._verrou:
            debut = self._horloge() - FENETRE_ECHECS_SECONDES
            while self._essais and self._essais[0][0] < debut:
                self._essais.popleft()
            deja = sum(1 for _, autre in self._essais if autre == adresse)
            # Au-delà du plafond général, seules les adresses qui ont déjà échoué attendent :
            # une attaque ne doit pas empêcher la famille d'entrer.
            if deja >= ECHECS_MAX_PAR_ADRESSE or (deja and len(self._essais) >= ECHECS_MAX_TOTAL):
                return False
            self._essais.append((self._horloge(), adresse))
            return True

    def oublier_dernier(self, adresse: str) -> None:
        """Retire l'essai qui vient de réussir ; les échecs précédents restent comptés."""
        with self._verrou:
            for position in range(len(self._essais) - 1, -1, -1):
                if self._essais[position][1] == adresse:
                    del self._essais[position]
                    return


def api_permise(role: str, methode: str, chemin: str) -> bool:
    """Dit si ce rôle peut appeler cette route de l'API."""
    return role == GESTION or any(methode == m and motif.fullmatch(chemin) for m, motif in _API_FAMILLE)


def suite_sure(suite: str) -> str:
    """Page à ouvrir après la connexion : jamais une adresse extérieure."""
    return PAGE_GESTION if suite == PAGE_GESTION else "/"


def entete_cookie(jeton: str) -> str:
    """Valeur de l'en-tête `Set-Cookie` qui ouvre la session."""
    return f"{_NOM_COOKIE}={jeton}; Path=/; Max-Age={DUREE_SESSION_SECONDES}; Secure; HttpOnly; SameSite=Lax"


def _page(titre: str, contenu: str) -> bytes:
    return f"""<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>{html.escape(titre)}</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/icone.png" />
    <link rel="stylesheet" href="/styles/tokens.css" />
    <link rel="stylesheet" href="/styles/base.css" />
    <link rel="stylesheet" href="/styles/connexion.css" />
  </head>
  <body class="connexion">
    <main class="accueil">
      <h1>{html.escape(titre)}</h1>
      {contenu}
    </main>
  </body>
</html>
""".encode()


def page_connexion(suite: str, erreur: str = "") -> bytes:
    """Page HTML du mot de passe ; `suite` est la page à ouvrir ensuite."""
    suite = suite_sure(suite)
    consigne = (
        "Cette partie sert à compléter l'arbre. Tapez le mot de passe de gestion."
        if suite == PAGE_GESTION
        else "Tapez le mot de passe de la famille pour ouvrir l'arbre."
    )
    alerte = f'<p class="connexion__erreur" id="erreur" role="alert">{html.escape(erreur)}</p>' if erreur else ""
    decrit = ' aria-describedby="erreur" aria-invalid="true"' if erreur else ""
    retour = '<a class="bouton" href="/">Annuler et revenir à l\'arbre</a>' if suite == PAGE_GESTION else ""
    return _page(
        "Notre arbre de famille",
        f"""<p>{html.escape(consigne)}</p>
      {alerte}
      <form class="connexion__formulaire" method="post" action="{PAGE_CONNEXION}">
        <input type="hidden" name="suite" value="{html.escape(suite)}" />
        <label for="mot-de-passe">Mot de passe</label>
        <input id="mot-de-passe" name="mot_de_passe" type="password" autocomplete="current-password"
          autocapitalize="none" spellcheck="false" required autofocus{decrit} />
        <button type="submit" class="bouton bouton--principal">Ouvrir l'arbre</button>
      </form>
      {retour}""",
    )


def page_fermee() -> bytes:
    """Page HTML affichée tant que les mots de passe ne sont pas définis."""
    return _page("Bientôt ouvert", "<p>Ce site n'est pas encore ouvert. Revenez un peu plus tard.</p>")
