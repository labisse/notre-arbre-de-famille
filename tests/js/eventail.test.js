import assert from "node:assert/strict";
import { test } from "node:test";

import { compterPreuves, disposerEventail, mesuresEventail, naissancesParPeriode, occupant, placerNom, traceCase } from "../../web/js/eventail.js";
import { indexer } from "../../web/js/parente.js";

const personne = (id, naissance_date, pere_id = null, mere_id = null, statut = "verifie") => ({
  id, prenoms: `P${id}`, nom: "Martin", sexe: "H", pere_id, mere_id, naissance_date, naissance_precision: "exacte", statut,
});

// 1 ; parents 2 + 3 ; grands-parents 4 + 5 et 6 ; 8 et 9 parents de 4 ; 12 père de 6, sans date ; 24 père de 12.
const arbre = {
  racine_id: 1,
  personnes: [
    personne(1, "1980", 2, 3), personne(2, "1950", 4, 5), personne(3, "1952", 6, null), personne(4, "1920", 8, 9),
    personne(5, "1921"), personne(6, "1922", 12, null, "famille"), personne(8, "1890"), personne(9, "1891"),
    personne(12, null, 24, null), personne(24, "1860"), personne(50, "1700"),
  ],
  unions: [],
};
const index = indexer(arbre);
const par = (cases, id) => cases.find((uneCase) => uneCase.id === id);
const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("éventail : tous les ancêtres y sont, le reste de l'arbre n'y est pas", () => {
  const { centre, cases } = disposerEventail(index, 1);
  assert.equal(centre.id, 1);
  assert.deepEqual(cases.map(({ id }) => id).sort((a, b) => a - b), [2, 3, 4, 5, 6, 8, 9, 12, 24]);
});

test("éventail : chaque ancêtre tient dans la part de son enfant, au prorata des lignées connues", () => {
  const { cases } = disposerEventail(index, 1);
  // Lignées qui s'arrêtent : 8, 9, 5 et 24, donc trois quarts pour le père.
  proche(par(cases, 2).debut, 0);
  proche(par(cases, 2).fin, 0.75);
  proche(par(cases, 3).fin, 1);
  proche(par(cases, 4).fin, 0.5);
  for (const { debut, fin, parents } of cases) {
    if (!parents.length) continue;
    proche(par(cases, parents[0].id).debut, debut);
    proche(par(cases, parents.at(-1).id).fin, fin);
  }
});

test("éventail : une case va de la naissance de l'enfant à celle de la personne", () => {
  const { cases, anMin, anMax } = disposerEventail(index, 1);
  assert.deepEqual([par(cases, 4).anEnfant, par(cases, 4).an, par(cases, 4).estimee], [1950, 1920, false]);
  assert.deepEqual([par(cases, 12).an, par(cases, 12).estimee], [1892, true]); // 30 ans avant l'enfant
  assert.deepEqual([anMin, anMax], [1860, 1980]);
});

test("éventail : une date impossible ne retourne pas la case", () => {
  const faux = indexer({ racine_id: 1, personnes: [personne(1, "1980", 2), personne(2, "1985")], unions: [] });
  const [pere] = disposerEventail(faux, 1).cases;
  assert.ok(pere.an < pere.anEnfant);
  assert.equal(pere.estimee, true);
});

test("éventail : les branches gardent leur couleur quand on change de centre", () => {
  const entier = disposerEventail(index, 1).cases;
  assert.equal(par(entier, 2).branche, null);
  assert.deepEqual([4, 5, 6, 8, 24].map((id) => par(entier, id).branche), [4, 5, 6, 4, 6]);
  const depuisPere = disposerEventail(index, 2);
  assert.deepEqual(depuisPere.cases.map(({ id, branche }) => [id, branche]), [[4, 4], [8, 4], [9, 4], [5, 5]]);
  proche(par(depuisPere.cases, 5).fin, 1);
  assert.equal(disposerEventail(index, 50), null); // pas un ancêtre
});

