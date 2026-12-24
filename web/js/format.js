// Mise en mots des données : noms, dates en toutes lettres, statuts de preuve.

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/** Noms des mois, de janvier à décembre. */
export const NOMS_MOIS = Object.freeze([...MOIS]);

/** Libellés des quatre statuts de preuve. */
export const STATUTS = Object.freeze({
  verifie: {
    libelle: "Vérifié sur les registres",
    icone: "✓",
    explication: "Cette information a été lue sur un acte d'époque.",
  },
  famille: {
    libelle: "Connu par la famille",
    icone: "♥",
    explication: "Cette information vient de la mémoire de la famille.",
  },
  arbre_en_ligne: {
    libelle: "D'après un arbre en ligne",
    icone: "?",
    explication: "Repris du travail d'un autre généalogiste, pas encore vérifié sur un acte.",
  },
  a_completer: {
    libelle: "À compléter",
    icone: "…",
    explication: "Il manque encore des informations sur cette personne.",
  },
});

/** Libellés des types de document. */
export const TYPES_SOURCE = Object.freeze({
  acte_naissance: "Acte de naissance",
  acte_bapteme: "Acte de baptême",
  acte_mariage: "Acte de mariage",
  acte_deces: "Acte de décès",
  acte_sepulture: "Acte de sépulture",
  recensement: "Recensement",
  fiche_matricule: "Fiche matricule militaire",
  fichier_deces_insee: "Fichier des décès (INSEE)",
  arbre_en_ligne: "Arbre en ligne",
  temoignage_famille: "Témoignage de la famille",
  autre: "Autre document",
});

/** Libellés des liens de famille. */
export const LIBELLES_LIEN = Object.freeze({
  pere: "le père",
  mere: "la mère",
  conjoint: "un conjoint",
  enfant: "un enfant",
});

/** Choisit la forme accordée selon le sexe de la personne. */
export function accord(personne, masculin, feminin, neutre = `${masculin}(e)`) {
  if (personne.sexe === "H") return masculin;
  if (personne.sexe === "F") return feminin;
  return neutre;
}

/** Premier prénom, celui qu'on emploie dans les phrases. */
export function prenomUsuel(personne) {
  return personne.prenoms.split(/\s+/)[0] || "";
}

/** Prénom usuel, ou nom complet si le prénom est inconnu. */
export function nomCourt(personne) {
  return prenomUsuel(personne) || nomComplet(personne);
}

/** Prénoms et nom en capitales, ou « Personne sans nom ». */
export function nomComplet(personne) {
  const morceaux = [personne.prenoms, personne.nom.toUpperCase()].filter(Boolean);
  return morceaux.join(" ") || "Personne sans nom";
}

/** « de Camille », « d'Odette » : gère l'élision devant une voyelle ou un h. */
export function deNom(texte) {
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(texte) ? `d'${texte}` : `de ${texte}`;
}

/** « 1931-04-12 » vers { annee, mois, jour }. */
export function decouperDate(date) {
  if (!date) return null;
  const [annee, mois, jour] = date.split("-").map(Number);
  return { annee, mois: mois || null, jour: jour || null };
}

/** { annee, mois, jour } vers « 1931-04-12 », sans les parties inconnues. */
export function assemblerDate({ annee, mois, jour }) {
  if (!annee) return null;
  const deux = (nombre) => String(nombre).padStart(2, "0");
  if (!mois) return String(annee);
  return jour ? `${annee}-${deux(mois)}-${deux(jour)}` : `${annee}-${deux(mois)}`;
}

const PREFIXES_PRECISION = [
  [/^(vers|environ|env\.|v\.)\s*/, "vers"],
  [/^(avant|av\.)\s*/, "avant"],
  [/^(apres|ap\.)\s*/, "apres"],
];

