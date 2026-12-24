// Arbre simple : une personne et ses proches, toujours dans la largeur de l'écran.
// Grands-parents, parents, la personne et ses conjoints, enfants. Fonctions pures, sans affichage.

import { parentsDe } from "./parente.js";

const LARGEUR_QUATRE_COLONNES = 730; // en dessous, quatre cartes de front ne sont plus lisibles
const CARTE = Object.freeze({ largeurMax: 240, hauteurMin: 92, hauteurMax: 136 });
const HAUTEUR_AVEC_LIEU = 124; // en dessous, la commune de naissance ne tient plus : elle reste sur la fiche
const RANGEES_VISEES = 4;
const MARGE = 12;
const MARGE_HAUT = 28; // place de l'étiquette « ses parents »
const MARGE_BAS = 26; // place de l'étiquette « vers … »
const ECART_X = 12;
const ECART_Y = 28;

/**
 * Taille des cartes pour que l'arbre tienne dans la zone disponible.
 * @param {{largeur: number, hauteur: number}} zone place à l'écran, en pixels
 */
export function mesuresSimples(zone) {
  const colonnes = zone.largeur >= LARGEUR_QUATRE_COLONNES ? 4 : 2;
  const largeurLibre = Math.floor((zone.largeur - 2 * MARGE - (colonnes - 1) * ECART_X) / colonnes);
  const hauteurLibre = Math.floor((zone.hauteur - MARGE_HAUT - MARGE_BAS - (RANGEES_VISEES - 1) * ECART_Y) / RANGEES_VISEES);
  const hauteur = Math.max(CARTE.hauteurMin, Math.min(CARTE.hauteurMax, hauteurLibre));
  return Object.freeze({
    zoneLargeur: zone.largeur,
    colonnes,
    largeur: Math.min(CARTE.largeurMax, largeurLibre),
    hauteur,
    sansLieu: hauteur < HAUTEUR_AVEC_LIEU,
  });
}

const enRangees = (liste, taille) =>
  Array.from({ length: Math.ceil(liste.length / taille) }, (_, rang) => liste.slice(rang * taille, (rang + 1) * taille));

/**
 * Place les cartes autour de `focusId`. Un parent inconnu laisse sa place vide :
 * le côté du père reste toujours à gauche, celui de la mère à droite.
 * @returns {{cartes: object[], liens: object[], largeur: number, hauteur: number}}
 */
export function disposerSimple(index, focusId, mesures) {
  const focus = index.parId.get(focusId);
  if (!focus) return { cartes: [], liens: [], largeur: 0, hauteur: 0 };
  const { largeur, hauteur, colonnes, zoneLargeur, sansLieu } = mesures;
  const pasX = largeur + ECART_X;
  const xCentre = (nombre, rang) => (zoneLargeur - (nombre * pasX - ECART_X)) / 2 + rang * pasX;
  const connue = (id) => (id !== null && index.parId.has(id) ? id : null);

  const parents = [connue(focus.pere_id), connue(focus.mere_id)];
  const grandsParents = colonnes === 4
    ? parents.flatMap((id) => (id === null ? [null, null] : [connue(index.parId.get(id).pere_id), connue(index.parId.get(id).mere_id)]))
    : [null, null, null, null];
  const conjoints = (index.conjoints.get(focusId) || []).map(({ id }) => id).filter((id) => connue(id) !== null);

  let y = MARGE_HAUT;
  const cartes = [];
  const poser = (id, x, role, options = {}) => {
    const carte = { id, x, y, largeur, hauteur, role, sansLieu, parentsMasques: false, ...options };
    cartes.push(carte);
    return carte;
  };
  const descendre = () => { y += hauteur + ECART_Y; };
  const aDesParents = (id) => parentsDe(index, id).length > 0;

  const cartesGrandsParents = grandsParents.map((id, rang) =>
    id === null ? null : poser(id, xCentre(4, rang), "ancetre", { parentsMasques: aDesParents(id) }));
  if (cartesGrandsParents.some(Boolean)) descendre();

  const cartesParents = parents.map((id, rang) => {
    if (id === null) return null;
    const x = colonnes === 4 ? (xCentre(4, rang * 2) + xCentre(4, rang * 2 + 1)) / 2 : xCentre(2, rang);
    return poser(id, x, "ancetre", { parentsMasques: colonnes === 2 && aDesParents(id) });
  });
  if (cartesParents.some(Boolean)) descendre();

  const rangeesCouple = enRangees([focusId, ...conjoints], colonnes);
  const cartesCouple = rangeesCouple.flatMap((rangee) => {
    const posees = rangee.map((id, rang) => poser(id, xCentre(rangee.length, rang), id === focusId ? "focus" : "conjoint"));
    descendre();
    return posees;
  });
  const [carteFocus] = cartesCouple;

  const cartesEnfants = enRangees(index.enfants.get(focusId) || [], colonnes).flatMap((rangee) => {
    const posees = rangee.map((id, rang) => poser(id, xCentre(rangee.length, rang), "enfant"));
    descendre();
    return posees;
  });

  const milieu = (carte) => carte.x + largeur / 2;
  const filiation = (parent, enfant) => ({
    type: "filiation", x1: milieu(parent), y1: parent.y + hauteur, x2: milieu(enfant), y2: enfant.y,
  });
  const basDuCouple = cartesCouple[cartesCouple.length - 1].y;
  const seulConjoint = cartesCouple.length === 2 ? cartesCouple[1] : null;
  const sousLaPersonne = { x: milieu(carteFocus), y: carteFocus.y + hauteur };
  const surLeTraitDUnion = { x: carteFocus.x + largeur + ECART_X / 2, y: carteFocus.y + hauteur / 2 };
  const versEnfant = (carte) => {
    const depart = seulConjoint && parentsDe(index, carte.id).includes(seulConjoint.id) ? surLeTraitDUnion : sousLaPersonne;
    // Le trait contourne par la gauche les cartes placées entre la personne et cet enfant :
    // il ne doit pas sembler sortir d'un frère, d'une sœur ou d'un autre conjoint.
    const contourner = carte.y > cartesEnfants[0].y || basDuCouple > carteFocus.y;
    return {
      type: "filiation", x1: depart.x, y1: depart.y, x2: milieu(carte), y2: carte.y,
      milieu: carteFocus.y + hauteur + ECART_Y / 2,
      detour: contourner ? { x: MARGE / 2, y: carte.y - ECART_Y / 2 } : null,
    };
  };
  const versConjoint = (carte) => (carte.y === carteFocus.y
    ? { type: "union", x1: carte.x - ECART_X, y1: carte.y + hauteur / 2, x2: carte.x, y2: carte.y + hauteur / 2 }
    : { type: "union", x1: sousLaPersonne.x, y1: sousLaPersonne.y, x2: milieu(carte), y2: carte.y });
  const liens = [
    ...cartesGrandsParents.flatMap((carte, rang) => (carte ? [filiation(carte, cartesParents[Math.floor(rang / 2)])] : [])),
    ...cartesParents.flatMap((carte) => (carte ? [filiation(carte, carteFocus)] : [])),
    ...cartesCouple.slice(1).map(versConjoint),
    ...cartesEnfants.map(versEnfant),
  ];
  return { cartes, liens, largeur: zoneLargeur, hauteur: y - ECART_Y + MARGE_BAS };
}
