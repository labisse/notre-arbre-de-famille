// Fiche d'une personne : qui elle est, sa famille proche, les documents et les souvenirs.

import { h, remplir } from "./dom.js";
import {
  dateLongue, deNom, domaineDe, nomComplet, nomCourt, periodeDeVie, phraseDeces, phraseNaissance, STATUTS, TYPES_SOURCE,
} from "./format.js";
import { imageActe } from "./image-acte.js";
import { chemin, fratrie, lienAvec, parentsDe } from "./parente.js";

function boutonPersonne(personne, precision, surChoix) {
  return h(
    "li",
    {},
    h(
      "button",
      { type: "button", classe: "proche", onclick: () => surChoix(personne.id) },
      h("span", { classe: "proche__nom" }, nomComplet(personne)),
      h("span", { classe: "proche__detail" }, [precision, periodeDeVie(personne)].filter(Boolean).join(" · ")),
    ),
  );
}

/** Bouton qui déplie le chemin, de proche en proche, entre le point de départ et la personne. */
function cheminDepuis(racine, personne, index, surChoix) {
  const etapes = racine ? chemin(index, racine.id, personne.id) : null;
  if (!etapes || etapes.length < 3) return null; // un proche direct : la phrase au-dessus suffit
  return h("details", { classe: "chemin" },
    h("summary", { classe: "bouton" }, `Le chemin depuis ${nomCourt(racine)}`),
    h("ol", { classe: "proches chemin__etapes" }, etapes.map(({ id, lien }) => {
      const etape = index.parId.get(id);
      return h("li", {},
        h("button", { type: "button", classe: "proche", "aria-current": id === personne.id ? "true" : null, onclick: () => surChoix(id) },
          lien && h("span", { classe: "proche__detail" }, lien),
          h("span", { classe: "proche__nom" }, nomComplet(etape))));
    })));
}

function groupeProches(titre, elements) {
  if (!elements.length) return null;
  return h("div", { classe: "fiche__groupe" }, h("h3", {}, titre), h("ul", { classe: "proches" }, elements));
}

function sectionFamille(personne, index, surChoix) {
  const parents = parentsDe(index, personne.id).map((id) => {
    const parent = index.parId.get(id);
    return boutonPersonne(parent, id === personne.pere_id ? "son père" : "sa mère", surChoix);
  });
  const conjoints = (index.conjoints.get(personne.id) || [])
    .filter((conjoint) => index.parId.has(conjoint.id))
    .map(({ id, union }) => {
      const mariage = union.date ? `mariage ${dateLongue(union.date, union.precision)}` : "";
      return boutonPersonne(index.parId.get(id), mariage, surChoix);
    });
  const enfants = (index.enfants.get(personne.id) || []).map((id) => boutonPersonne(index.parId.get(id), "", surChoix));
  const freresEtSoeurs = fratrie(index, personne.id).map((id) => boutonPersonne(index.parId.get(id), "", surChoix));
  const groupes = [
    groupeProches("Ses parents", parents),
    groupeProches(conjoints.length > 1 ? "Ses conjoints" : "Son conjoint", conjoints),
    groupeProches("Ses enfants", enfants),
    groupeProches("Ses frères et sœurs", freresEtSoeurs),
  ].filter(Boolean);
  if (!groupes.length) return null;
  return h("section", { classe: "fiche__section" }, h("h2", {}, "Sa famille"), groupes);
}

function sectionSources(detail, mode, actions) {
  if (!detail.sources.length) return null;
  const lignes = detail.sources.map((source) =>
    h(
      "li",
      { classe: "source" },
      h("p", { classe: "source__type" }, TYPES_SOURCE[source.type] || "Document"),
      h("p", { classe: "source__titre" }, source.titre),
      source.reference && h("p", { classe: "source__reference" }, source.reference),
      source.transcription && h("blockquote", { classe: "source__transcription" }, source.transcription),
      imageActe(source),
      source.url &&
        h("a", { classe: "bouton bouton--lien", href: source.url, target: "_blank", rel: "noopener noreferrer" },
          `Voir le document (ouvre ${domaineDe(source.url)})`),
      mode === "gestion" &&
        h("button", { type: "button", classe: "bouton bouton--discret", onclick: () => actions.supprimerSource(source) }, "Retirer ce document"),
    ),
  );
  return h("section", { classe: "fiche__section" }, h("h2", {}, "Les documents"), h("ul", { classe: "sources" }, lignes));
}

function sectionSouvenirs(detail) {
  const publies = detail.souvenirs.filter((souvenir) => souvenir.statut === "publie" && souvenir.type === "souvenir");
  if (!publies.length) return null;
  return h(
    "section",
    { classe: "fiche__section" },
    h("h2", {}, "Souvenirs de famille"),
    publies.map((souvenir) =>
      h("figure", { classe: "souvenir" },
        h("blockquote", {}, souvenir.texte),
        souvenir.auteur && h("figcaption", {}, `Raconté par ${souvenir.auteur}`)),
    ),
  );
}

