// Répartition des personnes sur la carte de France : retrouver chaque commune, puis regrouper. Sans affichage.

import { sansAccents } from "./format.js";

// Départements d'avant 1968, tels que les actes les écrivent.
const ANCIENS_DEPARTEMENTS = Object.freeze({
  seine: ["75", "92", "93", "94"],
  "seine et oise": ["78", "91", "92", "93", "94", "95"],
  "seine inferieure": ["76"],
  "loire inferieure": ["44"],
  "charente inferieure": ["17"],
  "cotes du nord": ["22"],
  "basses alpes": ["04"],
  "basses pyrenees": ["64"],
  corse: ["2A", "2B"],
});
const ARRONDISSEMENT = /^\d{1,2}(?:er|e|eme)(?: arrondissement)?$/;
const VILLE_DOMINANTE = Object.freeze({ habitants: 10000, rapport: 10 });

/**
 * @typedef {{nom: string, departement: string, x: number, y: number, habitants: number, actuelle: string}} Commune
 *   `actuelle` : nom d'aujourd'hui (différent de `nom` pour une commune disparue)
 * @typedef {{id: number, evenements: ("naissance"|"deces")[]}} Presence
 * @typedef {{cle: string, nom: string, departement: string, x: number, y: number, anciens: string[], presences: Presence[]}} Lieu
 *   `anciens` : noms de communes disparues sous lesquels des fiches citent ce lieu
 */

