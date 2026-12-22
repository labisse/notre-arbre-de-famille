// Fenêtres de saisie : une seule tâche par fenêtre, toujours un bouton « Annuler »,
// et les erreurs s'affichent dans la fenêtre sans rien effacer de ce qui a été tapé.

import { ErreurApi } from "./api.js";
import { h } from "./dom.js";
import { assemblerDate, decouperDate, NOMS_MOIS } from "./format.js";

/**
 * Ouvre une fenêtre modale. La promesse donne le résultat de `surValidation`,
 * ou null si la personne a annulé.
 */
export function ouvrirDialogue({ titre, contenu, libelleValider = "Enregistrer", danger = false, surValidation }) {
  return new Promise((resoudre) => {
    let resultat = null;
    const erreur = h("p", { classe: "dialogue__erreur", role: "alert", hidden: true });
    const valider = h(
      "button",
      { type: "submit", classe: `bouton ${danger ? "bouton--danger" : "bouton--principal"}` },
      libelleValider,
    );
    const annuler = h("button", { type: "button", classe: "bouton", onclick: () => dialogue.close() }, "Annuler");
    const formulaire = h(
      "form",
      {
        classe: "dialogue__formulaire",
        novalidate: true,
        onsubmit: async (evenement) => {
          evenement.preventDefault();
          // Pendant l'envoi, on ne peut ni renvoyer ni annuler : l'enregistrement est en route.
          valider.disabled = true;
          annuler.disabled = true;
          erreur.hidden = true;
          try {
            resultat = (await surValidation(formulaire)) ?? true;
            dialogue.close();
          } catch (probleme) {
            erreur.textContent = probleme instanceof Error ? probleme.message : "Une erreur est survenue.";
            erreur.hidden = false;
            const champ = probleme instanceof ErreurApi && probleme.champ ? formulaire.elements[probleme.champ] : null;
            (champ instanceof RadioNodeList ? champ[0] : champ)?.focus?.();
            valider.disabled = false;
            annuler.disabled = false;
          }
        },
      },
      h("h2", { classe: "dialogue__titre" }, titre),
      contenu,
      erreur,
      h(
        "div",
        { classe: "dialogue__actions" },
        annuler,
        valider,
      ),
    );
    const dialogue = h("dialog", { classe: "dialogue" }, formulaire);
    dialogue.addEventListener("cancel", (evenement) => {
      if (annuler.disabled) evenement.preventDefault(); // touche Échap pendant l'envoi
    });
    dialogue.addEventListener("close", () => {
      dialogue.remove();
      resoudre(resultat);
    });
    document.body.append(dialogue);
    dialogue.showModal();
  });
}

/** Demande une confirmation avant une action qui efface quelque chose. */
export function confirmer(titre, message, libelleValider) {
  return ouvrirDialogue({
    titre,
    contenu: [h("p", {}, message)],
    libelleValider,
    danger: true,
    surValidation: async () => true,
  });
}

let compteur = 0;
const identifiant = (nom) => `champ-${nom}-${(compteur += 1)}`;

/** Champ de texte avec son libellé, une aide et un exemple facultatifs. */
export function champTexte(nom, libelle, valeur = "", { aide = "", exemple = "", multiligne = false, type = "text" } = {}) {
  const id = identifiant(nom);
  const saisie = multiligne
    ? h("textarea", { id, name: nom, rows: 5, value: valeur })
    : h("input", { id, name: nom, type, value: valeur, autocomplete: "off", placeholder: exemple || null });
  return h(
    "div",
    { classe: "champ" },
    h("label", { for: id }, libelle),
    aide && h("p", { classe: "champ__aide" }, aide),
    saisie,
  );
}

