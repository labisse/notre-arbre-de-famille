import assert from "node:assert/strict";
import { test } from "node:test";

import { cranVoisin, defilementStable, disposer, DIMENSIONS, zoomPourToutVoir } from "../../web/js/disposition.js";
import {
  ageAuDeces,
  assemblerDate,
  chercherPersonnes,
  dateLongue,
  deNom,
  domaineDe,
  lieuDeNaissance,
  lireDateLibre,
  periodeDeVie,
  phraseDeces,
  phraseNaissance,
  questionRetraitParent,
} from "../../web/js/format.js";
import { ascendance, coteDe, familleProche, fratrie, indexer, lienAvec } from "../../web/js/parente.js";

const personne = (id, prenoms, sexe, pere_id = null, mere_id = null, extra = {}) => ({
  id, prenoms, nom: "Martin", sexe, pere_id, mere_id,
  naissance_date: null, naissance_precision: "exacte", naissance_lieu: "",
  deces_date: null, deces_precision: "exacte", deces_lieu: "", vivant: false, ...extra,
});

// 1 Luc (point de départ) ; parents 2 Paul + 3 Anne ; grands-parents paternels 4 + 5 ;
// grand-mère maternelle 7 ; arrière-grand-père 8 (père de 4) ; sœur 9 ; tante 10 ;
// épouse 11 ; fille 12 ; nièce 13 (fille de 9).
const arbre = {
  racine_id: 1,
  personnes: [
    personne(1, "Luc Jean", "H", 2, 3),
    personne(2, "Paul", "H", 4, 5),
    personne(3, "Anne", "F", null, 7),
    personne(4, "Louis", "H", 8, null),
    personne(5, "Rose", "F"),
    personne(7, "Jeanne", "F"),
    personne(8, "Étienne", "H"),
    personne(9, "Lucie", "F", 2, 3),
    personne(10, "Marthe", "F", 4, 5),
    personne(11, "Claire", "F"),
    personne(12, "Zoé", "F", 1, 11, { naissance_date: "1990" }),
    personne(13, "Nina", "F", null, 9),
    personne(14, "Sans lien", "?"),
  ],
  unions: [{ id: 1, personne1_id: 1, personne2_id: 11, date: null, precision: "exacte", lieu: "" }],
};
const index = indexer(arbre);
const lien = (id) => lienAvec(index, 1, id)?.libelle ?? null;

test("dates en toutes lettres", () => {
  assert.equal(dateLongue("1836-03-20"), "le 20 mars 1836");
  assert.equal(dateLongue("1836-03-01"), "le 1er mars 1836");
  assert.equal(dateLongue("1836-03"), "en mars 1836");
  assert.equal(dateLongue("1836", "vers"), "vers 1836");
  assert.equal(dateLongue("1836-03-20", "avant"), "avant le 20 mars 1836");
  assert.equal(dateLongue(null), "");
});

test("élision devant un prénom", () => {
  assert.equal(deNom("Camille"), "de Camille");
  assert.equal(deNom("Odette"), "d'Odette");
  assert.equal(deNom("Hélène"), "d'Hélène");
  assert.equal(deNom("Étienne"), "d'Étienne");
});

test("site de destination d'un document", () => {
  assert.equal(domaineDe("https://www.archinoe.fr/v2/ad49/visualiseur.html?id=1"), "archinoe.fr");
  assert.equal(domaineDe("https://deces.matchid.io/id/abc"), "deces.matchid.io");
  assert.equal(domaineDe("pas un lien"), "un site inconnu");
});

