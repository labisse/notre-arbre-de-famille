// Liens de parenté : index de l'arbre, numérotation des ancêtres, libellés en français.

import { annee } from "./format.js";

/** Prépare les accès rapides : personne par identifiant, enfants, conjoints. */
export function indexer(arbre) {
  const parId = new Map(arbre.personnes.map((personne) => [personne.id, personne]));
  const enfants = new Map();
  const conjoints = new Map();
  const ajouter = (table, cle, valeur) => table.set(cle, [...(table.get(cle) || []), valeur]);
  for (const personne of arbre.personnes) {
    for (const parentId of new Set([personne.pere_id, personne.mere_id])) {
      if (parentId !== null && parId.has(parentId)) ajouter(enfants, parentId, personne.id);
    }
  }
  const parNaissance = (a, b) =>
    (annee(parId.get(a).naissance_date) ?? Infinity) - (annee(parId.get(b).naissance_date) ?? Infinity);
  for (const [parentId, liste] of enfants) enfants.set(parentId, [...liste].sort(parNaissance));
  for (const union of arbre.unions) {
    ajouter(conjoints, union.personne1_id, { id: union.personne2_id, union });
    ajouter(conjoints, union.personne2_id, { id: union.personne1_id, union });
  }
  return { parId, enfants, conjoints, racineId: arbre.racine_id ?? null };
}

/**
 * Qui occupe chaque place autour du point de départ : lui-même, ses parents, ses grands-parents.
 * @returns {Record<string, object|null>}
 */
export function familleProche(index) {
  const parent = (personne, role) => (personne ? index.parId.get(personne[`${role}_id`]) ?? null : null);
  const moi = index.parId.get(index.racineId) ?? null;
  const pere = parent(moi, "pere");
  const mere = parent(moi, "mere");
  return {
    moi,
    pere,
    mere,
    pere_pere: parent(pere, "pere"),
    pere_mere: parent(pere, "mere"),
    mere_pere: parent(mere, "pere"),
    mere_mere: parent(mere, "mere"),
  };
}

/** Identifiants des parents connus d'une personne (zéro, un ou deux). */
export function parentsDe(index, id) {
  const personne = index.parId.get(id);
  if (!personne) return [];
  return [personne.pere_id, personne.mere_id].filter((parentId) => parentId !== null && index.parId.has(parentId));
}

/**
 * Numérote les ancêtres (numéros Sosa) : 1 pour le point de départ,
 * 2n pour le père de n, 2n + 1 pour sa mère.
 */
export function ascendance(index, racineId) {
  const numeros = new Map();
  if (!index.parId.has(racineId)) return numeros;
  let courants = [[racineId, 1]];
  while (courants.length) {
    const suivants = [];
    for (const [id, numero] of courants) {
      if (numeros.has(id)) continue;
      numeros.set(id, numero);
      const personne = index.parId.get(id);
      if (personne.pere_id !== null && index.parId.has(personne.pere_id)) suivants.push([personne.pere_id, numero * 2]);
      if (personne.mere_id !== null && index.parId.has(personne.mere_id)) {
        suivants.push([personne.mere_id, numero * 2 + 1]);
      }
    }
    courants = suivants;
  }
  return numeros;
}

/** Génération d'un numéro Sosa : 1 donne 0, 2 et 3 donnent 1, etc. */
export function generationDe(numero) {
  return Math.floor(Math.log2(numero));
}

/** Côté paternel ou maternel d'un ancêtre, d'après son numéro. */
export function coteDe(numero) {
  const generation = generationDe(numero);
  if (generation < 1) return null;
  return Math.floor(numero / 2 ** (generation - 1)) === 2 ? "paternel" : "maternel";
}

/** Frères et sœurs, demi-frères et demi-sœurs compris. */
export function fratrie(index, id) {
  const freresEtSoeurs = new Set();
  for (const parentId of parentsDe(index, id)) {
    for (const enfantId of index.enfants.get(parentId) || []) {
      if (enfantId !== id) freresEtSoeurs.add(enfantId);
    }
  }
  return [...freresEtSoeurs];
}

function selonSexe(personne, masculin, feminin, neutre) {
  if (personne.sexe === "H") return masculin;
  if (personne.sexe === "F") return feminin;
  return neutre;
}

function libelleAncetre(personne, generation, cote) {
  if (generation === 1) return selonSexe(personne, "père", "mère", "parent");
  if (generation > 4) return `ancêtre à la ${generation}ᵉ génération, côté ${cote}`;
  const base = selonSexe(personne, "grand-père", "grand-mère", "grand-parent");
  const accordCote = personne.sexe === "F" ? `${cote}le` : cote;
  return `${"arrière-".repeat(generation - 2)}${base} ${accordCote}`;
}

