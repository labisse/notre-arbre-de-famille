// Éventail des ancêtres : la place de chacun, calculée sans rien dessiner. Fonctions pures.
// Le tour de l'éventail se partage entre les lignées connues ; la distance au centre suit l'année de naissance.

import { annee } from "./format.js";

const ECART_ESTIME = 30; // années entre un parent sans date de naissance et son enfant
const ECART_MIN = 12; // en dessous, la date est impossible : on l'estime plutôt que de retourner la case
const GENERATIONS_MAX = 30; // garde-fou, comme pour l'arbre
const ANNEE_PAR_DEFAUT = 2000; // centre de l'éventail sans date de naissance
const PERIODE = 25; // la frise compte les naissances par quart de siècle

/** Angle d'ouverture : un peu plus qu'un demi-cercle, en degrés ; 0 est en haut. */
export const OUVERTURE = 200;
export const angleDe = (part) => (part - 0.5) * OUVERTURE;

/** Branche d'un ancêtre : le numéro de son grand-parent (4 à 7), ou null avant les grands-parents. */
function brancheDe(numero, generation) {
  return generation < 2 ? null : Math.floor(numero / 2 ** (generation - 2));
}

function construire(index, id, numero, generation) {
  const personne = index.parId.get(id);
  const parents = generation >= GENERATIONS_MAX ? [] : [[personne.pere_id, numero * 2], [personne.mere_id, numero * 2 + 1]]
    .filter(([parentId]) => index.parId.has(parentId))
    .map(([parentId, sonNumero]) => construire(index, parentId, sonNumero, generation + 1));
  const naissance = annee(personne.naissance_date);
  // Premières dates connues en remontant, avec le nombre de générations qui en séparent.
  const reperes = parents.flatMap((parent) => (parent.naissance !== null
    ? [{ an: parent.naissance, ecart: 1 }]
    : parent.reperes.map(({ an, ecart }) => ({ an, ecart: ecart + 1 }))));
  const lignees = parents.reduce((somme, parent) => somme + parent.lignees, 0) || 1;
  return { id, numero, naissance, reperes, branche: brancheDe(numero, generation), parents, lignees };
}

/** Année d'une naissance inconnue : 30 ans avant l'enfant, ou moins pour laisser leur place aux ancêtres datés. */
function estimer({ reperes }, anEnfant) {
  if (anEnfant === null) {
    return reperes.length ? Math.max(...reperes.map(({ an, ecart }) => an + ecart * ECART_ESTIME)) : ANNEE_PAR_DEFAUT;
  }
  const possible = Math.min(ECART_ESTIME, ...reperes.map(({ an, ecart }) => (anEnfant - an) / (ecart + 1)));
  return Math.round(anEnfant - Math.max(ECART_MIN, possible));
}

/** Donne à chacun son année, du centre vers les plus anciens ; `estimee` si elle est inconnue ou impossible. */
function dater({ naissance, reperes, ...noeud }, anEnfant) {
  const estimee = naissance === null || (anEnfant !== null && naissance > anEnfant - ECART_MIN);
  const an = estimee ? estimer({ reperes }, anEnfant) : naissance;
  return { ...noeud, an, anEnfant, estimee, parents: noeud.parents.map((parent) => dater(parent, an)) };
}

function trouver(noeud, id) {
  if (noeud.id === id) return noeud;
  for (const parent of noeud.parents) {
    const trouve = trouver(parent, id);
    if (trouve) return trouve;
  }
  return null;
}

/** Range les parents d'une personne dans sa part, du père à la mère, puis leurs propres parents. */
function partager(noeud, debut, fin, rang) {
  const bornes = noeud.parents.reduce(
    (deja, parent) => [...deja, deja.at(-1) + ((fin - debut) * parent.lignees) / noeud.lignees], [debut]);
  return noeud.parents.flatMap((parent, place) => {
    const [gauche, droite] = [bornes[place], bornes[place + 1]];
    return [{ ...parent, enfant: noeud.numero, rang, debut: gauche, fin: droite }, ...partager(parent, gauche, droite, rang + 1)];
  });
}

/**
 * @param {object} index
 * @param {number} centreId le point de départ de l'arbre, ou un de ses ancêtres pour ne voir que les siens
 * @returns {{centre: object, cases: object[], anMin: number, anMax: number} | null} null si ce n'est pas un ancêtre.
 *   Une case : `id`, `numero` (Sosa, unique même pour un ancêtre commun à deux lignées), `rang` (1 pour les parents),
 *   `debut` et `fin` (part du tour, de 0 à 1), `an` et `anEnfant` (bords extérieur et intérieur), `estimee`, `branche`
 */