test("date tapée librement", () => {
  const lue = (texte) => lireDateLibre(texte);
  assert.deepEqual(lue("1948"), { date: "1948", precision: "exacte" });
  assert.deepEqual(lue(" 3/2/1948 "), { date: "1948-02-03", precision: "exacte" });
  assert.deepEqual(lue("03.02.1948"), { date: "1948-02-03", precision: "exacte" });
  assert.deepEqual(lue("02/1948"), { date: "1948-02", precision: "exacte" });
  assert.deepEqual(lue("1948-02-03"), { date: "1948-02-03", precision: "exacte" });
  assert.deepEqual(lue("vers 1920"), { date: "1920", precision: "vers" });
  assert.deepEqual(lue("v. 1920"), { date: "1920", precision: "vers" });
  assert.deepEqual(lue("Avant 1900"), { date: "1900", precision: "avant" });
  assert.deepEqual(lue("après 12/1899"), { date: "1899-12", precision: "apres" });
  assert.deepEqual(lue("12 avril 1931"), { date: "1931-04-12", precision: "exacte" });
  assert.deepEqual(lue("1er août 1914"), { date: "1914-08-01", precision: "exacte" });
  assert.deepEqual(lue("Décembre 1899"), { date: "1899-12", precision: "exacte" });
  assert.deepEqual(lue(""), { date: null, precision: "exacte" });
  assert.deepEqual(lue("   "), { date: null, precision: "exacte" });
  for (const illisible of ["bientôt", "32/01/1900", "13/1900", "0/1900", "48", "12/04/31", "vers"]) {
    assert.equal(lue(illisible), null, illisible);
  }
});

test("assemblage d'une date partielle", () => {
  assert.equal(assemblerDate({ annee: 1836, mois: 3, jour: 2 }), "1836-03-02");
  assert.equal(assemblerDate({ annee: 1836, mois: 3, jour: null }), "1836-03");
  assert.equal(assemblerDate({ annee: null, mois: 3, jour: 2 }), null);
});

test("résumés et phrases de vie accordés", () => {
  const jeanne = personne(1, "Jeanne", "F", null, null, {
    naissance_date: "1931-04-12", naissance_lieu: "Cholet", deces_date: "1992-05-01", deces_lieu: "Angers",
  });
  assert.equal(periodeDeVie(jeanne), "1931 – 1992");
  assert.equal(phraseNaissance(jeanne), "Née le 12 avril 1931 à Cholet");
  assert.equal(phraseDeces(jeanne), "Décédée le 1er mai 1992 à Angers, à 61 ans");
  assert.equal(ageAuDeces({ ...jeanne, deces_date: "1992-04-11" }), 60);
  assert.equal(periodeDeVie(personne(2, "Paul", "H", null, null, { naissance_date: "1834", naissance_precision: "vers" })), "né vers 1834");
  assert.equal(periodeDeVie(personne(3, "X", "?")), "");
  assert.equal(lieuDeNaissance(jeanne), "née à Cholet");
  assert.equal(lieuDeNaissance(personne(2, "Paul", "H", null, null, { naissance_lieu: " Nantes " })), "né à Nantes");
  assert.equal(lieuDeNaissance(personne(3, "X", "?", null, null, { naissance_lieu: "Évreux" })), "né(e) à Évreux");
  assert.equal(lieuDeNaissance(personne(4, "Y", "F", null, null, { naissance_lieu: "" })), "", "rien si le lieu manque");
  assert.equal(lieuDeNaissance(personne(5, "Z", "F")), "");
});

test("recherche sans accents ni majuscules", () => {
  assert.deepEqual(chercherPersonnes(arbre.personnes, "etienne mart").map((p) => p.id), [8]);
  assert.deepEqual(chercherPersonnes(arbre.personnes, "  "), []);
});

test("numérotation des ancêtres et côtés", () => {
  const numeros = ascendance(index, 1);
  assert.equal(numeros.get(2), 2);
  assert.equal(numeros.get(7), 7);
  assert.equal(numeros.get(8), 8);
  assert.equal(coteDe(8), "paternel");
  assert.equal(coteDe(7), "maternel");
  assert.equal(coteDe(1), null);
});

test("libellés de parenté", () => {
  assert.equal(lien(1), "point de départ de l'arbre");
  assert.equal(lien(2), "père");
  assert.equal(lien(5), "grand-mère paternelle");
  assert.equal(lien(7), "grand-mère maternelle");
  assert.equal(lien(8), "arrière-grand-père paternel");
  assert.equal(lien(9), "sœur");
  assert.equal(lien(10), "tante paternelle");
  assert.equal(lien(11), "épouse");
  assert.equal(lien(12), "fille");
  assert.equal(lien(13), "nièce");
  assert.equal(lien(14), null);
});

