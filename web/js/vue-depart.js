// Écran « Famille proche » : saisir d'un coup le point de départ, ses parents et ses grands-parents.
// Les places déjà occupées dans l'arbre sont montrées, pas modifiables ici.

import { ErreurApi } from "./api.js";
import { champBoutons, champTexte } from "./dialogue.js";
import { h, remplir } from "./dom.js";
import { deNom, lireDateLibre, nomComplet, periodeDeVie, prenomUsuel } from "./format.js";
import { familleProche } from "./parente.js";

const SECTIONS = [
  { titre: null, places: [{ cle: "moi", vous: "Vous", lien: null, cote: null }] },
  {
    titre: "Les parents",
    places: [
      { cle: "pere", vous: "Votre père", lien: "Père", cote: "paternel" },
      { cle: "mere", vous: "Votre mère", lien: "Mère", cote: "maternel" },
    ],
  },
  {
    titre: "Les grands-parents, côté du père",
    places: [
      { cle: "pere_pere", vous: "Votre grand-père paternel", lien: "Grand-père paternel", cote: "paternel" },
      { cle: "pere_mere", vous: "Votre grand-mère paternelle", lien: "Grand-mère paternelle", cote: "paternel" },
    ],
  },
  {
    titre: "Les grands-parents, côté de la mère",
    places: [
      { cle: "mere_pere", vous: "Votre grand-père maternel", lien: "Grand-père maternel", cote: "maternel" },
      { cle: "mere_mere", vous: "Votre grand-mère maternelle", lien: "Grand-mère maternelle", cote: "maternel" },
    ],
  },
];

// Le nom de famille se transmet le plus souvent par le père : on le propose, sans l'imposer.
const NOM_TRANSMIS = { "moi.nom": "pere.nom", "pere.nom": "pere_pere.nom", "mere.nom": "mere_pere.nom" };
const TEXTES = ["prenoms", "nom", "naissance", "naissance_lieu", "deces", "deces_lieu"];
const EXEMPLE_DATE = "1948 ou 03/02/1948";

function libelleDe(place, racine) {
  if (!racine) return place.vous;
  if (!place.lien) return "Point de départ";
  return `${place.lien} ${deNom(prenomUsuel(racine) || nomComplet(racine))}`;
}

function blocOccupe(libelle, place, occupant) {
  return h(
    "div",
    { classe: "depart__personne depart__personne--occupee", "data-cote": place.cote },
    h("h4", { classe: "depart__nom" }, libelle),
    h("p", {}, h("strong", {}, nomComplet(occupant)), [periodeDeVie(occupant), "déjà dans l'arbre"].filter(Boolean).map((texte) => ` · ${texte}`)),
  );
}

function blocLibre(libelle, place) {
  const nom = (champ) => `${place.cle}.${champ}`;
  const enVie = place.cle === "moi";
  const blocDeces = h(
    "div",
    { classe: "depart__champs", hidden: enVie },
    champTexte(nom("deces"), "Décès", "", { exemple: EXEMPLE_DATE }),
    champTexte(nom("deces_lieu"), "Lieu du décès", "", { exemple: "Angers" }),
  );
  const caseVivant = h("input", {
    type: "checkbox",
    name: nom("vivant"),
    checked: enVie,
    onchange: (evenement) => {
      blocDeces.hidden = evenement.target.checked;
    },
  });
  return h(
    "fieldset",
    { classe: "depart__personne", "data-cote": place.cote },
    h("legend", { classe: "depart__nom" }, libelle),
    h("div", { classe: "depart__champs" },
      champTexte(nom("prenoms"), "Prénoms", "", { exemple: "Le prénom usuel en premier" }),
      champTexte(nom("nom"), "Nom de naissance")),
    place.cle === "moi" && champBoutons(nom("sexe"), "C'est…", [["H", "Un homme"], ["F", "Une femme"]], null),
    h("div", { classe: "depart__champs" },
      champTexte(nom("naissance"), "Naissance", "", { exemple: EXEMPLE_DATE }),
      champTexte(nom("naissance_lieu"), "Lieu de naissance", "", { exemple: "Cholet" })),
    h("label", { classe: "choix choix--case" }, caseVivant, h("span", {}, "En vie")),
    blocDeces,
  );
}

function lireDate(formulaire, place, champ, libelle) {
  const saisie = formulaire.elements[`${place}.${champ}`];
  const lue = lireDateLibre(saisie.value);
  if (!lue) {
    throw new ErreurApi(
      `${libelle} : la date « ${saisie.value.trim()} » n'est pas comprise. Écrivez par exemple 1948, 03/02/1948 ou « vers 1920 ».`,
      saisie.name,
    );
  }
  return lue;
}

