// Calcul des positions de l'arbre autour d'une personne : ses ancêtres au-dessus,
// ses conjoints à côté, ses enfants en dessous. Fonctions pures, sans affichage.

import { parentsDe } from "./parente.js";

/** Taille des cartes et espaces entre elles, en pixels à la taille normale. */
export const DIMENSIONS = Object.freeze({
  largeur: 220,
  hauteur: 136,
  ecartX: 24,
  ecartY: 46,
  marge: 36,
});

function mesurer(index, id, profondeur, generations, dims) {
  const parents =
    profondeur < generations
      ? parentsDe(index, id).map((parentId) => mesurer(index, parentId, profondeur + 1, generations, dims))
      : [];
  const largeurParents = parents.reduce((somme, parent) => somme + parent.largeur, 0) + dims.ecartX * (parents.length - 1);
  return {
    id,
    profondeur,
    parents,
    largeur: Math.max(dims.largeur, largeurParents),
    parentsMasques: profondeur >= generations && parentsDe(index, id).length > 0,
  };
}

function placer(noeud, gauche, dims, sortie) {
  const largeurParents =
    noeud.parents.reduce((somme, parent) => somme + parent.largeur, 0) + dims.ecartX * (noeud.parents.length - 1);
  let x = gauche + (noeud.largeur - largeurParents) / 2;
  const centres = [];
  for (const parent of noeud.parents) {
    centres.push(placer(parent, x, dims, sortie));
    x += parent.largeur + dims.ecartX;
  }
  const centre = centres.length ? (centres[0] + centres[centres.length - 1]) / 2 : gauche + noeud.largeur / 2;
  sortie.push({ noeud, centre });
  return centre;
}

/**
 * Dispose les cartes autour de `focusId`.
 * Renvoie `{ cartes, liens, largeur, hauteur }` ; chaque carte porte une clé unique
 * (un même ancêtre peut apparaître deux fois en cas de mariage entre cousins).
 */
export function disposer(index, focusId, generations, dims = DIMENSIONS) {
  if (!index.parId.has(focusId)) return { cartes: [], liens: [], largeur: 0, hauteur: 0 };
  const racine = mesurer(index, focusId, 0, generations, dims);
  const places = [];
  placer(racine, 0, dims, places);

  const profondeurMax = Math.max(...places.map(({ noeud }) => noeud.profondeur));
  const pasY = dims.hauteur + dims.ecartY;
  const yDe = (profondeur) => (profondeurMax - profondeur) * pasY;
  const cartes = [];
  const liens = [];
  const centreParNoeud = new Map(places.map(({ noeud, centre }) => [noeud, centre]));

  for (const { noeud, centre } of places) {
    const y = yDe(noeud.profondeur);
    cartes.push({
      cle: `a${cartes.length}`,
      id: noeud.id,
      x: centre - dims.largeur / 2,
      y,
      role: noeud.profondeur === 0 ? "focus" : "ancetre",
      generation: noeud.profondeur,
      parentsMasques: noeud.parentsMasques,
    });
    for (const parent of noeud.parents) {
      liens.push({
        type: "filiation",
        x1: centreParNoeud.get(parent),
        y1: yDe(parent.profondeur) + dims.hauteur,
        x2: centre,
        y2: y,
      });
    }
  }

  const centreFocus = centreParNoeud.get(racine);
  const yFocus = yDe(0);
  const conjoints = (index.conjoints.get(focusId) || []).filter((conjoint) => index.parId.has(conjoint.id));
  conjoints.forEach((conjoint, rang) => {
    const x = centreFocus + dims.largeur / 2 + dims.ecartX + rang * (dims.largeur + dims.ecartX);
    cartes.push({ cle: `c${rang}`, id: conjoint.id, x, y: yFocus, role: "conjoint", generation: 0, parentsMasques: false });
    liens.push({
      type: "union",
      x1: x - dims.ecartX,
      y1: yFocus + dims.hauteur / 2,
      x2: x,
      y2: yFocus + dims.hauteur / 2,
    });
  });

  const enfants = index.enfants.get(focusId) || [];
  if (enfants.length) {
    const centreCouple = conjoints.length ? centreFocus + (dims.largeur + dims.ecartX) / 2 : centreFocus;
    const largeurRangee = enfants.length * dims.largeur + (enfants.length - 1) * dims.ecartX;
    const yEnfants = yFocus + pasY;
    enfants.forEach((enfantId, rang) => {
      const x = centreCouple - largeurRangee / 2 + rang * (dims.largeur + dims.ecartX);
      cartes.push({ cle: `e${rang}`, id: enfantId, x, y: yEnfants, role: "enfant", generation: -1, parentsMasques: false });
      liens.push({
        type: "filiation",
        x1: centreCouple,
        y1: conjoints.length ? yFocus + dims.hauteur / 2 : yFocus + dims.hauteur,
        x2: x + dims.largeur / 2,
        y2: yEnfants,
      });
    });
  }

  // Ramène tout dans un cadre qui commence à (marge, marge).
  const minX = Math.min(...cartes.map((carte) => carte.x));
  const maxX = Math.max(...cartes.map((carte) => carte.x + dims.largeur));
  const maxY = Math.max(...cartes.map((carte) => carte.y + dims.hauteur));
  const decalage = dims.marge - minX;
  return {
    cartes: cartes.map((carte) => ({ ...carte, x: carte.x + decalage, y: carte.y + dims.marge })),
    liens: liens.map((lien) => ({
      ...lien,
      x1: lien.x1 + decalage,
      x2: lien.x2 + decalage,
      y1: lien.y1 + dims.marge,
      y2: lien.y2 + dims.marge,
    })),
    largeur: maxX - minX + dims.marge * 2,
    hauteur: maxY + dims.marge * 2,
  };
}

