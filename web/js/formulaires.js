// Formulaires de saisie : personne, proche, source, souvenir.

import { api } from "./api.js";
import { champBoutons, champChoix, champDate, champTexte, lireDate, ouvrirDialogue } from "./dialogue.js";
import { ecrireReglage, h, lireReglage } from "./dom.js";
import { deNom, nomComplet, periodeDeVie, prenomUsuel, STATUTS, TYPES_SOURCE } from "./format.js";

const PERSONNE_VIDE = Object.freeze({
  prenoms: "", nom: "", sexe: "?", naissance_date: null, naissance_precision: "exacte", naissance_lieu: "",
  deces_date: null, deces_precision: "exacte", deces_lieu: "", vivant: false, profession: "", notes: "",
  statut: "famille",
});

const SEXES = [["H", "Un homme"], ["F", "Une femme"], ["?", "Je ne sais pas"]];

function champsPersonne(personne, { sexeImpose = null } = {}) {
  const statuts = Object.entries(STATUTS).map(([cle, statut]) => [cle, statut.libelle]);
  const blocDeces = h(
    "div",
    { classe: "dialogue__bloc", hidden: personne.vivant },
    champDate("deces", "Décès", personne.deces_date, personne.deces_precision),
    champTexte("deces_lieu", "Lieu du décès", personne.deces_lieu, { aide: "La commune, par exemple « Cholet »." }),
  );
  const caseVivant = h("input", {
    type: "checkbox",
    name: "vivant",
    checked: personne.vivant,
    onchange: (evenement) => {
      blocDeces.hidden = evenement.target.checked;
    },
  });
  return [
    champTexte("prenoms", "Prénoms", personne.prenoms, { aide: "Le prénom usuel en premier." }),
    champTexte("nom", "Nom de famille", personne.nom, { aide: "Pour une femme, son nom de naissance." }),
    sexeImpose ? h("input", { type: "hidden", name: "sexe", value: sexeImpose }) : champBoutons("sexe", "C'est…", SEXES, personne.sexe),
    champDate("naissance", "Naissance", personne.naissance_date, personne.naissance_precision),
    champTexte("naissance_lieu", "Lieu de naissance", personne.naissance_lieu, { aide: "La commune, par exemple « Cholet »." }),
    h("label", { classe: "choix choix--case" }, caseVivant, h("span", {}, "Cette personne est en vie")),
    blocDeces,
    champTexte("profession", "Métier", personne.profession),
    champTexte("notes", "Notes", personne.notes, { multiligne: true }),
    champChoix("statut", "D'où vient cette information ?", statuts, personne.statut, {
      aide: "« Vérifié sur les registres » n'est possible qu'après avoir ajouté l'acte à la fiche.",
    }),
  ];
}

function lirePersonne(formulaire) {
  const champs = formulaire.elements;
  const vivant = champs.vivant.checked;
  return {
    prenoms: champs.prenoms.value,
    nom: champs.nom.value,
    sexe: champs.sexe.value,
    naissance_date: lireDate(formulaire, "naissance"),
    naissance_precision: champs.naissance_precision.value,
    naissance_lieu: champs.naissance_lieu.value,
    vivant,
    deces_date: vivant ? null : lireDate(formulaire, "deces"),
    deces_precision: champs.deces_precision.value,
    deces_lieu: vivant ? "" : champs.deces_lieu.value,
    profession: champs.profession.value,
    notes: champs.notes.value,
    statut: champs.statut.value,
  };
}

/** Première personne de l'arbre, ou personne isolée. */
export function creerPersonne() {
  return ouvrirDialogue({
    titre: "Ajouter une personne",
    contenu: champsPersonne(PERSONNE_VIDE),
    surValidation: (formulaire) => api.creerPersonne(lirePersonne(formulaire)),
  });
}

/** Ouvre la fenêtre de modification d'une fiche. */
export function modifierPersonne(personne) {
  return ouvrirDialogue({
    titre: `Modifier la fiche ${deNom(nomComplet(personne))}`,
    contenu: champsPersonne(personne),
    surValidation: (formulaire) => api.modifierPersonne(personne.id, lirePersonne(formulaire)),
  });
}

const TITRES_PROCHE = {
  pere: (prenom) => `Ajouter le père ${deNom(prenom)}`,
  mere: (prenom) => `Ajouter la mère ${deNom(prenom)}`,
  conjoint: (prenom) => `Ajouter un conjoint à ${prenom}`,
  enfant: (prenom) => `Ajouter un enfant à ${prenom}`,
};