function libelleDescendant(personne, profondeur) {
  if (profondeur === 1) return selonSexe(personne, "fils", "fille", "enfant");
  if (profondeur > 3) return selonSexe(personne, "descendant", "descendante", "descendant");
  const base = selonSexe(personne, "petit-fils", "petite-fille", "petit-enfant");
  return `${"arrière-".repeat(profondeur - 2)}${base}`;
}

function libelleCollateral(personne, generation, cote) {
  if (generation === 0) return selonSexe(personne, "frère", "sœur", "frère ou sœur");
  if (generation > 3) return `${selonSexe(personne, "frère", "sœur", "frère ou sœur")} d'un ancêtre, côté ${cote}`;
  const base = selonSexe(personne, "oncle", "tante", "oncle ou tante");
  const prefixes = ["", "grand-", "arrière-grand-"];
  const accordCote = personne.sexe === "F" ? `${cote}le` : cote;
  return `${prefixes[generation - 1]}${base} ${accordCote}`;
}

function profondeurDescendant(index, racineId, cibleId) {
  let courants = [racineId];
  const vus = new Set(courants);
  for (let profondeur = 1; courants.length; profondeur += 1) {
    const suivants = courants.flatMap((id) => index.enfants.get(id) || []).filter((id) => !vus.has(id));
    if (suivants.includes(cibleId)) return profondeur;
    suivants.forEach((id) => vus.add(id));
    courants = suivants;
  }
  return null;
}

/**
 * Lien de parenté entre le point de départ et une personne.
 * Renvoie `{ libelle, cote, numero }` ou null si le lien n'est pas simple à nommer.
 */
export function lienAvec(index, racineId, cibleId, numeros = ascendance(index, racineId)) {
  const cible = index.parId.get(cibleId);
  if (!cible || !index.parId.has(racineId)) return null;
  if (cibleId === racineId) return { libelle: "point de départ de l'arbre", cote: null, numero: 1 };

  if (numeros.has(cibleId)) {
    const numero = numeros.get(cibleId);
    const cote = coteDe(numero);
    return { libelle: libelleAncetre(cible, generationDe(numero), cote), cote, numero };
  }
  const profondeur = profondeurDescendant(index, racineId, cibleId);
  if (profondeur !== null) return { libelle: libelleDescendant(cible, profondeur), cote: null, numero: null };
  if ((index.conjoints.get(racineId) || []).some((conjoint) => conjoint.id === cibleId)) {
    return { libelle: selonSexe(cible, "époux", "épouse", "conjoint"), cote: null, numero: null };
  }
  // Frères et sœurs du point de départ ou d'un de ses ancêtres : on prend l'ancêtre le plus proche.
  const prochesAncetres = fratrie(index, cibleId)
    .filter((id) => numeros.has(id))
    .sort((a, b) => numeros.get(a) - numeros.get(b));
  if (prochesAncetres.length) {
    const numero = numeros.get(prochesAncetres[0]);
    const cote = coteDe(numero);
    return { libelle: libelleCollateral(cible, generationDe(numero), cote), cote, numero: null };
  }
  const parentsFratrie = new Set(fratrie(index, racineId));
  if (parentsDe(index, cibleId).some((id) => parentsFratrie.has(id))) {
    return { libelle: selonSexe(cible, "neveu", "nièce", "neveu ou nièce"), cote: null, numero: null };
  }
  return null;
}

/**
 * Chemin le plus court du point de départ à une personne, de proche en proche.
 * À longueur égale, on passe par les parents, puis les enfants, puis les conjoints.
 * @returns {{id: number, lien: string|null}[] | null} `lien` : ce que la personne est pour la précédente ; null sans lien connu
 */
export function chemin(index, racineId, cibleId) {
  if (!index.parId.has(racineId) || !index.parId.has(cibleId)) return null;
  const voisins = (id) => {
    const { pere_id: pereId, mere_id: mereId } = index.parId.get(id);
    return [
      [pereId, () => "son père"],
      [mereId, () => "sa mère"],
      ...(index.enfants.get(id) || []).map((enfantId) => [enfantId, (p) => selonSexe(p, "son fils", "sa fille", "son enfant")]),
      ...(index.conjoints.get(id) || []).map((conjoint) => [conjoint.id, (p) => selonSexe(p, "son mari", "sa femme", "son conjoint")]),
    ].filter(([voisinId]) => index.parId.has(voisinId));
  };
  const venuDe = new Map([[racineId, null]]);
  const file = [racineId];
  for (const id of file) { // la file s'allonge pendant le parcours : on explore de proche en proche
    if (id === cibleId) break;
    for (const [voisinId, nommer] of voisins(id)) {
      if (venuDe.has(voisinId)) continue;
      venuDe.set(voisinId, { id, lien: nommer(index.parId.get(voisinId)) });
      file.push(voisinId);
    }
  }
  if (!venuDe.has(cibleId)) return null;
  const remonter = (id) => {
    const etape = venuDe.get(id);
    return etape ? [...remonter(etape.id), { id, lien: etape.lien }] : [{ id, lien: null }];
  };
  return remonter(cibleId);
}