/** Fiche d'une place, ou null si rien n'y a été écrit. */
function lireBloc(formulaire, place, libelle) {
  const valeur = (champ) => formulaire.elements[`${place}.${champ}`].value.trim();
  // Un nom seulement proposé par l'écran ne suffit pas à créer une personne.
  const nomPropose = formulaire.elements[`${place}.nom`].dataset.propose === "oui";
  if (TEXTES.every((champ) => !valeur(champ) || (champ === "nom" && nomPropose))) return null;
  const vivant = formulaire.elements[`${place}.vivant`].checked;
  const naissance = lireDate(formulaire, place, "naissance", libelle);
  const deces = vivant ? { date: null, precision: "exacte" } : lireDate(formulaire, place, "deces", libelle);
  return {
    prenoms: valeur("prenoms"),
    nom: valeur("nom"),
    ...(place === "moi" ? { sexe: formulaire.elements["moi.sexe"].value || "?" } : {}),
    naissance_date: naissance.date,
    naissance_precision: naissance.precision,
    naissance_lieu: valeur("naissance_lieu"),
    vivant,
    deces_date: deces.date,
    deces_precision: deces.precision,
    deces_lieu: vivant ? "" : valeur("deces_lieu"),
  };
}

function lireFamille(formulaire, libres) {
  const personnes = {};
  for (const { place, libelle } of libres) {
    const fiche = lireBloc(formulaire, place.cle, libelle);
    if (fiche) personnes[place.cle] = fiche;
  }
  if (!Object.keys(personnes).length) {
    throw new ErreurApi("Remplissez au moins une personne avant d'enregistrer.", `${libres[0].place.cle}.prenoms`);
  }
  return personnes;
}

function proposerNom(formulaire, origine) {
  const suivant = formulaire.elements[NOM_TRANSMIS[origine.name]];
  if (!suivant || suivant.value.trim() || !origine.value.trim()) return;
  suivant.value = origine.value.trim();
  suivant.dataset.propose = "oui";
  proposerNom(formulaire, suivant);
}

/**
 * Affiche l'écran de saisie groupée.
 * @param {HTMLElement} conteneur
 * @param {{ index: object, surEnregistrement: (personnes: object) => Promise<void>, surAnnulation: () => void }} options
 */
export function dessinerDepart(conteneur, { index, surEnregistrement, surAnnulation }) {
  const occupants = familleProche(index);
  const racine = occupants.moi;
  const libres = [];
  const sections = SECTIONS.map(({ titre, places }) =>
    h("section", { classe: "depart__section" },
      titre && h("h3", {}, titre),
      h("div", { classe: places.length > 1 ? "depart__rangee" : "depart__rangee depart__rangee--seule" },
        places.map((place) => {
          const libelle = libelleDe(place, racine);
          if (occupants[place.cle]) return blocOccupe(libelle, place, occupants[place.cle]);
          libres.push({ place, libelle });
          return blocLibre(libelle, place);
        }))));

  const entete = h("header", { classe: "depart__entete" },
    h("h2", {}, racine ? "Compléter la famille proche" : "Votre famille proche"),
    h("p", {}, "Remplissez ce que vous savez et laissez le reste vide : tout pourra être complété ensuite, fiche par fiche."),
    h("p", { classe: "depart__astuce" }, "Pour une date, l'année seule suffit. Vous pouvez aussi écrire 03/02/1948, ou « vers 1920 »."));
  if (!libres.length) {
    remplir(conteneur, entete, sections,
      h("p", { classe: "depart__complet" }, "Toute la famille proche est déjà dans l'arbre. Pour la modifier, ouvrez la fiche de la personne."),
      h("div", { classe: "depart__actions" }, h("button", { type: "button", classe: "bouton", onclick: surAnnulation }, "Retour à l'arbre")));
    return;
  }

  const erreur = h("p", { classe: "dialogue__erreur", role: "alert", hidden: true });
  const annuler = h("button", { type: "button", classe: "bouton", onclick: surAnnulation }, "Annuler");
  const valider = h("button", { type: "submit", classe: "bouton bouton--principal" }, "Enregistrer la famille");
  const formulaire = h(
    "form",
    {
      classe: "depart__formulaire",
      novalidate: true,
      oninput: (evenement) => {
        delete evenement.target.dataset.propose; // la personne a écrit elle-même dans ce champ
      },
      onchange: (evenement) => proposerNom(formulaire, evenement.target),
      onsubmit: async (evenement) => {
        evenement.preventDefault();
        erreur.hidden = true;
        valider.disabled = true;
        annuler.disabled = true;
        try {
          await surEnregistrement(lireFamille(formulaire, libres));
        } catch (probleme) {
          erreur.textContent = probleme instanceof Error ? probleme.message : "Une erreur est survenue.";
          erreur.hidden = false;
          const champ = probleme instanceof ErreurApi && probleme.champ ? probleme.champ : "";
          const saisie = formulaire.elements[champ] ?? formulaire.elements[champ.replace(/_date$/, "")];
          if (saisie instanceof HTMLElement) saisie.focus();
          else erreur.scrollIntoView({ block: "center" });
        } finally {
          valider.disabled = false;
          annuler.disabled = false;
        }
      },
    },
    sections,
    erreur,
    h("div", { classe: "depart__actions" }, annuler, valider),
  );
  remplir(conteneur, entete, formulaire);
}
