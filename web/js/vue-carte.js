// Écran « Carte » : un rond par commune, d'autant plus grand que la famille y est nombreuse.
// Les ronds se touchent à la souris ou au doigt ; la liste à côté donne la même chose, en gros boutons.

import { creerRepertoire, placerNoms, rayonPour, repartir } from "./carte.js";
import { h, svg } from "./dom.js";
import { nomComplet, phraseDeces, phraseNaissance } from "./format.js";
import { coteDe } from "./parente.js";

const ZOOMS = [1, 2, 4, 8, 16];
const TEXTE = Object.freeze({ caractere: 0.56, ligne: 1.25 }); // largeur moyenne d'une lettre et hauteur de ligne, en em
const SOURCE_CONTOURS = "https://www.data.gouv.fr/datasets/contours-administratifs/";
const NOMBRE_ECRIT_DES = 4; // en dessous, le rond est trop petit pour contenir un chiffre

let chargement = null;

async function lireFichier(nom) {
  const reponse = await fetch(`/carte/${nom}.json`);
  if (!reponse.ok) throw new Error(`Carte indisponible (${reponse.status})`);
  return reponse.json();
}

/** Charge le fond de carte et les communes, une seule fois. */
export function chargerCarte() {
  chargement ??= Promise.all([lireFichier("france"), lireFichier("communes")])
    .then(([france, communes]) => ({ france, repertoire: creerRepertoire(communes, france.departements) }))
    .catch((erreur) => {
      chargement = null; // pour pouvoir réessayer
      throw erreur;
    });
  return chargement;
}

/** Mention due aux sources de la carte (licence ODbL pour les contours, Licence Ouverte pour l'INSEE). */
const mentionDesSources = () => h("p", { classe: "france__reste" },
  "Fond de carte : ",
  h("a", { href: SOURCE_CONTOURS, target: "_blank", rel: "noopener noreferrer" }, "contours administratifs de data.gouv.fr"),
  ", d'après l'IGN et OpenStreetMap, licence ODbL. Anciennes communes : source Insee, 2026.");

const compter = (nombre) => `${nombre} personne${nombre > 1 ? "s" : ""}`;

/** « Haute-Savoie · 15 personnes · autrefois Annecy-le-Vieux » */
const resumer = ({ anciens, presences }, departement) =>
  [departement, compter(presences.length), anciens.length ? `autrefois ${anciens.join(", ")}` : null].filter(Boolean).join(" · ");

/** Côté de la famille présent dans un lieu, d'après les ancêtres directs qui y sont. */
function coteDuLieu({ presences }, numeros) {
  const cotes = new Set(presences.map(({ id }) => numeros.get(id)).filter(Boolean).map(coteDe).filter(Boolean));
  return cotes.size === 1 ? [...cotes][0] : "mixte";
}

function dessinerPlan({ france, lieux, numeros, choisi, zoom, place, corps, surLieu }) {
  const unite = Math.min(place.largeur / france.largeur, place.hauteur / france.hauteur) * zoom;
  const [largeur, hauteur] = [france.largeur * unite, france.hauteur * unite];
  const plan = svg("svg", { class: "france__plan", width: largeur, height: hauteur, role: "img",
    "aria-label": "Carte de France des lieux de la famille. La liste des communes donne les mêmes informations." });
  const contours = svg("g", { transform: `scale(${unite})` });
  contours.append(...france.departements.map(({ trace }) => svg("path", { d: trace, class: "france__departement" })));

  const points = lieux.map((lieu) => ({ ...lieu, x: lieu.x * unite, y: lieu.y * unite, rayon: rayonPour(lieu.presences.length) }));
  // Dessinés du plus grand au plus petit pour que tous restent visibles ; le lieu choisi passe devant.
  const enOrdre = [...points].sort((a, b) => Number(a.cle === choisi?.cle) - Number(b.cle === choisi?.cle));
  const ronds = enOrdre.map((point) => {
    const actif = point.cle === choisi?.cle;
    const groupe = svg("g", { class: `france__lieu france__lieu--${coteDuLieu(point, numeros)}${actif ? " france__lieu--actif" : ""}` });
    const titre = svg("title");
    titre.textContent = `${point.nom} : ${compter(point.presences.length)}`;
    groupe.append(titre, svg("circle", { cx: point.x, cy: point.y, r: point.rayon }));
    if (point.presences.length >= NOMBRE_ECRIT_DES) {
      const nombre = svg("text", { x: point.x, y: point.y, class: "france__nombre" });
      nombre.textContent = String(point.presences.length);
      groupe.append(nombre);
    }
    groupe.addEventListener("click", () => surLieu(point.cle));
    return groupe;
  });
  // Le lieu choisi passe en premier : son nom est toujours écrit s'il y a la place.
  const parImportance = [...points].sort((a, b) => Number(b.cle === choisi?.cle) - Number(a.cle === choisi?.cle));
  const noms = placerNoms(parImportance, { largeur, hauteur, caractere: corps * TEXTE.caractere, ligne: corps * TEXTE.ligne })
    .map(({ nom, x, y, ancre }) => {
      const texte = svg("text", { x, y, class: "france__nom", "text-anchor": ancre });
      texte.textContent = nom;
      return texte;
    });
  plan.append(contours, ...ronds, ...noms);
  return { plan, unite };
}

