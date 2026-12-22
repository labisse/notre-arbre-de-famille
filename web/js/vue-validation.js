// Écran « À valider » : rien de ce que propose l'IA ou la famille n'entre dans l'arbre
// sans qu'un humain l'ait relu. Chaque proposition montre ce qui changerait, et pourquoi.

import { h, remplir } from "./dom.js";
import { dateLongue, deNom, domaineDe, LIBELLES_LIEN, nomComplet, STATUTS, TYPES_SOURCE } from "./format.js";
import { imageActe } from "./image-acte.js";

const LIBELLES_CHAMPS = {
  prenoms: "Prénoms", nom: "Nom", sexe: "Sexe", naissance_date: "Naissance", naissance_lieu: "Lieu de naissance",
  deces_date: "Décès", deces_lieu: "Lieu du décès", vivant: "En vie", profession: "Métier", notes: "Notes",
  statut: "Statut de preuve", naissance_precision: "Précision (naissance)", deces_precision: "Précision (décès)",
};

function valeurLisible(champ, valeur, personne) {
  if (valeur === null || valeur === undefined || valeur === "") return "—";
  if (champ === "vivant") return valeur ? "oui" : "non";
  if (champ === "statut") return STATUTS[valeur]?.libelle || valeur;
  if (champ === "sexe") return { H: "homme", F: "femme", "?": "inconnu" }[valeur];
  if (champ.endsWith("_date")) return dateLongue(valeur, personne[champ.replace("_date", "_precision")] || "exacte");
  return String(valeur);
}

function listeSources(sources) {
  if (!sources.length) return h("p", { classe: "proposition__sans-source" }, "Aucun document joint.");
  return h(
    "ul",
    { classe: "proposition__sources" },
    sources.map((source) =>
      h("li", {},
        `${TYPES_SOURCE[source.type] || "Document"} — ${source.titre} `,
        source.url &&
          h("a", { href: source.url, target: "_blank", rel: "noopener noreferrer" }, `ouvrir le document sur ${domaineDe(source.url)}`),
        source.reference && h("span", {}, ` (${source.reference})`),
        imageActe(source)),
    ),
  );
}

/** Désactive les boutons de la carte pendant l'envoi : un double appui ne compte qu'une fois. */
function unSeulAppui(action) {
  return async (evenement) => {
    const boutons = [...evenement.currentTarget.parentElement.querySelectorAll("button")];
    boutons.forEach((bouton) => { bouton.disabled = true; });
    try {
      await action();
    } finally {
      boutons.forEach((bouton) => { bouton.disabled = false; });
    }
  };
}

function tableauComparatif(lignes) {
  return h(
    "table",
    { classe: "comparaison" },
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Information"), h("th", { scope: "col" }, "Dans l'arbre"), h("th", { scope: "col" }, "Proposé"))),
    h("tbody", {}, lignes.map(([libelle, avant, apres]) =>
      h("tr", {}, h("th", { scope: "row" }, libelle), h("td", {}, avant), h("td", { classe: "comparaison__nouveau" }, apres)))),
  );
}

function carteProposition(proposition, index, actions) {
  const cible = index.parId.get(proposition.personne_id);
  const { contenu } = proposition;
  let titre;
  let lignes;
  if (proposition.type === "ajout_proche") {
    titre = `Ajouter ${LIBELLES_LIEN[contenu.lien]} ${deNom(nomComplet(cible))}`;
    lignes = Object.entries(contenu.personne)
      .filter(([champ, valeur]) => !champ.endsWith("_precision") && valeur !== "" && valeur !== null)
      .filter(([champ]) => champ !== "sexe" || !["pere", "mere"].includes(contenu.lien))
      .map(([champ, valeur]) => [LIBELLES_CHAMPS[champ], "—", valeurLisible(champ, valeur, contenu.personne)]);
  } else {
    titre = `Modifier la fiche ${deNom(nomComplet(cible))}`;
    // Une précision (« vers », « avant »…) se lit sur la ligne de sa date : elle n'est jamais cachée.
    const apres = { ...cible, ...contenu.champs };
    const champs = [...new Set(Object.keys(contenu.champs).map((champ) => champ.replace("_precision", "_date")))];
    lignes = champs
      .map((champ) => [LIBELLES_CHAMPS[champ], valeurLisible(champ, cible[champ], cible), valeurLisible(champ, apres[champ], apres)])
      .filter(([, ancien, nouveau]) => ancien !== nouveau);
  }
  return h(
    "article",
    { classe: "proposition" },
    h("p", { classe: "proposition__origine" }, proposition.origine === "matchid" ? "Fichier des décès (INSEE)" : "Recherche assistée"),
    h("h3", {}, titre),
    tableauComparatif(lignes),
    proposition.justification && h("p", { classe: "proposition__justification" }, proposition.justification),
    listeSources(contenu.sources),
    h(
      "div",
      { classe: "proposition__actions" },
      h("button", { type: "button", classe: "bouton bouton--principal", onclick: unSeulAppui(() => actions.accepter(proposition)) }, "Accepter"),
      h("button", { type: "button", classe: "bouton", onclick: unSeulAppui(() => actions.rejeter(proposition)) }, "Refuser"),
      h("button", { type: "button", classe: "bouton bouton--discret", onclick: () => actions.choisir(cible.id) }, "Voir la fiche"),
    ),
  );
}

function carteSouvenir(souvenir, index, actions) {
  const cible = index.parId.get(souvenir.personne_id);
  const estCorrection = souvenir.type === "correction";
  return h(
    "article",
    { classe: "proposition" },
    h("p", { classe: "proposition__origine" }, estCorrection ? "Erreur signalée par la famille" : "Souvenir de famille"),
    h("h3", {}, `${estCorrection ? "À propos de" : "Souvenir sur"} ${nomComplet(cible)}`),
    h("blockquote", { classe: "proposition__texte" }, souvenir.texte),
    souvenir.auteur && h("p", { classe: "proposition__justification" }, `Envoyé par ${souvenir.auteur}`),
    h(
      "div",
      { classe: "proposition__actions" },
      !estCorrection &&
        h("button", { type: "button", classe: "bouton bouton--principal", onclick: unSeulAppui(() => actions.classerSouvenir(souvenir, "publie")) },
          "Publier sur la fiche"),
      h("button", { type: "button", classe: estCorrection ? "bouton bouton--principal" : "bouton", onclick: unSeulAppui(() => actions.classerSouvenir(souvenir, "archive")) },
        estCorrection ? "C'est corrigé, classer" : "Classer sans publier"),
      h("button", { type: "button", classe: "bouton bouton--discret", onclick: () => actions.choisir(cible.id) }, "Voir la fiche"),
    ),
  );
}

/** Affiche tout ce qui attend une décision. */
export function dessinerValidation(conteneur, { propositions, souvenirs, index, actions }) {
  const vide = !propositions.length && !souvenirs.length;
  remplir(
    conteneur,
    h("header", { classe: "validation__entete" },
      h("h2", {}, "À valider"),
      h("p", {}, "Rien n'entre dans l'arbre sans votre accord. Comparez chaque proposition avec le document avant d'accepter.")),
    vide && h("p", { classe: "validation__vide" }, "Tout est à jour : aucune proposition en attente."),
    souvenirs.length > 0 && h("section", {}, h("h2", { classe: "validation__titre" }, "Messages de la famille"),
      souvenirs.map((souvenir) => carteSouvenir(souvenir, index, actions))),
    propositions.length > 0 && h("section", {}, h("h2", { classe: "validation__titre" }, "Propositions de recherche"),
      propositions.map((proposition) => carteProposition(proposition, index, actions))),
  );
}
