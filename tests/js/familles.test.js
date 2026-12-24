import assert from "node:assert/strict";
import { test } from "node:test";

import { branches, parNom, periodeDuGroupe, titreGeneration } from "../../web/js/familles.js";
import { chercherPersonnes } from "../../web/js/format.js";
import { ascendance, indexer } from "../../web/js/parente.js";

const personne = (id, prenoms, nom, sexe, pere_id, mere_id, naissance_date = null, deces_date = null) => ({
  id, prenoms, nom, sexe, pere_id, mere_id, naissance_date, naissance_precision: "exacte",
  naissance_lieu: "", deces_date, deces_precision: "exacte", deces_lieu: "", vivant: false,
});

const personnes = [
  personne(1, "Luc", "Martin", "H", 2, 3, "1970"),
  personne(2, "Paul", "Martin", "H", 4, 5, "1940"),
  personne(3, "Anne", "Écot", "F", null, 7, "1942"),
  personne(4, "Louis", "Martin", "H", 8, null, "1910"),
  personne(5, "Rose", "Petit", "F", null, null, "1912"),
  personne(7, "Jeanne", "Ferry", "F", null, null),
  personne(8, "Étienne", "Martin", "H", null, null, null, "1901"),
  personne(9, "Marie", "ecot", "F", null, null, "1850"),
  personne(10, "Inconnue", "", "F", null, null),
  personne(11, "Remartin", "Dubois", "H", null, null, "1999"),
];
const index = indexer({ racine_id: 1, personnes, unions: [] });
const numeros = ascendance(index, 1);

test("une branche par grand-parent connu, avec ses ancêtres", () => {
  assert.deepEqual(
    branches(index, numeros).map(({ personne: tete, cote, generations }) => [tete.id, cote, generations]),
    [[4, "paternel", [[2, [4]], [3, [8]]]], [5, "paternel", [[2, [5]]]], [7, "maternel", [[2, [7]]]]],
  );
  assert.deepEqual(branches(indexer({ racine_id: null, personnes: [], unions: [] }), new Map()), []);
});

test("un ancêtre commun à deux branches compte dans chacune", () => {
  // Les deux grands-pères, 4 et 6, sont frères : leur père 8 est dans les deux branches.
  const cousins = indexer({ racine_id: 1, unions: [], personnes: [
    personne(1, "Luc", "Martin", "H", 2, 3), personne(2, "Paul", "Martin", "H", 4, null), personne(3, "Anne", "Martin", "F", 6, null),
    personne(4, "Louis", "Martin", "H", 8, null), personne(6, "Jean", "Martin", "H", 8, null), personne(8, "Guy", "Martin", "H", null, null),
  ] });
  assert.deepEqual(branches(cousins, ascendance(cousins, 1)).map(({ ids }) => ids), [[4, 8], [6, 8]]);
});

test("titres des générations", () => {
  assert.equal(titreGeneration(2), "Grands-parents");
  assert.equal(titreGeneration(3), "Arrière-grands-parents");
  assert.equal(titreGeneration(6), "Ancêtres à la 6ᵉ génération");
});

test("noms de famille : sans tenir compte des accents, par ordre alphabétique, le plus ancien en premier", () => {
  const groupes = parNom(personnes);
  assert.deepEqual(groupes.map(({ cle }) => cle), ["dubois", "ecot", "ferry", "martin", "petit", ""]);
  const [, ecot, , martin, , sansNom] = groupes;
  assert.equal(ecot.nom, "Écot");
  assert.deepEqual(ecot.personnes.map(({ id }) => id), [9, 3]);
  assert.deepEqual(martin.personnes.map(({ id }) => id), [8, 4, 2, 1]);
  assert.equal(sansNom.nom, "Nom inconnu");
});

test("période couverte par un groupe", () => {
  assert.equal(periodeDuGroupe(personnes.slice(0, 2)), "de 1940 à 1970");
  assert.equal(periodeDuGroupe([personnes[0]]), "1970");
  assert.equal(periodeDuGroupe([personnes[5]]), "");
});

test("recherche : débuts de mots d'abord, puis les plus proches de nous, sans rien cacher si on le demande", () => {
  const ids = (saisie, limite) => chercherPersonnes(personnes, saisie, limite).map(({ id }) => id);
  assert.deepEqual(ids("martin", Infinity), [1, 2, 4, 8, 11]);
  assert.deepEqual(ids("martin", 2), [1, 2]);
});