function partiesDeDate(texte) {
  const iso = texte.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (iso) return { annee: Number(iso[1]), mois: Number(iso[2]), jour: iso[3] ? Number(iso[3]) : null };
  const chiffres = texte.match(/^(?:(?:(\d{1,2})[/. -])?(\d{1,2})[/. -])?(\d{4})$/);
  if (chiffres) {
    return { annee: Number(chiffres[3]), mois: chiffres[2] ? Number(chiffres[2]) : null, jour: chiffres[1] ? Number(chiffres[1]) : null };
  }
  const lettres = texte.match(/^(?:(\d{1,2}) )?([a-z]+) (\d{4})$/);
  const mois = lettres ? NOMS_MOIS.findIndex((nom) => sansAccents(nom) === lettres[2]) + 1 : 0;
  return mois ? { annee: Number(lettres[3]), mois, jour: lettres[1] ? Number(lettres[1]) : null } : null;
}

/**
 * Comprend une date écrite comme on l'écrit à la main : « 1948 », « 03/02/1948 », « 12 avril 1931 », « vers 1920 ».
 * @param {string} texte
 * @returns {{ date: string|null, precision: string }|null} null si la date n'est pas comprise ; date nulle si le texte est vide
 */
export function lireDateLibre(texte) {
  let reste = sansAccents(String(texte ?? "")).trim().replace(/\s+/g, " ");
  if (!reste) return { date: null, precision: "exacte" };
  const prefixe = PREFIXES_PRECISION.find(([motif]) => motif.test(reste));
  if (prefixe) reste = reste.replace(prefixe[0], "");
  const parties = partiesDeDate(reste.replace(/^1er\b/, "1"));
  if (!parties) return null;
  const { mois, jour } = parties;
  if ((mois !== null && (mois < 1 || mois > 12)) || (jour !== null && (jour < 1 || jour > 31))) return null;
  return { date: assemblerDate(parties), precision: prefixe ? prefixe[1] : "exacte" };
}

/** Année d'une date partielle, ou null. */
export function annee(date) {
  return date ? Number(date.slice(0, 4)) : null;
}

/** « 1836-03-20 » -> « le 20 mars 1836 » ; « 1836 », « vers » -> « vers 1836 ». */
export function dateLongue(date, precision = "exacte") {
  const parties = decouperDate(date);
  if (!parties) return "";
  const { annee: an, mois, jour } = parties;
  let coeur = String(an);
  if (mois) coeur = `${MOIS[mois - 1]} ${an}`;
  if (jour) coeur = `le ${jour === 1 ? "1er" : jour} ${coeur}`;
  const mots = { vers: "vers", avant: "avant", apres: "après" };
  if (mots[precision]) return `${mots[precision]} ${coeur}`;
  return jour ? coeur : `en ${coeur}`;
}

const MOTS_PRECISION = Object.freeze({ exacte: "en", vers: "vers", avant: "avant", apres: "après" });
const ABREVIATIONS_PRECISION = Object.freeze({ exacte: "", vers: "v. ", avant: "av. ", apres: "ap. " });

/** Résumé court pour les cartes de l'arbre : « 1834 – 1902 », « née en 1931 », « né vers 1834 ». */
export function periodeDeVie(personne) {
  const naissance = annee(personne.naissance_date);
  const deces = annee(personne.deces_date);
  if (naissance !== null && deces !== null) {
    const debut = `${ABREVIATIONS_PRECISION[personne.naissance_precision]}${naissance}`;
    return `${debut} – ${ABREVIATIONS_PRECISION[personne.deces_precision]}${deces}`;
  }
  if (naissance !== null) {
    return `${accord(personne, "né", "née")} ${MOTS_PRECISION[personne.naissance_precision]} ${naissance}`;
  }
  if (deces !== null) {
    return `${accord(personne, "mort", "morte")} ${MOTS_PRECISION[personne.deces_precision]} ${deces}`;
  }
  return "";
}

