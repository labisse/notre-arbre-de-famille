// Découpage de l'arbre en feuilles à imprimer puis à assembler. Fonctions pures, sans affichage.
// Une coupe horizontale passe toujours entre deux générations ; les coupes verticales sont choisies
// pour imprimer le moins de feuilles possible en coupant le moins de cartes possible.

import { DIMENSIONS } from "./disposition.js";

const COUT_FEUILLE = 1; // une feuille de plus à imprimer et à coller…
const COUT_CARTE_COUPEE = 1; // … gêne autant qu'une carte à cheval sur deux feuilles
const LETTRES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * @typedef {{gauche: string|null, droite: string|null, dessus: string|null, dessous: string|null}} Voisines
 * @typedef {{repere: string, rangee: number, colonne: number, x: number, y: number,
 *   largeur: number, hauteur: number, vide: boolean, voisines: Voisines}} Feuille
 */

/** Repère d'une feuille : une lettre par rangée, un numéro par colonne (« B3 »). */
function repereDe(rangee, colonne) {
  return `${LETTRES[rangee] ?? `R${rangee + 1}-`}${colonne + 1}`;
}

/** Bornes verticales des rangées : [0, …, hauteur de l'arbre], toujours entre deux générations. */
function couperEnRangees({ cartes, hauteur }, hauteurFeuille, dims) {
  // Au quart de l'intervalle : le trait horizontal qui relie parents et enfants, au milieu, n'est pas coupé.
  const coupes = [...new Set(cartes.map((carte) => carte.y))]
    .sort((a, b) => a - b)
    .slice(1)
    .map((y) => y - dims.ecartY * 0.75);
  const bornes = [0];
  coupes.forEach((coupe, rang) => {
    const suivante = coupes[rang + 1] ?? hauteur;
    if (suivante - bornes.at(-1) > hauteurFeuille) bornes.push(coupe);
  });
  return [...bornes, hauteur];
}

/** Les trois segments d'un lien, tels qu'ils sont dessinés. */
function segmentsDe({ type, x1, y1, x2, y2 }) {
  if (type === "union") return [[x1, y1, x2, y1]];
  const milieu = (y1 + y2) / 2;
  return [[x1, y1, x1, milieu], [x1, milieu, x2, milieu], [x2, milieu, x2, y2]];
}

const seCroisent = (zone, xMin, yMin, xMax, yMax) =>
  xMin < zone.x + zone.largeur && xMax > zone.x && yMin < zone.y + zone.hauteur && yMax > zone.y;

/** La carte apparaît-elle, même en partie, dans cette zone ? */
export function carteVisible(carte, zone, dims = DIMENSIONS) {
  return seCroisent(zone, carte.x, carte.y, carte.x + dims.largeur, carte.y + dims.hauteur);
}

/** Le lien passe-t-il dans cette zone ? */
export function lienVisible(lien, zone) {
  return segmentsDe(lien).some(([xa, ya, xb, yb]) =>
    // Un trait n'a pas d'épaisseur : on lui en donne une pour que la comparaison fonctionne.
    seCroisent(zone, Math.min(xa, xb) - 1, Math.min(ya, yb) - 1, Math.max(xa, xb) + 1, Math.max(ya, yb) + 1));
}

/** Aucune carte ni aucun trait dans cette zone : la feuille n'a pas à être imprimée. */
function estVide({ cartes, liens }, zone, dims) {
  return !cartes.some((carte) => carteVisible(carte, zone, dims)) && !liens.some((lien) => lienVisible(lien, zone));
}

/**
 * Bornes horizontales des colonnes : [0, …, largeur de l'arbre]. On retient la suite de coupes la moins
 * coûteuse, en feuilles à imprimer puis en cartes coupées (programmation dynamique de gauche à droite).
 */
function couperEnColonnes(arbre, ys, largeurFeuille, dims) {
  const { cartes, largeur } = arbre;
  const demiEcart = dims.ecartX / 2;
  const grille = Array.from({ length: Math.ceil(largeur / (largeurFeuille / 4)) }, (_, rang) => rang * (largeurFeuille / 4));
  const positions = [...new Set([...grille, largeur, ...cartes.flatMap(({ x }) => [x - demiEcart, x + dims.largeur + demiEcart])])]
    .filter((x) => x >= 0 && x <= largeur)
    .sort((a, b) => a - b);
  const cartesCoupees = (x) => cartes.filter((carte) => carte.x < x && x < carte.x + dims.largeur).length;
  const feuillesEntre = (xDebut, xFin) =>
    ys.slice(1).filter((yFin, rang) =>
      !estVide(arbre, { x: xDebut, y: ys[rang], largeur: xFin - xDebut, hauteur: yFin - ys[rang] }, dims)).length;

  const meilleurs = [{ cout: 0, precedent: null }];
  for (let fin = 1; fin < positions.length; fin += 1) {
    const coupe = cartesCoupees(positions[fin]) * COUT_CARTE_COUPEE;
    let meilleur = { cout: Infinity, precedent: null };
    for (let debut = fin - 1; debut >= 0 && positions[fin] - positions[debut] <= largeurFeuille; debut -= 1) {
      const cout = meilleurs[debut].cout + coupe + feuillesEntre(positions[debut], positions[fin]) * COUT_FEUILLE;
      if (cout <= meilleur.cout) meilleur = { cout, precedent: debut }; // à égalité, la feuille la plus remplie
    }
    meilleurs.push(meilleur);
  }
  const bornes = [];
  for (let rang = positions.length - 1; rang !== null; rang = meilleurs[rang].precedent) bornes.unshift(positions[rang]);
  return bornes;
}

/**
 * Découpe un arbre disposé en feuilles, rangée par rangée et de gauche à droite.
 * @param {{cartes: object[], liens: object[], largeur: number, hauteur: number}} arbre rendu par `disposer`
 * @param {{largeur: number, hauteur: number}} papier place utile d'une feuille, dans l'unité de l'arbre
 * @returns {{colonnes: number, rangees: number, feuilles: Feuille[]}}
 */
export function decouper(arbre, papier, dims = DIMENSIONS) {
  if (!arbre.cartes.length || papier.largeur <= 0 || papier.hauteur <= 0) return { colonnes: 0, rangees: 0, feuilles: [] };
  const ys = couperEnRangees(arbre, papier.hauteur, dims);
  const xs = couperEnColonnes(arbre, ys, papier.largeur, dims);
  const colonnes = xs.length - 1;
  const rangees = ys.length - 1;
  const zones = Array.from({ length: rangees * colonnes }, (_, rang) => {
    const rangee = Math.floor(rang / colonnes);
    const colonne = rang % colonnes;
    const zone = { x: xs[colonne], y: ys[rangee], largeur: xs[colonne + 1] - xs[colonne], hauteur: ys[rangee + 1] - ys[rangee] };
    return { ...zone, rangee, colonne, vide: estVide(arbre, zone, dims), repere: repereDe(rangee, colonne) };
  });
  const voisine = (rangee, colonne) => {
    if (rangee < 0 || colonne < 0 || rangee >= rangees || colonne >= colonnes) return null;
    const zone = zones[rangee * colonnes + colonne];
    return zone.vide ? null : zone.repere;
  };
  return {
    colonnes,
    rangees,
    feuilles: zones.map((zone) => ({
      ...zone,
      voisines: {
        gauche: voisine(zone.rangee, zone.colonne - 1),
        droite: voisine(zone.rangee, zone.colonne + 1),
        dessus: voisine(zone.rangee - 1, zone.colonne),
        dessous: voisine(zone.rangee + 1, zone.colonne),
      },
    })),
  };
}