test("éventail : un ancêtre commun occupe plusieurs cases mais ne compte qu'une fois", () => {
  const commun = indexer({ racine_id: 1, unions: [], personnes: [
    personne(1, "1980", 2, 3), personne(2, "1950", 4), personne(3, "1950", 6), personne(4, "1920", 8),
    personne(6, "1920", 8, null, "famille"), personne(8, "1890")] });
  const { cases } = disposerEventail(commun, 1);
  assert.equal(cases.filter(({ id }) => id === 8).length, 2);
  assert.deepEqual(compterPreuves(commun, cases), { total: 5, verifies: 4 });
  const barres = naissancesParPeriode(commun, cases);
  assert.equal(barres.reduce((somme, { total }) => somme + total, 0), 5);
});

test("frise : seules les naissances datées comptent, périodes vides comprises", () => {
  const barres = naissancesParPeriode(index, disposerEventail(index, 1).cases);
  assert.deepEqual(barres.map(({ debut, total }) => [debut, total]), [[1850, 1], [1875, 2], [1900, 3], [1925, 0], [1950, 2]]);
  assert.deepEqual(barres[2].parts, [{ branche: 4, nombre: 1 }, { branche: 5, nombre: 1 }, { branche: 6, nombre: 1 }]);
});

test("mesures : l'éventail tient dans la place donnée, du téléphone au grand écran", () => {
  for (const [largeur, hauteur] of [[320, 230], [375, 260], [768, 500], [1000, 600], [1900, 1100]]) {
    const { cx, cy, rayon, coeur, marge } = mesuresEventail({ largeur, hauteur, corps: 19 });
    assert.ok(cx - rayon - marge >= -1e-9 && cx + rayon + marge <= largeur + 1e-9, `trop large (${largeur})`);
    assert.ok(cy - rayon - marge >= -1e-9 && cy + coeur <= hauteur, `trop haut (${largeur})`);
    assert.ok(rayon > coeur && coeur > 0);
  }
});

test("noms : écrits seulement s'ils tiennent dans la case", () => {
  assert.equal(placerNom({ largeur: 50, arc: 200, epaisseur: 40, corps: 19 }), "courbe");
  assert.equal(placerNom({ largeur: 50, arc: 30, epaisseur: 70, corps: 19 }), "rayon");
  assert.equal(placerNom({ largeur: 50, arc: 30, epaisseur: 40, corps: 19 }), null);
});

test("tracé : une case fermée, sans nombre invalide", () => {
  const trace = traceCase({ cx: 100, cy: 100 }, 20, 40, -90, 90);
  assert.match(trace, /^M.*A.*L.*A.*Z$/);
  assert.doesNotMatch(trace, /NaN|undefined|e-/);
});

test("éventail : une date connue n'est jamais écartée à cause d'une date estimée", () => {
  const lignee = (...dates) => indexer({ racine_id: 1, unions: [],
    personnes: dates.map((date, rang) => personne(rang + 1, date, rang + 1 < dates.length ? rang + 2 : null)) });
  const annees = (...dates) => disposerEventail(lignee(...dates), 1).cases.map(({ an, estimee }) => [an, estimee]);
  assert.deepEqual(annees("1900", null, "1860", "1835"), [[1880, true], [1860, false], [1835, false]]);
  assert.deepEqual(annees("1900", null, null, "1850"), [[1883, true], [1867, true], [1850, false]]);
  assert.deepEqual(annees("1900", null, "1780"), [[1870, true], [1780, false]]);
});

test("éventail : le même grand-père des deux côtés occupe deux branches, chacune à son nom", () => {
  const demi = indexer({ racine_id: 1, unions: [],
    personnes: [personne(1, "1980", 2, 3), personne(2, "1950", 4), personne(3, "1950", 4), personne(4, "1920")] });
  assert.deepEqual(disposerEventail(demi, 1).cases.map(({ branche }) => branche), [null, 4, null, 6]);
  assert.deepEqual([4, 5, 6].map((numero) => occupant(demi, numero)?.id ?? null), [4, null, 4]);
});