const ZOOM_PLANCHER = 0.1; // en dessous, les cartes ne sont plus que des points : mieux vaut faire défiler

/**
 * Plus grand zoom qui montre l'arbre entier dans la zone, sans dépasser la taille normale.
 * @param {{largeur: number, hauteur: number}} arbre dimensions rendues par `disposer`
 * @param {{largeur: number, hauteur: number}} zone place disponible à l'écran
 * @returns {number}
 */
export function zoomPourToutVoir(arbre, zone) {
  if (arbre.largeur <= 0 || arbre.hauteur <= 0 || zone.largeur <= 0 || zone.hauteur <= 0) return 1;
  const ajuste = Math.min(1, zone.largeur / arbre.largeur, zone.hauteur / arbre.hauteur);
  return Math.max(ZOOM_PLANCHER, Math.floor(ajuste * 1000) / 1000);
}

/**
 * Cran de taille juste en dessous (sens -1) ou juste au-dessus (sens 1) d'un zoom quelconque :
 * celui de « Tout voir » tombe entre deux crans.
 * @param {number[]} crans tailles proposées, en ordre croissant
 * @param {number} zoom
 * @param {-1 | 1} sens
 * @returns {number | null} `null` s'il n'y a plus de cran dans ce sens
 */
export function cranVoisin(crans, zoom, sens) {
  const candidats = crans.filter((cran) => (sens < 0 ? cran < zoom : cran > zoom));
  if (!candidats.length) return null;
  return sens < 0 ? Math.max(...candidats) : Math.min(...candidats);
}

/**
 * Défilement qui laisse à la même place, à l'écran, la carte la plus proche du milieu de la zone :
 * en changeant de taille ou de générations, on garde sous les yeux la partie que l'on regardait.
 * @param {{avant?: {cartes: object[], largeur: number, hauteur: number, zoom: number},
 *   apres: {cartes: object[], zoom: number},
 *   vue: {gauche: number, haut: number, largeur: number, hauteur: number}}} options
 *   `vue` : défilement d'avant et taille de la zone à l'écran
 * @returns {{gauche: number, haut: number} | null} `null` si la carte regardée n'est plus affichée
 */
export function defilementStable({ avant, apres, vue }, dims = DIMENSIONS) {
  if (!avant?.cartes.length || vue.largeur <= 0 || vue.hauteur <= 0) return null;
  // Un arbre plus petit que la zone y est centré : cette marge compte dans la position à l'écran.
  const margeX = Math.max(0, (vue.largeur - avant.largeur * avant.zoom) / 2);
  const margeY = Math.max(0, (vue.hauteur - avant.hauteur * avant.zoom) / 2);
  const placees = avant.cartes.map((carte) => {
    const x = margeX + (carte.x + dims.largeur / 2) * avant.zoom - vue.gauche;
    const y = margeY + (carte.y + dims.hauteur / 2) * avant.zoom - vue.haut;
    return { carte, x, y, ecart: Math.hypot(x - vue.largeur / 2, y - vue.hauteur / 2) };
  });
  const regardee = placees.reduce((proche, placee) => (placee.ecart < proche.ecart ? placee : proche));
  const { id, cle } = regardee.carte;
  const retrouvee = apres.cartes.find((carte) => carte.id === id && carte.cle === cle)
    ?? apres.cartes.find((carte) => carte.id === id);
  if (!retrouvee) return null;
  return {
    gauche: (retrouvee.x + dims.largeur / 2) * apres.zoom - regardee.x,
    haut: (retrouvee.y + dims.hauteur / 2) * apres.zoom - regardee.y,
  };
}
