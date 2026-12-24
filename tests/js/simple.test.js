import assert from "node:assert/strict";
import { test } from "node:test";

import { disposerSimple, mesuresSimples } from "../../web/js/disposition-simple.js";
import { chemin, indexer } from "../../web/js/parente.js";

const personne = (id, prenoms, sexe, pere_id = null, mere_id = null, naissance_date = null) => ({
  id, prenoms, nom: "Martin", sexe, pere_id, mere_id, naissance_date, naissance_precision: "exacte",
  naissance_lieu: "", deces_date: null, deces_precision: "exacte", deces_lieu: "", vivant: false,
});

// 1 Luc ; parents 2 + 3 ; grands-parents 4 + 5 et 7 (mère de 3) ; arrière-grand-père 8 ; tante 10 ;
// épouse 11 ; dix enfants (20 à 29) ; 40 mari de la tante 10 ; 50 sans lien.
const arbre = {
  racine_id: 1,
  personnes: [
    personne(1, "Luc", "H", 2, 3), personne(2, "Paul", "H", 4, 5), personne(3, "Anne", "F", null, 7),
    personne(4, "Louis", "H", 8, null), personne(5, "Rose", "F"), personne(7, "Jeanne", "F"),
    personne(8, "Étienne", "H"), personne(10, "Marthe", "F", 4, 5), personne(11, "Claire", "F"),
    ...Array.from({ length: 10 }, (_, rang) => personne(20 + rang, `Enfant${rang}`, "F", 1, 11, String(1990 + rang))),
    personne(40, "Marc", "H"), personne(50, "Inconnu", "?"),
  ],
  unions: [{ id: 1, personne1_id: 1, personne2_id: 11 }, { id: 2, personne1_id: 10, personne2_id: 40 }],
};
const index = indexer(arbre);
const ECRANS = [[320, 400], [375, 500], [700, 600], [820, 520], [1400, 900], [2400, 1200]];

test("arbre simple : ne dépasse jamais la largeur de l'écran, sans chevauchement", () => {
  for (const [largeur, hauteur] of ECRANS) {
    for (const focus of [1, 2, 4, 10, 50]) {
      const { cartes, largeur: totale } = disposerSimple(index, focus, mesuresSimples({ largeur, hauteur }));
      assert.ok(totale <= largeur, `${totale} > ${largeur}`);
      for (const a of cartes) {
        assert.ok(a.x >= 0 && a.x + a.largeur <= largeur, `carte ${a.id} hors écran (${largeur} px)`);
        for (const b of cartes) {
          if (a === b) continue;
          const separees = Math.abs(a.x - b.x) >= a.largeur || Math.abs(a.y - b.y) >= a.hauteur;
          assert.ok(separees, `${a.id} et ${b.id} se chevauchent (${largeur} px)`);
        }
      }
    }
  }
});

test("arbre simple : quatre rangées tiennent en hauteur sur un ordinateur portable", () => {
  const { hauteur } = disposerSimple(index, 2, mesuresSimples({ largeur: 820, hauteur: 510 }));
  assert.ok(hauteur <= 510, String(hauteur));
});

test("arbre simple : parents et grands-parents sur un grand écran, parents seuls sur un téléphone", () => {
  const ids = (largeur) => disposerSimple(index, 1, mesuresSimples({ largeur, hauteur: 520 })).cartes.map((carte) => carte.id);
  assert.ok([2, 3, 4, 5, 7, 11, 20, 29].every((id) => ids(820).includes(id)));
  assert.ok(!ids(820).includes(8));
  assert.ok(ids(375).includes(2) && !ids(375).includes(4));
});

