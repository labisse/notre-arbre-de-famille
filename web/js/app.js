// Chef d'orchestre : charge l'arbre, suit l'adresse (#/personne/12) et relie les vues aux actions.
// Deux modes sur la même page : « famille » (/) pour consulter, « gestion » (/gestion) pour compléter.

import { api } from "./api.js";
import { confirmer } from "./dialogue.js";
import { annoncer, ecrireReglage, h, lireReglage } from "./dom.js";
import { dessinerFiche } from "./fiche.js";
import * as formulaires from "./formulaires.js";
import { chercherPersonnes, nomComplet, periodeDeVie, prenomUsuel } from "./format.js";
import { ascendance, indexer } from "./parente.js";
import { cranVoisin, disposer, zoomPourToutVoir } from "./disposition.js";
import { dessinerArbre } from "./vue-arbre.js";
import { dessinerDepart } from "./vue-depart.js";
import { dessinerEventail } from "./vue-eventail.js";
import { dessinerImpression } from "./vue-impression.js";
import { dessinerValidation } from "./vue-validation.js";

const MODE = location.pathname.startsWith("/gestion") ? "gestion" : "famille";
const GENERATIONS_MIN = 2;
const GENERATIONS_MAX = 30; // garde-fou : le bouton « + » s'arrête de lui-même quand tous les ancêtres sont affichés
const bornerGenerations = (nombre) => Math.min(GENERATIONS_MAX, Math.max(GENERATIONS_MIN, Number(nombre) || GENERATIONS_MIN));
const ZOOMS = [0.3, 0.45, 0.6, 0.8, 1, 1.25, 1.5]; // les deux plus petites : vue d'ensemble, sans chercher à lire
const ECHELLES = [1, 1.15, 1.3];
const ROUTE_VALIDATION = "#/a-valider";
const ROUTE_DEPART = "#/depart";
const ROUTE_EVENTAIL = "#/eventail";

const zone = (id) => document.getElementById(id);

let etat = Object.freeze({
  arbre: null,
  index: null,
  numeros: new Map(),
  courantId: null,
  generations: bornerGenerations(lireReglage("generations", GENERATIONS_MIN)),
  zoom: lireReglage("zoom", 1),
  echelle: lireReglage("echelle", 1),
  theme: lireReglage("theme", "clair"),
  impression: Object.freeze({ etendue: "tout", taille: "moyenne", depuisArbre: false }),
  choixEventail: null, // place de l'ancêtre montré à côté de l'éventail, retrouvée en y revenant
});

function majEtat(changements) {
  etat = Object.freeze({ ...etat, ...changements });
}

async function charger() {
  const arbre = await api.arbre();
  const index = indexer(arbre);
  majEtat({ arbre, index, numeros: ascendance(index, index.racineId) });
}

