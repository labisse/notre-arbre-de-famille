// Page « Familles » : retrouver quelqu'un parmi beaucoup de noms, par branche ou par nom de famille.

import { h } from "./dom.js";
import { branches, parNom, periodeDuGroupe, titreGeneration } from "./familles.js";
import { chercherPersonnes, deNom, nomComplet, nomCourt, periodeDeVie, prenomUsuel } from "./format.js";
import { lienAvec } from "./parente.js";

export const CLE_SANS_NOM = "?";
const compter = (nombre) => `${nombre} personne${nombre > 1 ? "s" : ""}`;
const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);

function lignePersonne(personne, { index, numeros, surPersonne }) {
  const lien = lienAvec(index, index.racineId, personne.id, numeros);
  return h("li", {},
    h("button", { type: "button", classe: "proche", onclick: () => surPersonne(personne.id) },
      h("span", { classe: "proche__nom" }, nomComplet(personne)),
      h("span", { classe: "proche__detail" }, [periodeDeVie(personne), personne.naissance_lieu].filter(Boolean).join(" · ")),
      h("span", { classe: "proche__detail" }, lien ? majuscule(lien.libelle) : "")));
}

const listePersonnes = (personnes, contexte) =>
  h("ul", { classe: "familles__personnes" }, personnes.map((personne) => lignePersonne(personne, contexte)));

function carteBranche({ personne, cote, ids }, { index, surFamille }) {
  const membres = ids.map((id) => index.parId.get(id));
  return h("li", {},
    h("button", { type: "button", classe: `branche branche--${cote}`, onclick: () => surFamille(`branche/${personne.id}`) },
      h("span", { classe: "branche__cote" }, cote === "paternel" ? "Côté du père" : "Côté de la mère"),
      h("span", { classe: "branche__nom" }, `${prenomUsuel(personne)} ${personne.nom}`.trim() || nomComplet(personne)),
      h("span", { classe: "branche__detail" }, [compter(ids.length), periodeDuGroupe(membres)].filter(Boolean).join(", "))));
}

function boutonNom({ cle, nom, personnes }, surFamille) {
  return h("li", {},
    h("button", { type: "button", classe: "nom", "aria-label": `${nom}, ${compter(personnes.length)}`,
      onclick: () => surFamille(`nom/${encodeURIComponent(cle || CLE_SANS_NOM)}`) },
      h("span", {}, nom),
      h("span", { classe: "nom__compte" }, String(personnes.length))));
}

function sommaire(contexte) {
  const { index, numeros, surFamille } = contexte;
  const racine = index.parId.get(index.racineId);
  const groupes = parNom([...index.parId.values()]);
  const initiales = [...new Set(groupes.map(({ cle }) => (cle ? cle[0].toUpperCase() : "?")))];
  const desBranches = branches(index, numeros);
  return [
    h("h2", { tabIndex: -1 }, "Les familles de l'arbre"),
    h("p", { classe: "familles__intro" }, `${compter(index.parId.size)}, ${groupes.filter(({ cle }) => cle).length} noms de famille.`),
    desBranches.length > 0 && h("section", { "aria-labelledby": "titre-branches" },
      h("h3", { id: "titre-branches" }, `Les branches : les grands-parents ${deNom(nomCourt(racine))} et leurs ancêtres`),
      h("ul", { classe: "branches" }, desBranches.map((branche) => carteBranche(branche, contexte)))),
    h("section", { "aria-labelledby": "titre-noms" },
      h("h3", { id: "titre-noms" }, "Tous les noms, de A à Z"),
      initiales.map((initiale) => h("div", { classe: "lettre" },
        h("h4", { classe: "lettre__titre" }, initiale),
        h("ul", { classe: "noms" }, groupes
          .filter(({ cle }) => (cle ? cle[0].toUpperCase() : "?") === initiale)
          .map((groupe) => boutonNom(groupe, surFamille)))))),
  ];
}

function pageBranche(id, contexte) {
  const { index, numeros, surPersonne } = contexte;
  const branche = branches(index, numeros).find(({ personne }) => personne.id === id);
  if (!branche) return null;
  const racine = index.parId.get(index.racineId);
  const { personne, ids, generations } = branche;
  return [
    h("h2", { tabIndex: -1 }, `La branche ${deNom(nomComplet(personne))}`),
    h("p", { classe: "familles__intro" }, `${compter(ids.length)}, en remontant depuis ${nomCourt(racine)}.`),
    h("button", { type: "button", classe: "bouton bouton--principal", onclick: () => surPersonne(id) }, "Voir cette branche dans l'arbre"),
    generations.map(([generation, membres]) => h("section", {},
      h("h3", {}, generation === 2 ? "Au départ de la branche" : titreGeneration(generation)),
      listePersonnes(membres.map((membre) => index.parId.get(membre)), contexte))),
  ];
}

function pageNom(cle, contexte) {
  const groupe = parNom([...contexte.index.parId.values()]).find((autre) => (autre.cle || CLE_SANS_NOM) === cle);
  if (!groupe) return null;
  return [
    h("h2", { tabIndex: -1 }, groupe.cle ? `Famille ${groupe.nom}` : "Personnes dont le nom est inconnu"),
    h("p", { classe: "familles__intro" },
      [compter(groupe.personnes.length), periodeDuGroupe(groupe.personnes)].filter(Boolean).join(", "), "."),
    listePersonnes(groupe.personnes, contexte),
  ];
}

function pageRecherche(texte, contexte) {
  const trouvees = chercherPersonnes([...contexte.index.parId.values()], texte, Infinity);
  return [
    h("h2", { tabIndex: -1 }, `Recherche : « ${texte} »`),
    h("p", { classe: "familles__intro" }, trouvees.length ? `${compter(trouvees.length)}.` : "Personne ne porte ce nom dans l'arbre."),
    listePersonnes(trouvees, contexte),
  ];
}

/**
 * @param {HTMLElement} conteneur
 * @param {{index: object, numeros: Map<number, number>, page: {type: string, valeur: string} | null,
 *   surFamille: (page: string) => void, surPersonne: (id: number) => void}} options
 *   `page` : branche, nom ou recherche affichée ; null pour le sommaire
 */
export function dessinerFamilles(conteneur, { page, ...contexte }) {
  const pages = {
    branche: () => pageBranche(Number(page.valeur), contexte),
    nom: () => pageNom(page.valeur, contexte),
    recherche: () => pageRecherche(page.valeur, contexte),
  };
  const contenu = page ? pages[page.type]() : null;
  conteneur.replaceChildren(...(contenu
    ? [h("button", { type: "button", classe: "bouton", onclick: () => contexte.surFamille("") }, "← Toutes les familles"), ...contenu]
    : sommaire(contexte)).flat(Infinity).filter(Boolean));
}