test("places de la famille proche autour du point de départ", () => {
  const places = familleProche(index);
  assert.deepEqual(
    Object.fromEntries(Object.entries(places).map(([place, occupant]) => [place, occupant?.id ?? null])),
    { moi: 1, pere: 2, mere: 3, pere_pere: 4, pere_mere: 5, mere_pere: null, mere_mere: 7 },
  );
  const vide = familleProche(indexer({ racine_id: null, personnes: [], unions: [] }));
  assert.deepEqual(Object.values(vide), [null, null, null, null, null, null, null]);
});

test("frères et sœurs", () => {
  assert.deepEqual(fratrie(index, 1), [9]);
  assert.deepEqual(fratrie(index, 14), []);
});

test("disposition : ancêtres au-dessus, conjoint à côté, enfants en dessous", () => {
  const { cartes, liens, largeur, hauteur } = disposer(index, 1, 2);
  const carte = (id) => cartes.find((c) => c.id === id);
  assert.equal(carte(1).role, "focus");
  assert.ok(carte(2).y < carte(1).y && carte(4).y < carte(2).y);
  assert.ok(carte(2).x < carte(3).x, "le père est à gauche de la mère");
  assert.equal(carte(11).y, carte(1).y);
  assert.ok(carte(12).y > carte(1).y);
  assert.equal(carte(8), undefined, "la 3e génération est masquée");
  assert.equal(carte(4).parentsMasques, true);
  assert.equal(carte(5).parentsMasques, false);
  assert.ok(liens.some((l) => l.type === "union"));
  assert.ok(largeur > 0 && hauteur > 0);
});

test("disposition : aucune carte ne se chevauche", () => {
  const { cartes, largeur } = disposer(index, 1, 5);
  for (const a of cartes) {
    assert.ok(a.x >= 0 && a.x + DIMENSIONS.largeur <= largeur);
    for (const b of cartes) {
      if (a === b || a.y !== b.y) continue;
      assert.ok(Math.abs(a.x - b.x) >= DIMENSIONS.largeur, `${a.id} et ${b.id} se chevauchent`);
    }
  }
});

test("disposition d'une personne inconnue", () => {
  assert.deepEqual(disposer(index, 999, 3).cartes, []);
});

test("tout voir : le plus grand zoom qui montre l'arbre entier", () => {
  const zone = { largeur: 1000, hauteur: 600 };
  assert.equal(zoomPourToutVoir({ largeur: 2000, hauteur: 500 }, zone), 0.5);
  assert.equal(zoomPourToutVoir({ largeur: 1000, hauteur: 1200 }, zone), 0.5);
  assert.equal(zoomPourToutVoir({ largeur: 300, hauteur: 200 }, zone), 1, "jamais plus grand que la taille normale");
  const zoom = zoomPourToutVoir({ largeur: 6148, hauteur: 1322 }, { largeur: 946, hauteur: 609 });
  assert.ok(6148 * zoom <= 946 && zoom > 0.15, "arrondi vers le bas : rien ne dépasse");
  assert.equal(zoomPourToutVoir({ largeur: 100000, hauteur: 500 }, zone), 0.1, "plancher : au-delà, on fait défiler");
  assert.equal(zoomPourToutVoir({ largeur: 0, hauteur: 0 }, zone), 1, "arbre vide");
  assert.equal(zoomPourToutVoir({ largeur: 2000, hauteur: 500 }, { largeur: 0, hauteur: 0 }), 1, "zone pas encore mesurée");
});

test("crans de taille autour d'un zoom quelconque", () => {
  const crans = [0.3, 0.6, 1, 1.5];
  assert.equal(cranVoisin(crans, 1, -1), 0.6);
  assert.equal(cranVoisin(crans, 1, 1), 1.5);
  assert.equal(cranVoisin(crans, 0.42, -1), 0.3);
  assert.equal(cranVoisin(crans, 0.42, 1), 0.6);
  assert.equal(cranVoisin(crans, 0.3, -1), null);
  assert.equal(cranVoisin(crans, 0.15, -1), null);
  assert.equal(cranVoisin(crans, 0.15, 1), 0.3);
  assert.equal(cranVoisin(crans, 1.5, 1), null);
});

