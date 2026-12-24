import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { creerRepertoire, placerNoms, rayonPour, repartir, situer } from "../../web/js/carte.js";

const lire = (nom) => JSON.parse(readFileSync(new URL(`../../web/carte/${nom}`, import.meta.url), "utf8"));
const france = lire("france.json");
const repertoire = creerRepertoire(lire("communes.json"), france.departements);
const personne = (id, naissance_lieu, deces_lieu = "") => ({ id, naissance_lieu, deces_lieu });

test("une commune se retrouve malgré les accents, les tirets et les abréviations", () => {
  for (const ecrit of ["Saint-Étienne", "saint etienne", "St-Etienne"]) {
    assert.equal(situer(ecrit, repertoire).commune?.departement, "42", ecrit);
  }
});

test("un arrondissement de Paris est placé à Paris", () => {
  for (const ecrit of ["Paris", "Paris 15e", "Paris 1er", "Paris 11e arrondissement"]) {
    assert.equal(situer(ecrit, repertoire).commune?.nom, "Paris", ecrit);
  }
});

test("une commune disparue est placée dans celle d'aujourd'hui", () => {
  assert.equal(situer("Annecy-le-Vieux", repertoire).commune.actuelle, "Annecy");
});

test("un nom porté par plusieurs communes n'est pas choisi au hasard", () => {
  assert.equal(situer("Saint-Aubin", repertoire).etat, "ambigu");
  assert.equal(situer("Saint-Aubin (Jura)", repertoire).commune.departement, "39");
  assert.equal(situer("Saint-Aubin (39)", repertoire).commune.departement, "39");
  assert.equal(situer("Brest", repertoire).commune.departement, "29"); // la grande ville l'emporte nettement
});

test("un lieu à l'étranger est inconnu de la carte", () => {
  for (const ecrit of ["Lisbonne", "Turin (Piémont)", "Paris (Texas)", "(sans nom)", "Brest, Biélorussie"]) {
    assert.equal(situer(ecrit, repertoire).etat, "inconnu", ecrit);
  }
});

test("un ancien nom compte parmi les homonymes, sauf si le département tranche", () => {
  assert.equal(situer("Belleville", repertoire).etat, "ambigu");
  assert.equal(situer("Belleville (Rhône)", repertoire).commune.actuelle, "Belleville-en-Beaujolais");
});

test("une commune détachée d'une autre n'en prend pas l'ancien nom", () => {
  assert.equal(situer("Aigueblanche", repertoire).commune.actuelle, "Grand-Aigueblanche");
});

test("les écritures des actes sont comprises", () => {
  for (const [ecrit, departement] of [
    ["Quimper, Finistère", "29"], ["Tours (37000)", "37"], ["Lyon (3e)", "69"], ["Paris (15e arrondissement)", "75"],
    ["Nantes (Loire-Atlantique, France)", "44"], ["Boulogne-Billancourt (Seine)", "92"], ["Dieppe (Seine-Inférieure)", "76"],
  ]) assert.equal(situer(ecrit, repertoire).commune?.departement, departement, ecrit);
});

test("chaque personne compte une fois par commune, et rien n'est perdu", () => {
  const { lieux, horsCarte, sansLieu } = repartir(
    [personne(1, "Quimper", "Quimper"), personne(2, "Annecy-le-Vieux", "Tours"), personne(3, "Annecy"), personne(4, "Lisbonne"), personne(5, ""), personne(6, null, null)],
    repertoire,
  );
  assert.deepEqual(lieux.map(({ nom, presences }) => [nom, presences.length]), [["Annecy", 2], ["Quimper", 1], ["Tours", 1]]);
  assert.deepEqual(lieux.map(({ anciens }) => anciens), [["Annecy-le-Vieux"], [], []]);
  assert.deepEqual(lieux[1].presences, [{ id: 1, evenements: ["naissance", "deces"] }]);
  assert.deepEqual(horsCarte.map(({ nom, etat }) => [nom, etat]), [["Lisbonne", "inconnu"]]);
  assert.equal(sansLieu, 2);
});

test("les villes sont au bon endroit sur le contour", () => {
  const { x: xBrest, y: yBrest } = situer("Brest", repertoire).commune;
  const { x: xNice, y: yNice } = situer("Nice", repertoire).commune;
  const { y: yLille } = situer("Lille", repertoire).commune;
  assert.ok(xBrest < 100 && xNice > 750 && yLille < 150 && yBrest < yNice && yNice < france.hauteur);
  assert.equal(france.departements.length, 96);
});

test("les noms écrits ne se chevauchent pas et restent dans le cadre", () => {
  const points = Array.from({ length: 40 }, (_, rang) => ({
    cle: String(rang), nom: "Boulogne-Billancourt", x: 100 + (rang % 8) * 60, y: 40 + Math.floor(rang / 8) * 30, rayon: rayonPour(1),
  }));
  const cadre = { largeur: 900, hauteur: 300, caractere: 10, ligne: 24 };
  const zones = placerNoms(points, cadre).map(({ nom, x, y, ancre }) => {
    const longueur = nom.length * cadre.caractere;
    const x1 = x - longueur * { start: 0, middle: 0.5, end: 1 }[ancre];
    return { x1, x2: x1 + longueur, y1: y - 12, y2: y + 12 };
  });
  assert.ok(zones.length > 0);
  for (const [rang, a] of zones.entries()) {
    assert.ok(a.x1 >= 0 && a.x2 <= cadre.largeur);
    for (const b of zones.slice(rang + 1)) assert.ok(a.x2 <= b.x1 || b.x2 <= a.x1 || a.y2 <= b.y1 || b.y2 <= a.y1);
  }
});
