// Dessin de l'arbre : des cartes-boutons posées sur un plan, reliées par des traits.
// Aucun geste complexe : on fait défiler normalement, et un appui sur une carte l'affiche.

import { defilementStable, DIMENSIONS, disposer } from "./disposition.js";
import { h, svg } from "./dom.js";
import { lieuDeNaissance, nomComplet, periodeDeVie, prenomUsuel, STATUTS } from "./format.js";
import { coteDe } from "./parente.js";

/** Trait entre deux cartes, dans le repère du plan. */
export function tracerLien(lien) {
  const milieu = lien.milieu ?? (lien.y1 + lien.y2) / 2;
  const trace =
    lien.type === "union" && lien.y1 === lien.y2
      ? `M ${lien.x1} ${lien.y1} H ${lien.x2}`
      : lien.detour
        ? `M ${lien.x1} ${lien.y1} V ${milieu} H ${lien.detour.x} V ${lien.detour.y} H ${lien.x2} V ${lien.y2}`
        : `M ${lien.x1} ${lien.y1} V ${milieu} H ${lien.x2} V ${lien.y2}`;
  return svg("path", { d: trace, class: `lien lien--${lien.type}` });
}

/** Carte d'une personne : un bouton si `surChoix` est donné, sinon un simple cadre (impression). */
export function creerCarte(carte, personne, numeros, surChoix = null) {
  const statut = STATUTS[personne.statut];
  const numero = numeros.get(personne.id);
  const cote = numero ? coteDe(numero) : null;
  const periode = periodeDeVie(personne);
  const lieu = lieuDeNaissance(personne);
  const classes = ["carte", `carte--${carte.role}`, cote ? `carte--${cote}` : ""].filter(Boolean).join(" ");
  const element = h(
    surChoix ? "button" : "div",
    surChoix
      ? {
          type: "button",
          classe: classes,
          "aria-label": [nomComplet(personne), periode, lieu, statut.libelle].filter(Boolean).join(", "),
          "aria-current": carte.role === "focus" ? "true" : null,
          onclick: () => surChoix(personne.id),
        }
      : { classe: classes },
    h("span", { classe: `carte__statut statut--${personne.statut}`, "aria-hidden": "true" }, statut.icone),
    h("span", { classe: "carte__prenom" }, prenomUsuel(personne) || "?"),
    h("span", { classe: "carte__nom" }, personne.nom || "Nom inconnu"),
    h("span", { classe: "carte__dates" }, periode || "Dates inconnues"),
    lieu && !carte.sansLieu ? h("span", { classe: "carte__lieu", title: lieu }, lieu) : null,
    carte.parentsMasques && h("span", { classe: "carte__suite", "aria-hidden": "true" }, "▲ ses parents"),
  );
  element.style.left = `${carte.x}px`;
  element.style.top = `${carte.y}px`;
  element.style.width = `${carte.largeur ?? DIMENSIONS.largeur}px`;
  element.style.height = `${carte.hauteur ?? DIMENSIONS.hauteur}px`;
  return element;
}

const dernierDessin = new WeakMap(); // par zone : disposition et taille affichées en dernier

/**
 * Dessine l'arbre, centré sur une personne ou, avec `garderPlace`, sur la partie déjà à l'écran.
 * @param {HTMLElement} conteneur zone défilante
 * @param {{index: object, courantId: number, generations: number, zoom: number,
 *   numeros: Map<number, number>, surChoix: (id: number) => void, garderPlace?: boolean}} options
 */
export function dessinerArbre(conteneur, { index, courantId, generations, zoom, numeros, surChoix, garderPlace = false }) {
  const disposition = disposer(index, courantId, generations);
  const { cartes, liens, largeur, hauteur } = disposition;
  const traits = svg("svg", { class: "arbre__traits", width: largeur, height: hauteur, "aria-hidden": "true" });
  traits.append(...liens.map(tracerLien));
  const plan = h(
    "div",
    { classe: "arbre__plan" },
    traits,
    cartes.map((carte) => creerCarte(carte, index.parId.get(carte.id), numeros, surChoix)),
  );
  plan.style.width = `${largeur}px`;
  plan.style.height = `${hauteur}px`;
  plan.style.transform = `scale(${zoom})`;
  const toile = h("div", { classe: "arbre__toile" }, plan);
  toile.style.width = `${largeur * zoom}px`;
  toile.style.height = `${hauteur * zoom}px`;
  const dessin = { ...disposition, zoom };
  const vue = { gauche: conteneur.scrollLeft, haut: conteneur.scrollTop, largeur: conteneur.clientWidth, hauteur: conteneur.clientHeight };
  const place = garderPlace ? defilementStable({ avant: dernierDessin.get(conteneur), apres: dessin, vue }) : null;
  dernierDessin.set(conteneur, dessin);
  conteneur.replaceChildren(toile);
  if (place) {
    conteneur.scrollTo({ left: place.gauche, top: place.haut });
    return;
  }

  const focus = cartes.find((carte) => carte.role === "focus");
  if (focus) {
    conteneur.scrollTo({
      left: (focus.x + DIMENSIONS.largeur / 2) * zoom - conteneur.clientWidth / 2,
      top: (focus.y + DIMENSIONS.hauteur / 2) * zoom - conteneur.clientHeight / 2,
    });
  }
}
