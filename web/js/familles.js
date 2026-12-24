// Regroupements de la page « Familles » : par branche (les quatre grands-parents) et par nom. Fonctions pures.

import { annee, sansAccents } from "./format.js";
import { ascendance, coteDe, generationDe } from "./parente.js";

const GENERATION_BRANCHES = 2; // les grands-parents
const TITRES_GENERATIONS = Object.freeze({ 2: "Grands-parents", 3: "Arrière-grands-parents" });

/**
 * Une branche par grand-parent connu. Un ancêtre commun à deux branches compte dans chacune.
 * @returns {{personne: object, cote: string, ids: number[], generations: [number, number[]][]}[]}
 *   `generations` : couples (génération, identifiants), de la plus proche à la plus ancienne
 */
export function branches(index, numeros) {
  const parNumero = new Map([...numeros].map(([id, numero]) => [numero, id]));
  return [4, 5, 6, 7].filter((tete) => parNumero.has(tete)).map((tete) => {
    const personne = index.parId.get(parNumero.get(tete));
    const dansLaBranche = [...ascendance(index, personne.id)].sort(([, a], [, b]) => a - b);
    const generations = new Map();
    for (const [id, numero] of dansLaBranche) {
      const generation = generationDe(numero) + GENERATION_BRANCHES;
      generations.set(generation, [...(generations.get(generation) || []), id]);
    }
    return { personne, cote: coteDe(tete), ids: dansLaBranche.map(([id]) => id), generations: [...generations] };
  });
}

export function titreGeneration(generation) {
  return TITRES_GENERATIONS[generation] ?? `Ancêtres à la ${generation}ᵉ génération`;
}

const reperes = (personne) => annee(personne.naissance_date) ?? annee(personne.deces_date);
const parAnciennete = (a, b) => (reperes(a) ?? Infinity) - (reperes(b) ?? Infinity);

/** Personnes regroupées par nom de famille ; celles sans nom viennent à la fin. */
export function parNom(personnes) {
  const groupes = new Map();
  for (const personne of personnes) {
    const cle = sansAccents(personne.nom).trim();
    groupes.set(cle, [...(groupes.get(cle) || []), personne]);
  }
  return [...groupes]
    .map(([cle, liste]) => ({
      cle,
      nom: cle ? liste[0].nom : "Nom inconnu",
      personnes: [...liste].sort(parAnciennete),
    }))
    .sort((a, b) => Number(!a.cle) - Number(!b.cle) || a.cle.localeCompare(b.cle, "fr"));
}

/** « de 1736 à 1908 », « 1736 », ou rien si aucune date n'est connue. */
export function periodeDuGroupe(personnes) {
  const annees = personnes.map(reperes).filter((an) => an !== null);
  if (!annees.length) return "";
  const [debut, fin] = [Math.min(...annees), Math.max(...annees)];
  return debut === fin ? String(debut) : `de ${debut} à ${fin}`;
}