/** Liste déroulante avec son libellé. */
export function champChoix(nom, libelle, options, valeur, { aide = "" } = {}) {
  const id = identifiant(nom);
  return h(
    "div",
    { classe: "champ" },
    h("label", { for: id }, libelle),
    aide && h("p", { classe: "champ__aide" }, aide),
    h(
      "select",
      { id, name: nom },
      options.map(([cle, texte]) => h("option", { value: cle, selected: String(cle) === String(valeur) }, texte)),
    ),
  );
}

/** Groupe de gros boutons radio (plus simple à viser qu'une liste déroulante). */
export function champBoutons(nom, libelle, options, valeur) {
  return h(
    "fieldset",
    { classe: "champ champ--boutons" },
    h("legend", {}, libelle),
    h(
      "div",
      { classe: "champ__boutons" },
      options.map(([cle, texte]) =>
        h("label", { classe: "choix" }, h("input", { type: "radio", name: nom, value: cle, checked: cle === valeur }), h("span", {}, texte)),
      ),
    ),
  );
}

/** Date en trois cases (jour, mois, année) : on remplit seulement ce que l'on sait. */
export function champDate(prefixe, libelle, date, precision = "exacte") {
  const parties = decouperDate(date) || { annee: "", mois: "", jour: "" };
  const idJour = identifiant(`${prefixe}_jour`);
  const idMois = identifiant(`${prefixe}_mois`);
  const idAnnee = identifiant(`${prefixe}_annee`);
  const idPrecision = identifiant(`${prefixe}_precision`);
  const mois = [["", "—"], ...NOMS_MOIS.map((nom, rang) => [rang + 1, nom])];
  const precisions = [["exacte", "exactement"], ["vers", "vers"], ["avant", "avant"], ["apres", "après"]];
  return h(
    "fieldset",
    { classe: "champ champ--date" },
    h("legend", {}, libelle),
    h("p", { classe: "champ__aide" }, "Remplissez seulement ce que vous savez : l'année seule suffit."),
    h(
      "div",
      { classe: "champ__date" },
      h("div", {}, h("label", { for: idPrecision }, "Précision"),
        h("select", { id: idPrecision, name: `${prefixe}_precision` },
          precisions.map(([cle, texte]) => h("option", { value: cle, selected: cle === precision }, texte)))),
      h("div", {}, h("label", { for: idJour }, "Jour"),
        h("input", { id: idJour, name: `${prefixe}_jour`, inputMode: "numeric", value: parties.jour ?? "", placeholder: "20" })),
      h("div", {}, h("label", { for: idMois }, "Mois"),
        h("select", { id: idMois, name: `${prefixe}_mois` },
          mois.map(([cle, texte]) => h("option", { value: cle, selected: cle === parties.mois }, texte)))),
      h("div", {}, h("label", { for: idAnnee }, "Année"),
        h("input", { id: idAnnee, name: `${prefixe}_annee`, inputMode: "numeric", value: parties.annee ?? "", placeholder: "1836" })),
    ),
  );
}

function nombre(texte, champ, libelle) {
  const propre = texte.trim();
  if (!propre) return null;
  if (!/^\d+$/.test(propre)) throw new ErreurApi(`${libelle} : écrivez un nombre, par exemple ${champ.endsWith("annee") ? "1836" : "20"}.`, champ);
  return Number(propre);
}

/** Lit les trois cases d'une date et renvoie « AAAA », « AAAA-MM », « AAAA-MM-JJ » ou null. */
export function lireDate(formulaire, prefixe) {
  const annee = nombre(formulaire.elements[`${prefixe}_annee`].value, `${prefixe}_annee`, "Année");
  const mois = Number(formulaire.elements[`${prefixe}_mois`].value) || null;
  const jour = nombre(formulaire.elements[`${prefixe}_jour`].value, `${prefixe}_jour`, "Jour");
  if ((mois || jour) && !annee) throw new ErreurApi("Indiquez aussi l'année.", `${prefixe}_annee`);
  if (jour && !mois) throw new ErreurApi("Indiquez aussi le mois.", `${prefixe}_mois`);
  return assemblerDate({ annee, mois, jour });
}
