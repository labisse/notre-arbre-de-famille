// Dessin de l'arbre simple : il s'ajuste à l'écran, et un appui sur une carte avance d'un pas.

import { disposerSimple, mesuresSimples } from "./disposition-simple.js";
import { h, svg } from "./dom.js";
import { deNom, nomCourt } from "./format.js";
import { creerCarte, tracerLien } from "./vue-arbre.js";

/**
 * @param {HTMLElement} conteneur zone défilante (en hauteur seulement)
 * @param {{index: object, courantId: number, numeros: Map<number, number>, etapes: {id: number}[] | null,
 *   surChoix: (id: number) => void, garderPlace?: boolean}} options
 *   `etapes` : chemin du point de départ à la personne, pour signaler l'enfant qui y ramène
 */
export function dessinerArbreSimple(conteneur, { index, courantId, numeros, etapes, surChoix, garderPlace = false }) {
  const place = conteneur.scrollTop;
  const zone = { largeur: conteneur.clientWidth, hauteur: conteneur.clientHeight };
  const { cartes, liens, largeur, hauteur } = disposerSimple(index, courantId, mesuresSimples(zone));
  const racine = index.parId.get(index.racineId);
  const retourId = etapes && etapes.length > 1 ? etapes[etapes.length - 2].id : null;

  const traits = svg("svg", { class: "arbre__traits", width: largeur, height: hauteur, "aria-hidden": "true" });
  traits.append(...liens.map(tracerLien));
  const plan = h("div", { classe: "arbre__plan arbre__plan--simple" }, traits, cartes.map((carte) => {
    const element = creerCarte(carte, index.parId.get(carte.id), numeros, surChoix);
    if (carte.role === "enfant" && carte.id === retourId && racine) {
      element.append(h("span", { classe: "carte__retour" }, `▼ vers ${nomCourt(racine)}`));
      element.setAttribute("aria-label", `${element.getAttribute("aria-label")}, en direction ${deNom(nomCourt(racine))}`);
    }
    return element;
  }));
  plan.style.width = `${largeur}px`;
  plan.style.height = `${hauteur}px`;
  conteneur.replaceChildren(h("div", { classe: "arbre__toile" }, plan));

  const focus = cartes.find((carte) => carte.role === "focus");
  const visibleDepuis = (haut) => !focus || (focus.y >= haut && focus.y + focus.hauteur <= haut + zone.hauteur);
  const depart = visibleDepuis(0) ? 0 : focus.y + focus.hauteur / 2 - zone.hauteur / 2;
  conteneur.scrollTo({ left: 0, top: garderPlace && visibleDepuis(place) ? place : depart });
}