function dessinerPresences(presences, index, surPersonne) {
  const annee = ({ id }) => index.parId.get(id).naissance_date ?? index.parId.get(id).deces_date ?? "9999";
  return h("ul", { classe: "france__liste" },
    [...presences].sort((a, b) => annee(a).localeCompare(annee(b))).map(({ id, evenements }) => {
      const personne = index.parId.get(id);
      const phrases = evenements.map((evenement) => (evenement === "naissance" ? phraseNaissance(personne) : phraseDeces(personne)));
      return h("li", {},
        h("button", { type: "button", classe: "proche", onclick: () => surPersonne(id) },
          h("span", { classe: "proche__nom" }, nomComplet(personne)),
          h("span", { classe: "proche__detail" }, phrases.join(". "))));
    }));
}

function dessinerDetail(lieu, departement, { index, surLieu, surPersonne }) {
  return [
    h("button", { type: "button", classe: "bouton", onclick: () => surLieu(null) }, "← Toutes les communes"),
    h("h3", {}, lieu.nom),
    h("p", {}, resumer(lieu, departement)),
    dessinerPresences(lieu.presences, index, surPersonne),
  ];
}

function dessinerListe({ lieux, horsCarte, sansLieu }, nomDepartement, { index, surLieu, surPersonne }) {
  return [
    h("h3", {}, `${lieux.length} commune${lieux.length > 1 ? "s" : ""}`),
    h("ul", { classe: "france__liste" }, lieux.map((lieu) =>
      h("li", {},
        h("button", { type: "button", classe: "proche", "data-cle": `lieu ${lieu.cle}`, onclick: () => surLieu(lieu.cle) },
          h("span", { classe: "proche__nom" }, lieu.nom),
          h("span", { classe: "proche__detail" }, resumer(lieu, nomDepartement.get(lieu.departement))))))),
    horsCarte.length ? h("h3", {}, "Pas sur la carte") : null,
    horsCarte.map(({ nom, etat, presences }) => [
      h("p", {}, h("strong", {}, nom), etat === "ambigu"
        ? " : plusieurs communes portent ou ont porté ce nom. Le département sur la fiche aide à choisir, par exemple « Saint-Aubin (Jura) »."
        : " : lieu non reconnu, peut-être à l'étranger."),
      dessinerPresences(presences, index, surPersonne),
    ]),
    sansLieu ? h("p", { classe: "france__reste" }, `${compter(sansLieu)} sans lieu connu pour l'instant.`) : null,
  ];
}

/**
 * Dessine la carte de France des lieux de la famille.
 * @param {HTMLElement} conteneur
 * @param {{fond: {france: object, repertoire: object}, index: object, numeros: Map<number, number>,
 *   zoom: number, lieu: string|null, surZoom: (zoom: number) => void, surLieu: (cle: string|null) => void,
 *   surPersonne: (id: number) => void}} options
 */