// ---------- Garder sous les yeux la partie regardée ----------

const L = DIMENSIONS.largeur;
const H = DIMENSIONS.hauteur;
const ECRAN = { largeur: 800, hauteur: 600 };
const deuxCartes = [
  { cle: "a0", id: 1, x: 100, y: 1500, role: "focus" },
  { cle: "a1", id: 2, x: 3000, y: 200, role: "ancetre" },
];
const plan = (zoom, cartes = deuxCartes) => ({ cartes, zoom, largeur: 4000, hauteur: 2000 });
const aLEcran = (carte, zoom, vue) => ({ x: (carte.x + L / 2) * zoom - vue.gauche, y: (carte.y + H / 2) * zoom - vue.haut });

test("changer de taille : la carte regardée ne bouge pas à l'écran", () => {
  const vue = { ...ECRAN, gauche: 2650, haut: 0 }; // loin de la personne de départ
  const avant = aLEcran(deuxCartes[1], 1, vue);
  for (const zoom of [0.6, 1.25, 1.5]) {
    const place = defilementStable({ avant: plan(1), apres: plan(zoom), vue });
    const apres = aLEcran(deuxCartes[1], zoom, place);
    assert.ok(Math.abs(apres.x - avant.x) < 0.01 && Math.abs(apres.y - avant.y) < 0.01, `zoom ${zoom}`);
  }
});

test("changer de taille depuis « Tout voir » : tient compte du centrage de l'arbre", () => {
  const vue = { ...ECRAN, gauche: 0, haut: 0 };
  const petit = { ...plan(0.1), cartes: [deuxCartes[1]] }; // 400 x 200 px, centré avec 200 px de marge de chaque côté
  const place = defilementStable({ avant: petit, apres: { ...petit, zoom: 1 }, vue });
  assert.equal((3000 + L / 2) - place.gauche, 200 + (3000 + L / 2) * 0.1);
  assert.equal((200 + H / 2) - place.haut, 200 + (200 + H / 2) * 0.1);
});

test("changer de générations : retrouve la carte regardée, même déplacée", () => {
  const vue = { ...ECRAN, gauche: 2650, haut: 0 };
  const deplacees = [{ ...deuxCartes[0], cle: "a4" }, { ...deuxCartes[1], cle: "a7", x: 3500, y: 400 }];
  const place = defilementStable({ avant: plan(1), apres: plan(1, deplacees), vue });
  assert.deepEqual(place, { gauche: 3150, haut: 200 });
});

test("carte regardée disparue ou zone cachée : on se recentre comme avant", () => {
  const vue = { ...ECRAN, gauche: 2650, haut: 0 };
  assert.equal(defilementStable({ avant: plan(1), apres: plan(1, [deuxCartes[0]]), vue }), null);
  assert.equal(defilementStable({ avant: plan(1), apres: plan(1.5), vue: { ...vue, largeur: 0 } }), null);
  assert.equal(defilementStable({ avant: undefined, apres: plan(1), vue }), null);
});

test("retirer un parent : la question nomme les deux personnes et dit comment revenir en arrière", () => {
  const enfant = { prenoms: "Julien", nom: "Martin", sexe: "H" };
  const pere = questionRetraitParent(enfant, { prenoms: "Louis", nom: "Martin" }, "pere");
  assert.equal(pere.titre, "Retirer le lien avec son père ?");
  assert.match(pere.message, /^Louis MARTIN ne sera plus le père de Julien MARTIN\./);
  assert.match(pere.message, /Les deux fiches restent dans l'arbre/);
  assert.match(pere.message, /« Ajouter son père »/);
  const mere = questionRetraitParent({ ...enfant, prenoms: "Émilie" }, { prenoms: "Anne", nom: "Petit" }, "mere");
  assert.equal(mere.titre, "Retirer le lien avec sa mère ?");
  assert.match(mere.message, /^Anne PETIT ne sera plus la mère d'Émilie MARTIN\./);
});