export function disposerEventail(index, centreId) {
  if (!index.parId.has(index.racineId)) return null;
  const centre = trouver(dater(construire(index, index.racineId, 1, 0), null), centreId);
  if (!centre) return null;
  const cases = partager(centre, 0, 1, 1);
  return { centre, cases, anMin: Math.min(centre.an, ...cases.map(({ an }) => an)), anMax: centre.an };
}

/** Personne à une place donnée depuis le point de départ (numéro Sosa), ou null. */
export function occupant(index, numero) {
  const pas = numero.toString(2).slice(1); // après le premier chiffre : 0 pour le père, 1 pour la mère
  return [...pas].reduce(
    (personne, role) => index.parId.get(role === "0" ? personne?.pere_id : personne?.mere_id) ?? null,
    index.parId.get(index.racineId) ?? null);
}

/** Une case par personne, même si elle apparaît dans plusieurs lignées. */
const sansDoublon = (cases) => [...new Map([...cases].reverse().map((uneCase) => [uneCase.id, uneCase])).values()].reverse();

/** Combien d'ancêtres affichés ont été lus sur un acte. */
export function compterPreuves(index, cases) {
  const uniques = sansDoublon(cases);
  return { total: uniques.length, verifies: uniques.filter(({ id }) => index.parId.get(id).statut === "verifie").length };
}

/**
 * Naissances datées, par quart de siècle et par branche ; les dates approchées comptent, les absentes non.
 * @returns {{debut: number, fin: number, total: number, parts: {branche: number|null, nombre: number}[]}[]}
 */
export function naissancesParPeriode(index, cases) {
  const datees = sansDoublon(cases).flatMap(({ id, branche }) => {
    const an = annee(index.parId.get(id).naissance_date);
    return an === null ? [] : [{ debut: Math.floor(an / PERIODE) * PERIODE, branche }];
  });
  if (!datees.length) return [];
  const debuts = datees.map(({ debut }) => debut);
  const premier = Math.min(...debuts);
  const nombreDePeriodes = (Math.max(...debuts) - premier) / PERIODE + 1;
  return Array.from({ length: nombreDePeriodes }, (_, rang) => {
    const debut = premier + rang * PERIODE;
    const ici = datees.filter((naissance) => naissance.debut === debut);
    const parts = [null, 4, 5, 6, 7]
      .map((branche) => ({ branche, nombre: ici.filter((naissance) => naissance.branche === branche).length }))
      .filter(({ nombre }) => nombre > 0);
    return { debut, fin: debut + PERIODE - 1, total: ici.length, parts };
  });
}

/** Centre et rayon de l'éventail pour la place disponible ; `marge` reçoit les noms des branches. */
export function mesuresEventail({ largeur, hauteur, corps }) {
  const marge = corps * 1.7;
  const dessous = Math.sin(((OUVERTURE / 2 - 90) * Math.PI) / 180); // les deux bords descendent un peu sous le centre
  const annees = corps * 1.6; // place des années, sous les bords
  const rayon = Math.max(corps * 4, Math.min(largeur / 2 - marge, (hauteur - marge - annees) / (1 + dessous)));
  return { cx: largeur / 2, cy: rayon + marge, rayon, coeur: Math.max(rayon * 0.09, corps * 0.9), marge };
}

/** Façon d'écrire un nom dans une case : le long de l'arc, vers l'extérieur, ou pas du tout s'il n'y tient pas. */
export function placerNom({ largeur, arc, epaisseur, corps }) {
  if (arc >= largeur + corps * 0.5 && epaisseur >= corps * 1.25) return "courbe";
  if (epaisseur >= largeur + corps * 0.5 && arc >= corps * 1.25) return "rayon";
  return null;
}

/** Point à une distance et un angle du centre (en degrés, 0 en haut, dans le sens des aiguilles d'une montre). */
export function pointSur({ cx, cy }, rayon, angle) {
  const radians = (angle * Math.PI) / 180;
  return { x: cx + rayon * Math.sin(radians), y: cy - rayon * Math.cos(radians) };
}

const ecrire = ({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`;

export function traceArc(centre, rayon, debut, fin) {
  return `M${ecrire(pointSur(centre, rayon, debut))}A${rayon.toFixed(2)} ${rayon.toFixed(2)} 0 ${fin - debut > 180 ? 1 : 0} 1 ${ecrire(pointSur(centre, rayon, fin))}`;
}

export function traceCase(centre, interieur, exterieur, debut, fin) {
  const grand = fin - debut > 180 ? 1 : 0;
  return `${traceArc(centre, exterieur, debut, fin)}L${ecrire(pointSur(centre, interieur, fin))}`
    + `A${interieur.toFixed(2)} ${interieur.toFixed(2)} 0 ${grand} 0 ${ecrire(pointSur(centre, interieur, debut))}Z`;
}