export function dessinerCarte(conteneur, { fond, index, numeros, zoom, lieu, surZoom, surLieu, surPersonne }) {
  const { france, repertoire } = fond;
  const repartition = repartir([...index.parId.values()], repertoire);
  const { lieux } = repartition;
  const choisi = lieux.find(({ cle }) => cle === lieu) ?? null;
  const rang = ZOOMS.indexOf(zoom);
  const actions = { index, surLieu, surPersonne };
  const nomDepartement = new Map(france.departements.map(({ code, nom }) => [code, nom]));

  const boutonZoom = (cle, libelle, aide, zoomVoulu, actif) =>
    h("button", { type: "button", classe: libelle.length === 1 ? "bouton bouton--chiffre" : "bouton", "aria-label": aide,
      "data-cle": cle, disabled: !actif, onclick: () => surZoom(zoomVoulu) }, libelle);
  const cadre = h("div", { classe: "france__cadre", tabindex: "0", role: "region", "aria-label": "Carte : faites défiler pour vous déplacer" });
  const volet = h("section", { classe: "france__volet", "aria-label": "Communes et personnes" },
    choisi ? dessinerDetail(choisi, nomDepartement.get(choisi.departement), actions) : dessinerListe(repartition, nomDepartement, actions),
    mentionDesSources());

  const ancien = conteneur.querySelector(".france__cadre");
  const lieuPrecedent = ancien?.dataset.lieu || null;
  const memeLieu = ancien !== null && lieuPrecedent === (choisi?.cle ?? null);
  // Agrandie, la carte garde ce qu'on regardait ; entière, elle s'agrandit vers le lieu choisi ou le plus important.
  const vise = memeLieu && ancien.scrollWidth > ancien.clientWidth
    ? { x: ((ancien.scrollLeft + ancien.clientWidth / 2) / ancien.scrollWidth) * france.largeur,
        y: ((ancien.scrollTop + ancien.clientHeight / 2) / ancien.scrollHeight) * france.hauteur }
    : choisi ?? lieux[0];
  cadre.dataset.lieu = choisi?.cle ?? "";
  const cleActive = conteneur.contains(document.activeElement) ? document.activeElement.dataset.cle ?? "volet" : null;
  conteneur.replaceChildren(
    h("div", { classe: "france__gauche" },
      h("div", { classe: "france__outils" },
        h("h2", { tabindex: "-1" }, "Où a vécu la famille"),
        h("div", { classe: "outils__groupe", role: "group", "aria-label": "Taille de la carte" },
          boutonZoom("moins", "−", "Réduire la carte", ZOOMS[rang - 1], rang > 0),
          boutonZoom("plus", "+", "Agrandir la carte", ZOOMS[rang + 1], rang < ZOOMS.length - 1),
          boutonZoom("tout", "Toute la France", "Voir toute la France", 1, rang > 0))),
      cadre,
      h("ul", { classe: "legende", "aria-label": "Légende" },
        [["paternel", "Côté du père"], ["maternel", "Côté de la mère"], ["mixte", "Les deux, ou autres parents"]].map(([cote, libelle]) =>
          h("li", {}, h("span", { classe: `france__pastille france__pastille--${cote}`, "aria-hidden": "true" }), libelle)))),
    volet,
  );

  const place = { largeur: cadre.clientWidth, hauteur: cadre.clientHeight };
  const corps = parseFloat(getComputedStyle(cadre).fontSize);
  const { plan, unite } = dessinerPlan({ france, lieux, numeros, choisi, zoom, place, corps, surLieu });
  cadre.replaceChildren(plan);
  if (vise) cadre.scrollTo({ left: vise.x * unite - cadre.clientWidth / 2, top: vise.y * unite - cadre.clientHeight / 2 });

  // L'écran est redessiné à chaque appui : on rend la main au même bouton, à la commune qu'on vient de quitter,
  // ou au premier bouton du volet.
  const boutonDe = (cle) => [...conteneur.querySelectorAll("[data-cle]")].find((bouton) => bouton.dataset.cle === cle);
  const quitte = choisi ? null : boutonDe(`lieu ${lieuPrecedent}`);
  const actif = quitte ?? boutonDe(cleActive) ?? volet.querySelector("button");
  if (cleActive) (actif?.disabled ? conteneur.querySelector(".france__outils button:not(:disabled)") : actif)?.focus({ preventScroll: true });
  if (quitte) quitte.scrollIntoView({ block: "center" });
  else if (choisi && ancien && !memeLieu) volet.scrollIntoView({ block: "start" }); // sur téléphone, le volet est sous la carte
}