function actionsFamille(personne, actions) {
  return h(
    "section",
    { classe: "fiche__section fiche__actions" },
    h("h2", {}, "Un souvenir à partager ?"),
    h("button", { type: "button", classe: "bouton bouton--principal", onclick: () => actions.laisserSouvenir(personne, "souvenir") },
      "Raconter un souvenir"),
    h("button", { type: "button", classe: "bouton", onclick: () => actions.laisserSouvenir(personne, "correction") },
      "Signaler une erreur"),
  );
}

function actionsGestion(personne, estRacine, actions) {
  const bouton = (libelle, action, classe = "bouton") => h("button", { type: "button", classe, onclick: action }, libelle);
  return h(
    "section",
    { classe: "fiche__section fiche__actions fiche__actions--gestion" },
    h("h2", {}, "Compléter l'arbre"),
    bouton("Modifier cette fiche", () => actions.modifier(personne), "bouton bouton--principal"),
    personne.pere_id === null && bouton("Ajouter son père", () => actions.ajouterProche(personne, "pere")),
    personne.mere_id === null && bouton("Ajouter sa mère", () => actions.ajouterProche(personne, "mere")),
    bouton("Ajouter un conjoint", () => actions.ajouterProche(personne, "conjoint")),
    bouton("Ajouter un enfant", () => actions.ajouterProche(personne, "enfant")),
    bouton("Ajouter un document (acte, recensement…)", () => actions.ajouterSource(personne)),
    !personne.vivant && !personne.deces_date &&
      bouton("Chercher dans le fichier des décès (depuis 1970)", () => actions.rechercherDeces(personne)),
    !estRacine && bouton("En faire le point de départ de l'arbre", () => actions.definirRacine(personne)),
    personne.pere_id !== null &&
      bouton("Retirer le lien avec son père", () => actions.retirerParent(personne, "pere"), "bouton bouton--discret"),
    personne.mere_id !== null &&
      bouton("Retirer le lien avec sa mère", () => actions.retirerParent(personne, "mere"), "bouton bouton--discret"),
    bouton("Supprimer cette personne", () => actions.supprimer(personne), "bouton bouton--discret"),
  );
}

/**
 * Affiche la fiche de la personne courante.
 * @param {HTMLElement} conteneur
 * @param {{detail: object, index: object, numeros: Map<number, number>, mode: "famille"|"gestion",
 *   actions: Record<string, Function>}} options
 */
export function dessinerFiche(conteneur, { detail, index, numeros, mode, actions }) {
  const statut = STATUTS[detail.statut];
  const racine = index.parId.get(index.racineId);
  const lien = racine ? lienAvec(index, racine.id, detail.id, numeros) : null;
  const phraseLien =
    lien && detail.id !== racine.id
      ? `${lien.libelle.charAt(0).toUpperCase()}${lien.libelle.slice(1)} ${deNom(nomCourt(racine))}`
      : lien
        ? "Point de départ de l'arbre"
        : "";
  const lignesVie = [phraseNaissance(detail), detail.vivant ? "" : phraseDeces(detail)].filter(Boolean);

  remplir(
    conteneur,
    h(
      "header",
      { classe: "fiche__entete" },
      phraseLien && h("p", { classe: "fiche__lien" }, phraseLien),
      h("h2", { classe: "fiche__nom", id: "fiche-nom", tabIndex: -1 }, nomComplet(detail)),
      h("p", { classe: `badge statut--${detail.statut}` },
        h("span", { classe: "badge__icone", "aria-hidden": "true" }, statut.icone), statut.libelle),
      h("p", { classe: "fiche__explication" }, statut.explication),
      cheminDepuis(racine, detail, index, actions.choisir),
    ),
    h(
      "section",
      { classe: "fiche__section" },
      h("h2", {}, "Sa vie"),
      lignesVie.length
        ? lignesVie.map((ligne) => h("p", { classe: "fiche__vie" }, `${ligne}.`))
        : h("p", { classe: "fiche__vide" }, "Ses dates ne sont pas encore connues."),
      detail.profession && h("p", { classe: "fiche__vie" }, `Métier : ${detail.profession}.`),
      detail.notes && h("p", { classe: "fiche__notes" }, detail.notes),
    ),
    sectionFamille(detail, index, actions.choisir),
    sectionSouvenirs(detail),
    sectionSources(detail, mode, actions),
    mode === "gestion" ? actionsGestion(detail, detail.id === index.racineId, actions) : actionsFamille(detail, actions),
  );
}