/**
 * Ajoute un proche : une nouvelle personne, ou quelqu'un déjà présent dans l'arbre.
 * @param {object} personne la personne à qui l'on ajoute un proche
 * @param {"pere"|"mere"|"conjoint"|"enfant"} lien
 * @param {{ existantes: object[], conjoints: object[] }} contexte
 */
export function ajouterProche(personne, lien, { existantes, conjoints }) {
  const sexeImpose = { pere: "H", mere: "F" }[lien] || null;
  // Le nom de famille n'est prérempli que s'il se transmet : du père à l'enfant.
  const nomTransmis = lien === "pere" || (lien === "enfant" && personne.sexe === "H");
  const depart = { ...PERSONNE_VIDE, nom: nomTransmis ? personne.nom : "" };
  const blocNouveau = h("div", { classe: "dialogue__bloc" }, champsPersonne(depart, { sexeImpose }));
  const options = [["", "Non, c'est une nouvelle personne"], ...existantes.map((p) => [p.id, `${nomComplet(p)} ${periodeDeVie(p)}`.trim()])];
  const dejaPresent = champChoix("existant_id", "Cette personne est-elle déjà dans l'arbre ?", options, "");
  dejaPresent.querySelector("select").addEventListener("change", (evenement) => {
    blocNouveau.hidden = evenement.target.value !== "";
  });
  const autreParent =
    lien === "enfant" && conjoints.length
      ? champChoix("autre_parent_id", "L'autre parent", [...conjoints.map((p) => [p.id, nomComplet(p)]), ["", "Inconnu ou autre"]], conjoints[0].id)
      : null;
  return ouvrirDialogue({
    titre: TITRES_PROCHE[lien](prenomUsuel(personne) || nomComplet(personne)),
    contenu: [existantes.length ? dejaPresent : null, autreParent, blocNouveau],
    surValidation: (formulaire) => {
      const existantId = Number(formulaire.elements.existant_id?.value) || null;
      return api.ajouterProche(personne.id, {
        lien,
        existant_id: existantId,
        personne: existantId ? null : lirePersonne(formulaire),
        autre_parent_id: Number(formulaire.elements.autre_parent_id?.value) || null,
      });
    },
  });
}

/** Ouvre la fenêtre d'ajout d'un document. */
export function ajouterSource(personne) {
  const types = Object.entries(TYPES_SOURCE);
  return ouvrirDialogue({
    titre: `Ajouter un document pour ${nomComplet(personne)}`,
    contenu: [
      champChoix("type", "Type de document", types, "acte_naissance"),
      champTexte("titre", "Titre", "", { aide: "Par exemple « Acte de mariage, Le Pin-en-Mauges, 1862 »." }),
      champTexte("url", "Lien vers le document en ligne", "", { type: "url", aide: "L'adresse de la page des archives (commence par https://)." }),
      champTexte("reference", "Cote ou référence", "", { aide: "Par exemple « AD49, 6 E 239/12, vue 45 »." }),
      champTexte("transcription", "Ce que dit le document", "", { multiligne: true }),
    ],
    surValidation: (formulaire) => {
      const champs = formulaire.elements;
      return api.ajouterSource(personne.id, {
        type: champs.type.value,
        titre: champs.titre.value,
        url: champs.url.value,
        reference: champs.reference.value,
        transcription: champs.transcription.value,
      });
    },
  });
}

const TEXTES_SOUVENIR = {
  souvenir: {
    titre: (prenom) => `Raconter un souvenir sur ${prenom}`,
    libelle: "Votre souvenir",
    aide: "Une anecdote, un métier, un trait de caractère, une maison… Tout est précieux.",
    valider: "Envoyer mon souvenir",
  },
  correction: {
    titre: (prenom) => `Signaler une erreur sur la fiche ${deNom(prenom)}`,
    libelle: "Qu'est-ce qui n'est pas juste ?",
    aide: "Dites simplement ce qui est faux et ce que vous savez. La fiche sera corrigée ensuite.",
    valider: "Envoyer",
  },
};

/** Ouvre la fenêtre de souvenir ou de signalement d'erreur, selon `type`. */
export function laisserSouvenir(personne, type) {
  const textes = TEXTES_SOUVENIR[type];
  return ouvrirDialogue({
    titre: textes.titre(prenomUsuel(personne) || nomComplet(personne)),
    contenu: [
      champTexte("texte", textes.libelle, "", { multiligne: true, aide: textes.aide }),
      champTexte("auteur", "Votre prénom", lireReglage("auteur", "")),
    ],
    libelleValider: textes.valider,
    surValidation: (formulaire) => {
      const auteur = formulaire.elements.auteur.value.trim();
      ecrireReglage("auteur", auteur);
      return api.ajouterSouvenir(personne.id, { type, auteur, texte: formulaire.elements.texte.value });
    },
  });
}