function lireRoute() {
  const trouve = location.hash.match(/^#\/personne\/(\d+)$/);
  if (trouve) return { vue: "arbre", id: Number(trouve[1]) };
  const aImprimer = location.hash.match(/^#\/imprimer\/(\d+)$/);
  if (aImprimer) return { vue: "impression", id: Number(aImprimer[1]) };
  const surEventail = location.hash.match(/^#\/eventail(?:\/(\d+))?$/);
  if (surEventail) return { vue: "eventail", id: surEventail[1] ? Number(surEventail[1]) : null };
  if (location.hash === ROUTE_VALIDATION && MODE === "gestion") return { vue: "validation", id: null };
  if (location.hash === ROUTE_DEPART && MODE === "gestion") return { vue: "depart", id: null };
  return { vue: "arbre", id: null };
}

function aller(id) {
  const cible = `#/personne/${id}`;
  if (location.hash === cible) rendre();
  else location.hash = cible;
}

function appliquerApparence() {
  document.documentElement.style.setProperty("--echelle", String(etat.echelle));
  document.documentElement.dataset.theme = etat.theme;
  document.body.dataset.mode = MODE;
}

function montrer(vue) {
  for (const nom of ["arbre", "impression", "eventail", "validation", "depart", "vide"]) zone(`vue-${nom}`).hidden = nom !== vue;
  zone("papier").disabled = vue !== "impression";
}

// ---------- En-tête : navigation et recherche ----------

function boutonNav(libelle, action, { classe = "bouton", actif = false } = {}) {
  return h("button", { type: "button", classe, "aria-current": actif ? "page" : null, onclick: action }, libelle);
}

function dessinerNavigation(vue, courantId) {
  const racineId = etat.index.racineId;
  const elements = [
    boutonNav("← Retour", () => history.back()),
    racineId !== null && boutonNav("Point de départ", () => aller(racineId)),
    racineId !== null && boutonNav("Éventail", () => { location.hash = ROUTE_EVENTAIL; }, { actif: vue === "eventail" }),
    vue === "arbre" && courantId !== null && boutonNav("Imprimer", () => {
      majEtat({ impression: Object.freeze({ ...etat.impression, depuisArbre: true }) });
      location.hash = `#/imprimer/${courantId}`;
    }),
  ];
  if (MODE === "gestion") {
    const nb = etat.arbre.nb_a_valider;
    elements.push(
      boutonNav(nb ? `À valider (${nb})` : "À valider", () => { location.hash = ROUTE_VALIDATION; },
        { classe: nb ? "bouton bouton--alerte" : "bouton", actif: vue === "validation" }),
    );
  }
  zone("navigation").replaceChildren(...elements.filter(Boolean));
}

function installerReglages() {
  const libelleTaille = () => {
    const suivante = ECHELLES[(ECHELLES.indexOf(etat.echelle) + 1) % ECHELLES.length];
    zone("taille").textContent = suivante > etat.echelle ? "Texte plus grand" : "Texte normal";
    return suivante;
  };
  libelleTaille();
  zone("taille").addEventListener("click", () => {
    const echelle = libelleTaille();
    majEtat({ echelle });
    ecrireReglage("echelle", echelle);
    appliquerApparence();
    libelleTaille();
    rendre();
  });
  zone("theme").addEventListener("click", () => {
    const theme = etat.theme === "clair" ? "sombre" : "clair";
    majEtat({ theme });
    ecrireReglage("theme", theme);
    appliquerApparence();
  });
}

function installerRecherche() {
  const champ = zone("recherche");
  const liste = zone("resultats");
  const fermer = () => {
    liste.hidden = true;
    liste.replaceChildren();
  };
  champ.addEventListener("input", () => {
    const trouves = chercherPersonnes(etat.arbre.personnes, champ.value);
    if (!champ.value.trim()) return fermer();
    liste.replaceChildren(
      ...(trouves.length
        ? trouves.map((personne) =>
            h("li", {},
              h("button", { type: "button", classe: "proche", onclick: () => { champ.value = ""; fermer(); aller(personne.id); } },
                h("span", { classe: "proche__nom" }, nomComplet(personne)),
                h("span", { classe: "proche__detail" }, periodeDeVie(personne)))))
        : [h("li", { classe: "recherche__vide" }, "Personne ne porte ce nom dans l'arbre.")]),
    );
    liste.hidden = false;
    return undefined;
  });
  champ.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape") fermer();
  });
  document.addEventListener("click", (evenement) => {
    if (!evenement.target.closest(".recherche")) fermer();
  });
}

// ---------- Barre d'outils de l'arbre ----------

function dessinerOutils() {
  const regler = (cle, valeur) => {
    majEtat({ [cle]: valeur });
    ecrireReglage(cle, valeur);
    rendre();
  };
  const plusPetit = cranVoisin(ZOOMS, etat.zoom, -1);
  const plusGrand = cranVoisin(ZOOMS, etat.zoom, 1);
  const ancetresCaches = Boolean(etat.index)
    && disposer(etat.index, etat.courantId, etat.generations).cartes.some((carte) => carte.parentsMasques);
  const toutVoir = () => {
    const conteneur = zone("arbre");
    const arbre = disposer(etat.index, etat.courantId, etat.generations);
    regler("zoom", zoomPourToutVoir(arbre, { largeur: conteneur.clientWidth, hauteur: conteneur.clientHeight }));
  };
  zone("outils").replaceChildren(
    h("div", { classe: "outils__groupe", role: "group", "aria-labelledby": "libelle-generations" },
      h("span", { classe: "outils__libelle", id: "libelle-generations" }, "Générations"),
      h("button", { type: "button", classe: "bouton bouton--chiffre", "aria-label": "Afficher une génération de moins",
        disabled: etat.generations <= GENERATIONS_MIN, onclick: () => regler("generations", bornerGenerations(etat.generations - 1)) }, "−"),
      h("span", { classe: "outils__valeur" }, String(etat.generations)),
      h("button", { type: "button", classe: "bouton bouton--chiffre", "aria-label": "Afficher une génération de plus",
        disabled: !ancetresCaches || etat.generations >= GENERATIONS_MAX, onclick: () => regler("generations", bornerGenerations(etat.generations + 1)) }, "+")),
    h("div", { classe: "outils__groupe", role: "group", "aria-labelledby": "libelle-taille" },
      h("span", { classe: "outils__libelle", id: "libelle-taille" }, "Taille"),
      h("button", { type: "button", classe: "bouton bouton--chiffre", "aria-label": "Réduire l'arbre", disabled: plusPetit === null,
        onclick: () => regler("zoom", plusPetit) }, "−"),
      h("button", { type: "button", classe: "bouton bouton--chiffre", "aria-label": "Agrandir l'arbre", disabled: plusGrand === null,
        onclick: () => regler("zoom", plusGrand) }, "+"),
      h("button", { type: "button", classe: "bouton", "aria-label": "Tout voir : ajuster l'arbre entier à l'écran",
        onclick: toutVoir }, "Tout voir")),
  );
}

// ---------- Actions ----------

async function rafraichir(message) {
  await charger();
  await rendre();
  if (message) annoncer(message);
}

/** Exécute une action directe (sans fenêtre) et affiche son erreur éventuelle. */
async function tenter(action, message) {
  try {
    await action();
    await rafraichir(message);
  } catch (erreur) {
    annoncer(erreur instanceof Error ? erreur.message : "Une erreur est survenue.", "erreur");
  }
}

const actions = Object.freeze({
  choisir: aller,
  laisserSouvenir: async (personne, type) => {
    if (await formulaires.laisserSouvenir(personne, type)) {
      await rafraichir(type === "souvenir" ? "Merci ! Votre souvenir a bien été envoyé." : "Merci ! Votre remarque a bien été envoyée.");
    }
  },
  modifier: async (personne) => {
    if (await formulaires.modifierPersonne(personne)) await rafraichir("La fiche est enregistrée.");
  },
  ajouterProche: async (personne, lien) => {
    const { index } = etat;
    const conjoints = (index.conjoints.get(personne.id) || []).map(({ id }) => index.parId.get(id)).filter(Boolean);
    const existantes = etat.arbre.personnes
      .filter((autre) => autre.id !== personne.id)
      .sort((a, b) => nomComplet(a).localeCompare(nomComplet(b), "fr"));
    const proche = await formulaires.ajouterProche(personne, lien, { existantes, conjoints });
    if (proche) await rafraichir(`${nomComplet(proche)} est dans l'arbre.`);
  },
  ajouterSource: async (personne) => {
    if (await formulaires.ajouterSource(personne)) await rafraichir("Le document est ajouté à la fiche.");
  },
  supprimerSource: async (source) => {
    if (await confirmer("Retirer ce document ?", `« ${source.titre} » ne sera plus rattaché à cette fiche.`, "Retirer")) {
      await tenter(() => api.supprimerSource(source.id), "Le document est retiré.");
    }
  },
  rechercherDeces: (personne) =>
    tenter(async () => {
      const trouvees = await api.rechercherDeces(personne.id);
      annoncer(trouvees.length
        ? `${trouvees.length} correspondance(s) trouvée(s) : à vérifier dans « À valider ».`
        : "Aucune nouvelle correspondance dans le fichier des décès.");
    }),
  definirRacine: (personne) =>
    tenter(() => api.definirRacine(personne.id), `L'arbre part maintenant de ${prenomUsuel(personne) || nomComplet(personne)}.`),
  supprimer: async (personne) => {
    const accord = await confirmer(
      `Supprimer ${nomComplet(personne)} ?`,
      "Sa fiche, ses documents et ses souvenirs seront retirés de l'arbre. Ses proches restent dans l'arbre.",
      "Supprimer définitivement",
    );
    if (!accord) return;
    try {
      await api.supprimerPersonne(personne.id);
      await charger();
      location.hash = "";
      await rendre();
      annoncer("La personne est supprimée.");
    } catch (erreur) {
      annoncer(erreur instanceof Error ? erreur.message : "Une erreur est survenue.", "erreur");
    }
  },
  accepter: (proposition) => tenter(() => api.accepterProposition(proposition.id), "Proposition acceptée : l'arbre est à jour."),
  rejeter: (proposition) => tenter(() => api.rejeterProposition(proposition.id), "Proposition refusée."),
  classerSouvenir: (souvenir, statut) =>
    tenter(() => api.classerSouvenir(souvenir.id, statut), statut === "publie" ? "Le souvenir est publié sur la fiche." : "Message classé."),
});

// ---------- Vues ----------

function afficherVide() {
  montrer("vide");
  const contenu =
    MODE === "gestion"
      ? [
          h("h2", {}, "Commençons votre arbre"),
          h("p", {}, "Le plus simple : saisissez d'un coup vous-même, vos parents et vos grands-parents. Vous compléterez ensuite, personne par personne."),
          h("button", { type: "button", classe: "bouton bouton--principal", onclick: () => { location.hash = ROUTE_DEPART; } },
            "Saisir ma famille proche"),
          h("button", { type: "button", classe: "bouton", onclick: async () => {
            const personne = await formulaires.creerPersonne();
            if (personne) { await charger(); aller(personne.id); }
          } }, "Ajouter une seule personne"),
        ]
      : [h("h2", {}, "L'arbre est encore vide"), h("p", {}, "Les premières personnes n'ont pas encore été ajoutées.")];
  zone("vue-vide").replaceChildren(...contenu);
}

function afficherDepart() {
  // Un nouveau rendu (taille du texte, par exemple) ne doit pas effacer une saisie en cours.
  const dejaAffiche = !zone("vue-depart").hidden;
  montrer("depart");
  if (dejaAffiche) return;
  dessinerDepart(zone("vue-depart"), {
    index: etat.index,
    surEnregistrement: async (personnes) => {
      const { racine_id: racineId, creees } = await api.saisirDepart(personnes);
      await charger();
      aller(racineId);
      annoncer(creees.length > 1 ? `${creees.length} personnes sont dans l'arbre.` : `${nomComplet(creees[0])} est dans l'arbre.`);
    },
    surAnnulation: () => { location.hash = ""; },
  });
  zone("contenu").scrollTop = 0;
}

async function afficherValidation() {
  montrer("validation");
  try {
    const [propositions, souvenirs] = await Promise.all([api.propositions(), api.souvenirs()]);
    dessinerValidation(zone("vue-validation"), { propositions, souvenirs, index: etat.index, actions });
  } catch (erreur) {
    annoncer(erreur instanceof Error ? erreur.message : "Une erreur est survenue.", "erreur");
  }
}

async function afficherArbre(id) {
  const depuisAutreVue = ["impression", "eventail"].some((nom) => !zone(`vue-${nom}`).hidden);
  montrer("arbre");
  const changement = etat.courantId !== id;
  majEtat({ courantId: id });
  const conteneur = zone("arbre");
  const focusDansArbre = conteneur.contains(document.activeElement);
  dessinerOutils();
  dessinerArbre(conteneur, {
    index: etat.index,
    courantId: id,
    generations: etat.generations,
    zoom: etat.zoom,
    numeros: etat.numeros,
    surChoix: aller,
  });
  if (focusDansArbre || depuisAutreVue) conteneur.querySelector(".carte--focus")?.focus({ preventScroll: true });
  try {
    const detail = await api.personne(id);
    if (etat.courantId !== id) return; // une autre personne a été choisie entre-temps
    dessinerFiche(zone("fiche"), { detail, index: etat.index, numeros: etat.numeros, mode: MODE, actions });
    if (changement) zone("fiche").scrollTop = 0;
  } catch (erreur) {
    annoncer(erreur instanceof Error ? erreur.message : "Une erreur est survenue.", "erreur");
  }
}

function afficherImpression(id) {
  const premiereFois = zone("vue-impression").hidden;
  montrer("impression");
  dessinerImpression(zone("vue-impression"), {
    index: etat.index,
    numeros: etat.numeros,
    courantId: id,
    generationsEcran: etat.generations,
    generationsMax: GENERATIONS_MAX,
    reglages: etat.impression,
    surReglage: (changements) => {
      majEtat({ impression: Object.freeze({ ...etat.impression, ...changements }) });
      afficherImpression(id);
    },
    // Revenir en arrière plutôt qu'avancer : sinon « ← Retour » rouvrirait l'écran d'impression.
    surAnnulation: () => (etat.impression.depuisArbre ? history.back() : location.replace(`#/personne/${id}`)),
  });
  if (premiereFois) {
    zone("contenu").scrollTop = 0;
    zone("vue-impression").querySelector("h2").focus({ preventScroll: true });
  }
}

function afficherEventail(id) {
  const conteneur = zone("vue-eventail");
  const depuisAutreVue = conteneur.hidden;
  montrer("eventail");
  const centreId = etat.numeros.has(id) ? id : etat.index.racineId;
  const nouveauCentre = conteneur.dataset.centre !== String(centreId);
  dessinerEventail(conteneur, {
    index: etat.index,
    numeros: etat.numeros,
    centreId,
    choixNumero: etat.choixEventail,
    surChoix: (choixEventail) => majEtat({ choixEventail }),
    surCentre: (cible) => { location.hash = cible === etat.index.racineId ? ROUTE_EVENTAIL : `${ROUTE_EVENTAIL}/${cible}`; },
    surPersonne: aller,
  });
  conteneur.dataset.centre = String(centreId);
  if (depuisAutreVue || nouveauCentre) {
    zone("contenu").scrollTop = 0;
    conteneur.querySelector("h2").focus({ preventScroll: !nouveauCentre });
  }
}

async function rendre() {
  const route = lireRoute();
  const { index, arbre } = etat;
  const id = index.parId.has(route.id) ? route.id : (index.racineId ?? arbre.personnes[0]?.id ?? null);
  dessinerNavigation(route.vue, id);
  if (route.vue === "depart") return afficherDepart();
  if (!etat.arbre.personnes.length) return afficherVide();
  if (route.vue === "validation") return afficherValidation();
  if (route.vue === "eventail" && index.racineId !== null) return afficherEventail(route.id);
  if (route.vue === "impression") return afficherImpression(id);
  return afficherArbre(id);
}

/** L'éventail dépend de la place disponible : il se redessine quand la fenêtre change de largeur. */
function suivreLargeur(conteneur, redessiner) {
  let largeur = conteneur.clientWidth;
  new ResizeObserver(() => {
    const nouvelle = conteneur.clientWidth;
    if (nouvelle === 0 || nouvelle === largeur) return; // 0 : une autre page est affichée
    largeur = nouvelle;
    requestAnimationFrame(redessiner);
  }).observe(conteneur);
}

async function demarrer() {
  appliquerApparence();
  try {
    await charger();
  } catch (erreur) {
    montrer("vide");
    zone("vue-vide").replaceChildren(
      h("h2", {}, "L'arbre ne peut pas s'afficher"),
      h("p", {}, erreur instanceof Error ? erreur.message : "Une erreur est survenue."),
      h("button", { type: "button", classe: "bouton bouton--principal", onclick: () => location.reload() }, "Réessayer"),
    );
    return;
  }
  installerRecherche();
  installerReglages();
  window.addEventListener("hashchange", rendre);
  await rendre();
  suivreLargeur(zone("vue-eventail"), () => {
    const { vue, id } = lireRoute();
    if (vue === "eventail") afficherEventail(id);
  });
}

demarrer();