/**
 * Lieu de naissance pour les cartes de l'arbre : « née à Cholet ». Vide si la commune n'est pas renseignée.
 * @param {{sexe: string, naissance_lieu?: string | null}} personne
 * @returns {string}
 */
export function lieuDeNaissance(personne) {
  const lieu = (personne.naissance_lieu ?? "").trim();
  return lieu ? `${accord(personne, "né", "née")} à ${lieu}` : "";
}

function phraseEvenement(verbe, date, precision, lieu) {
  if (!date && !lieu) return "";
  const morceaux = [verbe];
  if (date) morceaux.push(dateLongue(date, precision));
  if (lieu) morceaux.push(`à ${lieu}`);
  return morceaux.join(" ");
}

/** « Née le 12 avril 1931 à Cholet ». */
export function phraseNaissance(personne) {
  return phraseEvenement(
    accord(personne, "Né", "Née"),
    personne.naissance_date,
    personne.naissance_precision,
    personne.naissance_lieu,
  );
}

/** « Décédée le 1er mai 1992 à Angers, à 61 ans ». */
export function phraseDeces(personne) {
  const phrase = phraseEvenement(
    accord(personne, "Décédé", "Décédée"),
    personne.deces_date,
    personne.deces_precision,
    personne.deces_lieu,
  );
  const age = ageAuDeces(personne);
  return phrase && age !== null ? `${phrase}, à ${age} an${age > 1 ? "s" : ""}` : phrase;
}

/** Âge au décès, seulement si les deux dates sont complètes et exactes. */
export function ageAuDeces(personne) {
  const naissance = decouperDate(personne.naissance_date);
  const deces = decouperDate(personne.deces_date);
  const exactes = personne.naissance_precision === "exacte" && personne.deces_precision === "exacte";
  if (!naissance?.jour || !deces?.jour || !exactes) return null;
  const anniversairePasse =
    deces.mois > naissance.mois || (deces.mois === naissance.mois && deces.jour >= naissance.jour);
  return deces.annee - naissance.annee - (anniversairePasse ? 0 : 1);
}

/**
 * Nom du site d'un lien, pour que l'on sache où mène un document avant de l'ouvrir.
 * @param {string} url
 * @returns {string}
 */
export function domaineDe(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "un site inconnu";
  }
}

/** Compare sans tenir compte des accents ni des majuscules. */
export function sansAccents(texte) {
  return texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Personnes dont le nom contient tous les mots saisis : débuts de mots d'abord, puis les plus proches de nous. */
export function chercherPersonnes(personnes, saisie, limite = 8) {
  const mots = sansAccents(saisie).split(/\s+/).filter(Boolean);
  if (!mots.length) return [];
  const trouvees = personnes.flatMap((personne) => {
    const cible = sansAccents(`${personne.prenoms} ${personne.nom}`);
    if (!mots.every((mot) => cible.includes(mot))) return [];
    const morceaux = cible.split(/[\s'-]+/);
    const debutDeMot = mots.every((mot) => morceaux.some((morceau) => morceau.startsWith(mot)));
    return [{ personne, rang: debutDeMot ? 0 : 1, an: annee(personne.naissance_date) ?? annee(personne.deces_date) ?? 0 }];
  });
  return trouvees
    .sort((a, b) => a.rang - b.rang || b.an - a.an)
    .slice(0, limite)
    .map(({ personne }) => personne);
}

/** Question posée avant de retirer un parent : qui est concerné, et comment refaire le lien. */
export function questionRetraitParent(enfant, parent, role) {
  const [possessif, article] = role === "pere" ? ["son père", "le père"] : ["sa mère", "la mère"];
  return {
    titre: `Retirer le lien avec ${possessif} ?`,
    message: `${nomComplet(parent)} ne sera plus ${article} ${deNom(nomComplet(enfant))}. `
      + `Les deux fiches restent dans l'arbre. Pour refaire le lien : « Ajouter ${possessif} ».`,
  };
}