/** « St-Étienne », « Saint Etienne » et « saint-étienne » donnent la même clé. */
function cleDeNom(nom) {
  return sansAccents(nom)
    .replace(/œ/g, "oe")
    .replace(/[-'’\s]+/g, " ")
    .trim()
    .replace(/\bst\b/g, "saint")
    .replace(/\bste\b/g, "sainte");
}

/**
 * Prépare la recherche par nom.
 * @param {Array} communes lignes de web/carte/communes.json
 * @param {{code: string, nom: string}[]} departements
 */
export function creerRepertoire(communes, departements) {
  const parNom = new Map();
  for (const [nom, departement, x, y, habitants = 0, actuelle = nom] of communes) {
    const cle = cleDeNom(nom);
    parNom.set(cle, [...(parNom.get(cle) || []), { nom, departement, x, y, habitants, actuelle }]);
  }
  const codes = new Map([
    ...Object.entries(ANCIENS_DEPARTEMENTS),
    ...departements.flatMap(({ code, nom }) => [[code.toLowerCase(), [code]], [cleDeNom(nom), [code]]]),
  ]);
  return Object.freeze({ parNom, codes });
}

/** Sépare « Quimper, Finistère », « Tours (37000) » ou « Paris (15e) » en un nom et des départements possibles. */
function lireLieu(lieu, codes) {
  const [nom, ...suite] = lieu.split(/[,()]/).map(cleDeNom);
  const precisions = suite.filter((texte) => texte && texte !== "france" && !ARRONDISSEMENT.test(texte));
  const possibles = precisions.map((texte) => (/^\d{5}$/.test(texte) ? codes.get(texte.slice(0, 2)) : codes.get(texte)));
  return {
    nom: nom.replace(/ \d{1,2}(?:er|e|eme)?(?: arrondissement)?$/, ""), // « Paris 15e »
    departements: precisions.length ? possibles.flat() : null,
  };
}

/**
 * Retrouve une commune. Un nom porté par plusieurs communes, d'hier ou d'aujourd'hui, n'est jamais choisi au hasard :
 * il faut un département (« Saint-Aubin (Jura) »), ou qu'une vraie ville l'emporte nettement (Brest, dans le Finistère).
 * @param {string} lieu
 * @param {ReturnType<typeof creerRepertoire>} repertoire
 * @returns {{etat: "trouve", commune: Commune} | {etat: "inconnu"|"ambigu"}}
 */
export function situer(lieu, { parNom, codes }) {
  const { nom, departements } = lireLieu(lieu, codes);
  const homonymes = parNom.get(nom) || [];
  if (!homonymes.length || departements?.includes(undefined)) return { etat: "inconnu" };
  const proches = departements ? homonymes.filter(({ departement }) => departements.includes(departement)) : homonymes;
  const actuelles = proches.filter((commune) => commune.nom === commune.actuelle);
  // Le département est donné : la commune qui porte encore ce nom passe avant celle qui l'a perdu.
  const possibles = departements && actuelles.length ? actuelles : proches;
  const distinctes = [...new Map(possibles.map((c) => [`${c.departement} ${c.actuelle}`, c])).values()];
  const [premiere, seconde] = distinctes.sort((a, b) => b.habitants - a.habitants);
  if (!premiere) return { etat: "inconnu" };
  const domine = premiere.habitants >= VILLE_DOMINANTE.habitants
    && premiere.habitants >= (seconde?.habitants ?? 0) * VILLE_DOMINANTE.rapport;
  return !seconde || domine ? { etat: "trouve", commune: premiere } : { etat: "ambigu" };
}

const EVENEMENTS = Object.freeze([["naissance", "naissance_lieu"], ["deces", "deces_lieu"]]);

function ajouterPresence(presences, id, evenement) {
  return presences.some((presence) => presence.id === id)
    ? presences.map((presence) => (presence.id === id ? { id, evenements: [...presence.evenements, evenement] } : presence))
    : [...presences, { id, evenements: [evenement] }];
}

/**
 * Regroupe les personnes par commune d'aujourd'hui, de la plus peuplée de l'arbre à la moins peuplée.
 * @returns {{lieux: Lieu[], horsCarte: {nom: string, etat: string, presences: Presence[]}[], sansLieu: number}}
 */
export function repartir(personnes, repertoire) {
  const lieux = new Map();
  const horsCarte = new Map();
  for (const personne of personnes) {
    for (const [evenement, champ] of EVENEMENTS) {
      const texte = (personne[champ] ?? "").trim();
      if (!texte) continue;
      const { etat, commune } = situer(texte, repertoire);
      const [table, cle, base] = commune
        ? [lieux, `${commune.departement} ${commune.actuelle}`,
            { nom: commune.actuelle, departement: commune.departement, x: commune.x, y: commune.y, anciens: [] }]
        : [horsCarte, texte, { nom: texte, etat }];
      const connu = table.get(cle) ?? { cle, ...base, presences: [] };
      const ancien = commune && commune.nom !== commune.actuelle && !connu.anciens.includes(commune.nom) ? [commune.nom] : [];
      table.set(cle, { ...connu, ...(commune && { anciens: [...connu.anciens, ...ancien] }), presences: ajouterPresence(connu.presences, personne.id, evenement) });
    }
  }
  const parNombre = (a, b) => b.presences.length - a.presences.length || a.nom.localeCompare(b.nom, "fr");
  return {
    lieux: [...lieux.values()].sort(parNombre),
    horsCarte: [...horsCarte.values()].sort(parNombre),
    sansLieu: personnes.filter((personne) => EVENEMENTS.every(([, champ]) => !(personne[champ] ?? "").trim())).length,
  };
}

/** Rayon d'un rond, en pixels : sa surface suit le nombre de personnes. */
export const rayonPour = (nombre) => 6 + 4 * Math.sqrt(nombre);

/**
 * Choisit les noms à écrire sans qu'ils se chevauchent, en commençant par les lieux les plus importants.
 * @param {{cle: string, nom: string, x: number, y: number, rayon: number}[]} points en pixels
 * @param {{largeur: number, hauteur: number, caractere: number, ligne: number}} cadre taille du plan et du texte
 * @returns {{cle: string, nom: string, x: number, y: number, ancre: "start"|"end"|"middle"}[]}
 */
export function placerNoms(points, { largeur, hauteur, caractere, ligne }) {
  const occupes = points.map(({ cle, x, y, rayon }) => ({ cle, x1: x - rayon, x2: x + rayon, y1: y - rayon, y2: y + rayon }));
  const libre = (zone, cle) =>
    zone.x1 >= 0 && zone.x2 <= largeur && zone.y1 >= 0 && zone.y2 <= hauteur
    && !occupes.some((autre) => autre.cle !== cle
      && zone.x1 < autre.x2 && zone.x2 > autre.x1 && zone.y1 < autre.y2 && zone.y2 > autre.y1);
  const noms = [];
  for (const { cle, nom, x, y, rayon } of points) {
    const longueur = nom.length * caractere;
    const ecart = rayon + 5;
    const essais = [
      { ancre: "start", x: x + ecart, y, x1: x + ecart, x2: x + ecart + longueur },
      { ancre: "end", x: x - ecart, y, x1: x - ecart - longueur, x2: x - ecart },
      ...[-1, 1].map((sens) => ({ ancre: "middle", x, y: y + sens * (rayon + ligne / 2), x1: x - longueur / 2, x2: x + longueur / 2 })),
    ].map((essai) => ({ ...essai, y1: essai.y - ligne / 2, y2: essai.y + ligne / 2 }));
    const choisi = essais.find((essai) => libre(essai, cle));
    if (!choisi) continue;
    occupes.push({ ...choisi, cle: `nom ${cle}` });
    noms.push({ cle, nom, x: choisi.x, y: choisi.y, ancre: choisi.ancre });
  }
  return noms;
}