test("arbre simple : chaque parent garde sa place, et signale les ancêtres cachés", () => {
  const { cartes } = disposerSimple(index, 1, mesuresSimples({ largeur: 820, hauteur: 520 }));
  const carte = (id) => cartes.find((c) => c.id === id);
  assert.ok(carte(4).x < carte(5).x && carte(5).x < carte(7).x);
  assert.ok(carte(7).x > carte(2).x, "la grand-mère maternelle reste du côté de la mère");
  assert.ok(carte(4).y < carte(2).y && carte(2).y < carte(1).y && carte(1).y < carte(20).y);
  assert.equal(carte(4).parentsMasques, true);
  assert.equal(carte(2).parentsMasques, false);
  assert.equal(carte(1).role, "focus");
  assert.equal(carte(11).y, carte(1).y);
});

test("arbre simple : les enfants des rangées suivantes ne sont pas reliés à ceux du dessus", () => {
  const { cartes, liens } = disposerSimple(index, 1, mesuresSimples({ largeur: 820, hauteur: 510 }));
  const enfants = cartes.filter((carte) => carte.role === "enfant");
  const versEnfants = liens.filter((lien) => lien.type === "filiation" && lien.y1 > cartes.find((c) => c.role === "focus").y);
  assert.equal(versEnfants.length, 10);
  for (const lien of versEnfants) {
    assert.equal(Boolean(lien.detour), lien.y2 > enfants[0].y);
    if (lien.detour) assert.ok(enfants.every((carte) => lien.detour.x < carte.x), "le détour passe à côté des cartes");
  }
});

test("arbre simple : enfants d'une autre union, et conjoints sur deux rangées", () => {
  const remarie = indexer({ racine_id: 1, personnes: [
    personne(1, "Luc", "H"), personne(2, "Anne", "F"), personne(3, "Zoé", "F"),
    personne(4, "Paul", "H", 1, 2), personne(5, "Léa", "F", 1, null),
  ], unions: [{ id: 1, personne1_id: 1, personne2_id: 2 }] });
  const large = disposerSimple(remarie, 1, mesuresSimples({ largeur: 820, hauteur: 510 }));
  const milieu = (carte) => carte.x + carte.largeur / 2;
  const trouver = (disposition, id) => disposition.cartes.find((carte) => carte.id === id);
  const vers = (disposition, id) => disposition.liens.find((lien) => lien.type === "filiation" && lien.x2 === milieu(trouver(disposition, id)));
  assert.ok(vers(large, 4).x1 > milieu(trouver(large, 1)), "l'enfant du couple part du trait d'union");
  assert.equal(vers(large, 5).x1, milieu(trouver(large, 1)), "sans autre parent connu, le trait part de la personne seule");

  const deuxConjoints = indexer({ racine_id: 1, personnes: [...remarie.parId.values()],
    unions: [{ id: 1, personne1_id: 1, personne2_id: 2 }, { id: 2, personne1_id: 1, personne2_id: 3 }] });
  const etroit = disposerSimple(deuxConjoints, 1, mesuresSimples({ largeur: 375, hauteur: 500 }));
  assert.equal(etroit.liens.filter((lien) => lien.type === "union").length, 2, "chaque conjoint est relié");
  assert.ok(vers(etroit, 4).detour, "le trait des enfants contourne le conjoint du dessous");
});

test("arbre simple : personne inconnue", () => {
  assert.deepEqual(disposerSimple(index, 999, mesuresSimples({ largeur: 820, hauteur: 520 })).cartes, []);
});

test("chemin : de proche en proche jusqu'à la personne", () => {
  const etapes = (id) => chemin(index, 1, id)?.map((etape) => [etape.id, etape.lien]) ?? null;
  assert.deepEqual(etapes(1), [[1, null]]);
  assert.deepEqual(etapes(8), [[1, null], [2, "son père"], [4, "son père"], [8, "son père"]]);
  assert.deepEqual(etapes(7), [[1, null], [3, "sa mère"], [7, "sa mère"]]);
  assert.deepEqual(etapes(20), [[1, null], [20, "sa fille"]]);
  assert.deepEqual(etapes(40), [[1, null], [2, "son père"], [4, "son père"], [10, "sa fille"], [40, "son mari"]]);
  assert.equal(etapes(50), null, "aucun lien connu");
  assert.equal(chemin(index, null, 2), null);
});
