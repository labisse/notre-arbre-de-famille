import assert from "node:assert/strict";
import { test } from "node:test";

import { decouper } from "../../web/js/decoupage.js";
import { DIMENSIONS, disposer } from "../../web/js/disposition.js";
import { indexer } from "../../web/js/parente.js";

const personne = (id, pere_id = null, mere_id = null) => ({
  id, prenoms: `P${id}`, nom: "Martin", sexe: "?", pere_id, mere_id, naissance_date: null,
});

/** Arbre complet : chaque personne n a pour parents 2n et 2n + 1, sur `generations` générations. */
function arbreComplet(generations) {
  const total = 2 ** (generations + 1) - 1;
  const avecParents = 2 ** generations;
  const personnes = Array.from({ length: total }, (_, rang) => {
    const id = rang + 1;
    return id < avecParents ? personne(id, id * 2, id * 2 + 1) : personne(id);
  });
  return disposer(indexer({ racine_id: 1, personnes, unions: [] }), 1, generations);
}

const FEUILLE = { largeur: 1040, hauteur: 680 };
const dedans = (carte, feuille) =>
  carte.x < feuille.x + feuille.largeur && carte.x + DIMENSIONS.largeur > feuille.x
  && carte.y < feuille.y + feuille.hauteur && carte.y + DIMENSIONS.hauteur > feuille.y;

test("un petit arbre tient sur une seule feuille, sans voisine", () => {
  const { feuilles, colonnes, rangees } = decouper(arbreComplet(1), FEUILLE);
  assert.equal(colonnes, 1);
  assert.equal(rangees, 1);
  assert.equal(feuilles.length, 1);
  assert.equal(feuilles[0].repere, "A1");
  assert.deepEqual(feuilles[0].voisines, { gauche: null, droite: null, dessus: null, dessous: null });
});

test("les feuilles couvrent tout l'arbre, sans trou ni recouvrement, et ne dépassent pas le papier", () => {
  const arbre = arbreComplet(5);
  const { feuilles, colonnes, rangees } = decouper(arbre, FEUILLE);
  assert.equal(feuilles.length, colonnes * rangees);
  for (const feuille of feuilles) {
    assert.ok(feuille.largeur <= FEUILLE.largeur && feuille.hauteur <= FEUILLE.hauteur, feuille.repere);
  }
  const surface = feuilles.reduce((somme, { largeur, hauteur }) => somme + largeur * hauteur, 0);
  assert.ok(Math.abs(surface - arbre.largeur * arbre.hauteur) < 1);
  for (const carte of arbre.cartes) assert.ok(feuilles.some((feuille) => dedans(carte, feuille)));
});

test("aucune carte n'est coupée dans le sens de la hauteur", () => {
  const arbre = arbreComplet(5);
  const { feuilles } = decouper(arbre, FEUILLE);
  for (const carte of arbre.cartes) {
    const rangees = new Set(feuilles.filter((feuille) => dedans(carte, feuille)).map((feuille) => feuille.rangee));
    assert.equal(rangees.size, 1);
  }
});

test("la coupe verticale passe entre les cartes quand c'est possible", () => {
  const ligne = (nombre) => ({
    cartes: Array.from({ length: nombre }, (_, rang) => ({ x: 36 + rang * 244, y: 36 })),
    liens: [], largeur: 36 * 2 + nombre * 244 - 24, hauteur: 208,
  });
  const arbre = ligne(9);
  const { feuilles } = decouper(arbre, FEUILLE);
  for (const carte of arbre.cartes) {
    assert.equal(feuilles.filter((feuille) => dedans(carte, feuille)).length, 1);
  }
});

test("chaque feuille connaît ses voisines", () => {
  const { feuilles } = decouper(arbreComplet(5), FEUILLE);
  const parRepere = new Map(feuilles.map((feuille) => [feuille.repere, feuille]));
  assert.equal(parRepere.get("A1").voisines.droite, "A2");
  assert.equal(parRepere.get("A1").voisines.dessous, "B1");
  assert.equal(parRepere.get("B2").voisines.gauche, "B1");
  assert.equal(parRepere.get("B2").voisines.dessus, "A2");
});

test("une feuille sans carte ni trait est signalée vide et n'est voisine de personne", () => {
  const arbre = {
    cartes: [{ x: 36, y: 36 }, { x: 36, y: 218 }, { x: 36, y: 400 }, { x: 36, y: 582 }, { x: 1400, y: 582 }],
    liens: [], largeur: 1656, hauteur: 754,
  };
  const { feuilles } = decouper(arbre, FEUILLE);
  const vides = feuilles.filter((feuille) => feuille.vide).map((feuille) => feuille.repere);
  assert.deepEqual(vides, ["A2"]);
  assert.equal(feuilles.find((feuille) => feuille.repere === "A1").voisines.droite, null);
});

test("un trait qui traverse une feuille sans carte suffit pour l'imprimer", () => {
  const arbre = {
    cartes: [{ x: 36, y: 36 }, { x: 3000, y: 36 }],
    liens: [{ type: "filiation", x1: 146, y1: 172, x2: 3110, y2: 218 }], largeur: 3256, hauteur: 400,
  };
  assert.ok(decouper(arbre, FEUILLE).feuilles.every((feuille) => !feuille.vide));
});

test("un arbre vide ne donne aucune feuille", () => {
  assert.deepEqual(decouper({ cartes: [], liens: [], largeur: 0, hauteur: 0 }, FEUILLE), { colonnes: 0, rangees: 0, feuilles: [] });
});

test("le découpage évite une feuille qui ne porterait qu'un bout de carte", () => {
  // La carte qui dépasse de la première feuille est seule à droite : mieux vaut l'emporter entière.
  const arbre = {
    cartes: [{ x: 36, y: 36 }, { x: 280, y: 36 }, { x: 900, y: 36 }, { x: 800, y: 218 }],
    liens: [], largeur: 1156, hauteur: 390,
  };
  const { feuilles } = decouper(arbre, FEUILLE);
  for (const carte of arbre.cartes) assert.equal(feuilles.filter((feuille) => dedans(carte, feuille)).length, 1);
});

test("un grand arbre se découpe sans faire attendre", () => {
  const arbre = arbreComplet(8); // 511 cartes
  const depart = performance.now();
  decouper(arbre, FEUILLE);
  assert.ok(performance.now() - depart < 1500);
});
