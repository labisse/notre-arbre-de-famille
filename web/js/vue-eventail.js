// Écran « Éventail » : tous les ancêtres d'un coup d'œil, colorés par branche, avec la frise des naissances.
// Un appui sur une case montre la personne à côté ; les flèches du clavier passent d'un parent à l'autre.

import { h, remplir, svg } from "./dom.js";
import {
  angleDe, compterPreuves, disposerEventail, mesuresEventail, naissancesParPeriode, occupant, placerNom, pointSur, traceArc,
  traceCase,
} from "./eventail.js";
import { deNom, nomComplet, nomCourt, periodeDeVie, phraseDeces, phraseNaissance, prenomUsuel, STATUTS } from "./format.js";
import { lienAvec } from "./parente.js";

const LETTRE = 0.6; // largeur moyenne d'une lettre grasse, en em
const LEVEE = 0.34; // remonte le texte courbe pour le centrer dans sa case, en em
const PAS_ANNEES = 100;
const ANNEE_MAX = 0.2; // épaisseur d'une année, au plus, en em
const TETES_DE_BRANCHE = [4, 5, 6, 7];

const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);
const pluriel = (nombre, mot) => `${nombre} ${mot}${nombre > 1 ? "s" : ""}`;
// La couleur vient de la feuille de style : la sécurité du site interdit les styles en ligne.
const cleTeinte = (branche) => branche ?? "aucune";

function ecrire(balise, attributs, texte) {
  const element = svg(balise, attributs);
  element.textContent = texte;
  return element;
}

/** Texte posé le long d'un arc ; `id` doit être unique dans la page. */
function texteCourbe(id, trace, texte, classe) {
  const element = svg("text", { class: classe });
  const appui = ecrire("textPath", { href: `#${id}`, startOffset: "50%" }, texte);
  element.append(appui);
  return [svg("path", { id, d: trace, fill: "none" }), element];
}

function dessinerNom({ numero, debut, fin }, texte, { mesures, interieur, exterieur, corps, classe }) {
  const milieu = (interieur + exterieur) / 2;
  const [depuis, vers] = [angleDe(debut), angleDe(fin)];
  const largeur = texte.length * LETTRE * corps;
  const facon = placerNom({ largeur, arc: ((vers - depuis) * Math.PI * milieu) / 180, epaisseur: exterieur - interieur, corps });
  if (!texte || !facon) return [];
  if (facon === "courbe") {
    return texteCourbe(`eventail-nom-${numero}`, traceArc(mesures, milieu - corps * LEVEE, depuis, vers), texte, classe);
  }
  const angle = (depuis + vers) / 2;
  const { x, y } = pointSur(mesures, milieu, angle);
  return [ecrire("text", { x, y, class: classe, "dominant-baseline": "central",
    transform: `rotate(${angle < 0 ? angle + 90 : angle - 90} ${x} ${y})` }, texte)];
}

/** Cercles des siècles et leurs années, écrites sous les deux bords de l'éventail ; `libre` : place prise par le nom du centre. */
function dessinerAnnees({ mesures, rayonDe, anMin, anMax, corps, libre }) {
  const [gauche, droite] = [angleDe(0), angleDe(1)];
  const siecles = [];
  for (let an = Math.floor((anMax - 1) / PAS_ANNEES) * PAS_ANNEES; an >= anMin; an -= PAS_ANNEES) siecles.push(an);
  const ecart = siecles.length > 1 ? rayonDe(siecles[1]) - rayonDe(siecles[0]) : Infinity;
  const unSur = Math.ceil((corps * 2.9) / ecart); // les années ne se touchent jamais
  const lisibles = siecles.filter((an) => rayonDe(an) >= libre + corps * 1.5).filter((_, rang) => rang % unSur === 0);
  return siecles.flatMap((an) => [
    svg("path", { d: traceArc(mesures, rayonDe(an), gauche, droite), class: "eventail__cercle" }),
    ...(!lisibles.includes(an) ? [] : [gauche, droite].map((bord) => {
      const { x, y } = pointSur(mesures, rayonDe(an), bord);
      return ecrire("text", { x, y: y + corps * 1.15, class: "eventail__annee" }, String(an));
    })),
  ]);
}

/** Nom de famille de chaque branche, posé juste au-dessus d'elle ; inutile quand il n'en reste qu'une. */
function dessinerNomsDeBranche(cases, noms, { mesures, rayonDe, corps }) {
  const presentes = TETES_DE_BRANCHE.filter((branche) => cases.some((uneCase) => uneCase.branche === branche));
  if (presentes.length < 2) return [];
  let dernier = { fin: -Infinity, rayon: 0 };
  return presentes.flatMap((branche) => {
    const siennes = cases.filter((uneCase) => uneCase.branche === branche);
    const centreDesParts = angleDe((Math.min(...siennes.map(({ debut }) => debut)) + Math.max(...siennes.map(({ fin }) => fin))) / 2);
    const demiLongueur = (noms.get(branche).length * LETTRE * corps + corps) / 2;
    // Plus le nom est près du centre, plus il occupe d'angle : on part du bord de sa branche, puis on s'écarte des voisines.
    const poser = (depuis) => {
      const demi = (demiLongueur / depuis) * (180 / Math.PI);
      const limite = Math.max(0, angleDe(1) - demi); // le nom s'arrête avant les années, écrites sous les bords
      const milieu = Math.max(-limite, Math.min(limite, centreDesParts));
      const dessous = cases.filter(({ debut, fin }) => angleDe(fin) > milieu - demi && angleDe(debut) < milieu + demi);
      return { demi, milieu, rayon: Math.max(depuis, ...dessous.map(({ an }) => rayonDe(an) + corps * 0.55)) };
    };
    const { demi, milieu, rayon } = poser(poser(Math.max(...siennes.map(({ an }) => rayonDe(an))) + corps * 0.55).rayon);
    const recouvre = milieu - demi < dernier.fin && Math.abs(rayon - dernier.rayon) < corps * 1.4;
    if (recouvre) return []; // il reste dans la liste des branches
    dernier = { fin: milieu + demi, rayon };
    const trace = traceArc(mesures, rayon, milieu - 60, milieu + 60);
    return texteCourbe(`eventail-branche-${branche}`, trace, noms.get(branche), "eventail__branche");
  });
}

function dessinerPlan(disposition, { index, numeros, noms, place, corps }) {
  const { centre, cases, anMin, anMax } = disposition;
  const mesures = mesuresEventail({ ...place, corps });
  // Une branche courte ne s'étire pas jusqu'au bord : ses cases garderaient une taille démesurée.
  const parAnnee = Math.min((mesures.rayon - mesures.coeur) / Math.max(1, anMax - anMin), corps * ANNEE_MAX);
  const rayonDe = (an) => mesures.coeur + (anMax - an) * parAnnee;
  const racine = index.parId.get(centre.id);
  const plan = svg("svg", { class: "eventail__plan", width: place.largeur, height: place.hauteur, role: "group",
    viewBox: `0 0 ${place.largeur} ${place.hauteur}`,
    "aria-label": `Éventail des ancêtres ${deNom(nomCourt(racine))}. Flèches du clavier : haut pour un parent, `
      + "bas pour l'enfant, gauche et droite pour les voisins." });

  const elements = new Map();
  const textes = [];
  const parts = cases.map((uneCase) => {
    const personne = index.parId.get(uneCase.id);
    const [interieur, exterieur] = [rayonDe(uneCase.anEnfant), rayonDe(uneCase.an)];
    const trace = traceCase(mesures, interieur, exterieur, angleDe(uneCase.debut), angleDe(uneCase.fin));
    const lien = lienAvec(index, index.racineId, uneCase.id, numeros);
    const verifie = personne.statut === "verifie";
    const element = svg("path", { d: trace, role: "button", tabindex: "-1", "data-cle": `case ${uneCase.numero}`,
      "data-branche": cleTeinte(uneCase.branche),
      class: `eventail__case${verifie ? "" : " eventail__case--a-verifier"}`,
      "aria-label": [nomComplet(personne), periodeDeVie(personne), lien?.libelle].filter(Boolean).join(", ") });
    elements.set(uneCase.numero, element);
    textes.push(...dessinerNom(uneCase, prenomUsuel(personne) || personne.nom,
      { mesures, interieur, exterieur, corps, classe: `eventail__nom${verifie ? "" : " eventail__nom--a-verifier"}` }));
    return element;
  });

  const nomCentre = nomCourt(racine);
  const largeurCentre = nomCentre.length * LETTRE * corps;
  const dedans = largeurCentre <= mesures.coeur * 1.9;
  const coeur = [
    svg("circle", { cx: mesures.cx, cy: mesures.cy, r: Math.max(1, mesures.coeur - 2), class: "eventail__coeur" }),
    ecrire("text", { x: mesures.cx, y: mesures.cy + (dedans ? 0 : mesures.coeur + corps * 0.8), "dominant-baseline": "central",
      class: `eventail__centre${dedans ? " eventail__centre--dedans" : ""}` }, nomCentre),
  ];
  const lignee = svg("g", { class: "eventail__lignee" });
  const libre = dedans ? mesures.coeur : largeurCentre / 2;
  // Textes et décor : déjà dits par le libellé de chaque case.
  const decor = (...morceaux) => {
    const groupe = svg("g", { "aria-hidden": "true" });
    groupe.append(...morceaux);
    return groupe;
  };
  plan.append(decor(...dessinerAnnees({ mesures, rayonDe, anMin, anMax, corps, libre })), ...parts,
    decor(lignee, ...textes, ...dessinerNomsDeBranche(cases, noms, { mesures, rayonDe, corps }), ...coeur));
  return { plan, elements, lignee };
}

/** Barres empilées des naissances datées, avec leur détail au survol. */
function dessinerFrise(barres, { noms, largeur, corps, surSurvol }) {
  const haut = corps * 1.3; // place du nombre le plus élevé
  const colonnes = corps * 2.6;
  const pas = largeur / barres.length;
  const plusHaute = Math.max(...barres.map(({ total }) => total));
  const unite = colonnes / plusHaute;
  const bas = haut + colonnes;
  const resume = barres.filter(({ total }) => total).map(({ debut, fin, total }) => `${debut} à ${fin} : ${total}`).join(" ; ");
  const plan = svg("svg", { class: "eventail__barres", width: largeur, height: bas + corps * 1.4, role: "img",
    "aria-label": `Naissances par quart de siècle. ${resume}.` });
  const unSur = Math.ceil((corps * 3) / (pas * 4)); // une année par siècle, ou moins si la place manque
  let siecles = 0;
  barres.forEach(({ debut, fin, total, parts }, rang) => {
    let niveau = bas;
    for (const { branche, nombre } of parts) {
      niveau -= nombre * unite;
      plan.append(svg("rect", { x: rang * pas + 1, y: niveau, width: Math.max(1, pas - 2), height: Math.max(1, nombre * unite - 1),
        class: "eventail__barre", "data-branche": cleTeinte(branche) }));
    }
    if (total === plusHaute) {
      plan.append(ecrire("text", { x: (rang + 0.5) * pas, y: niveau - corps * 0.3, class: "eventail__annee" }, String(total)));
    }
    if (debut % PAS_ANNEES === 0) {
      const x = Math.min(rang * pas + 1, largeur - corps * 2.4); // la dernière année ne sort pas du cadre
      if (siecles % unSur === 0) plan.append(ecrire("text", { x, y: bas + corps * 1.1, class: "eventail__annee eventail__annee--debut" }, String(debut)));
      siecles += 1;
    }
    const zone = svg("rect", { x: rang * pas, y: 0, width: pas, height: bas, class: "eventail__colonne" });
    surSurvol(zone, () => [`${debut} à ${fin} : ${pluriel(total, "naissance")}`,
      parts.map(({ branche, nombre }) => `${branche === null ? "Parents" : noms.get(branche)} ${nombre}`).join(", ")]);
    plan.append(zone);
  });
  plan.append(svg("line", { x1: 0, x2: largeur, y1: bas, y2: bas, class: "eventail__socle" }));
  return plan;
}

function dessinerChoix(uneCase, { index, vide, centreId, numeros, surCentre, surPersonne }) {
  if (vide) return [h("p", {}, "Ajoutez ses parents pour commencer l'éventail.")];
  if (!uneCase) return [h("p", {}, "Appuyez sur une case : la personne s'affiche ici.")];
  const personne = index.parId.get(uneCase.id);
  const lien = lienAvec(index, index.racineId, uneCase.id, numeros);
  const statut = STATUTS[personne.statut];
  return [
    h("h3", {}, nomComplet(personne)),
    lien && h("p", { classe: "eventail__lien" }, majuscule(lien.libelle)),
    h("p", {}, phraseNaissance(personne) || "Date de naissance inconnue"),
    phraseDeces(personne) && h("p", {}, phraseDeces(personne)),
    h("p", {}, h("span", { "aria-hidden": "true" }, `${statut.icone} `), statut.libelle),
    h("div", { classe: "eventail__boutons" },
      h("button", { type: "button", classe: "bouton bouton--principal", "data-cle": "fiche", onclick: () => surPersonne(uneCase.id) }, "Voir sa fiche"),
      uneCase.id !== centreId && uneCase.parents.length > 0
        && h("button", { type: "button", classe: "bouton", "data-cle": "ancetres", onclick: () => surCentre(uneCase.id) }, "Voir ses ancêtres")),
  ];
}

/** Les branches affichées, en boutons : la légende des couleurs, et un raccourci vers chacune. */
function dessinerBranches(cases, noms, surCentre) {
  const presentes = TETES_DE_BRANCHE.filter((branche) => cases.some((uneCase) => uneCase.branche === branche));
  if (presentes.length < 2) return null;
  return h("section", { "aria-labelledby": "eventail-branches" },
    h("h3", { id: "eventail-branches" }, "Les branches"),
    h("ul", { classe: "eventail__branches" }, presentes.map((branche) => {
      const siennes = cases.filter((uneCase) => uneCase.branche === branche);
      const tete = siennes.find(({ numero }) => numero === branche) ?? siennes[0];
      const nombre = new Set(siennes.map(({ id }) => id)).size;
      return h("li", {}, h("button", { type: "button", classe: "proche eventail__raccourci",
        "data-cle": `branche ${branche}`, onclick: () => surCentre(tete.id) },
        h("span", { classe: "eventail__pastille eventail__pastille--pleine", "data-branche": cleTeinte(branche), "aria-hidden": "true" }),
        h("span", { classe: "proche__nom" }, noms.get(branche)),
        h("span", { classe: "proche__detail" }, pluriel(nombre, "ancêtre"))));
    })));
}

/** Petite étiquette près de la souris ; tout ce qu'elle dit se lit aussi ailleurs. */
function creerEtiquette(conteneur) {
  const etiquette = h("div", { classe: "eventail__etiquette", hidden: true, "aria-hidden": "true" });
  const surSurvol = (element, lire) => {
    element.addEventListener("pointermove", (evenement) => {
      if (evenement.pointerType !== "mouse") return;
      const [titre, detail] = lire();
      remplir(etiquette, h("strong", {}, titre), detail && h("span", {}, detail));
      etiquette.hidden = false;
      const bord = conteneur.getBoundingClientRect();
      const gauche = Math.min(evenement.clientX - bord.left + 16, bord.width - etiquette.offsetWidth - 8);
      const dessus = evenement.clientY - bord.top - etiquette.offsetHeight - 12;
      etiquette.style.transform = `translate(${Math.max(8, gauche)}px, ${dessus < 8 ? evenement.clientY - bord.top + 20 : dessus}px)`;
    });
    element.addEventListener("pointerleave", () => { etiquette.hidden = true; });
  };
  return { etiquette, surSurvol };
}

/** Case voisine dans la direction d'une flèche du clavier, ou null. */
function voisine(cases, actuelle, touche) {
  const parNumero = (numero) => cases.find((uneCase) => uneCase.numero === numero) ?? null;
  if (touche === "ArrowUp") return actuelle.parents.length ? parNumero(actuelle.parents[0].numero) : null;
  if (touche === "ArrowDown") return parNumero(actuelle.enfant);
  const rangee = cases.filter(({ rang }) => rang === actuelle.rang).sort((a, b) => a.debut - b.debut);
  return rangee[rangee.indexOf(actuelle) + (touche === "ArrowLeft" ? -1 : 1)] ?? null;
}

/**
 * @param {HTMLElement} conteneur
 * @param {{index: object, numeros: Map<number, number>, centreId: number, choixNumero: number|null,
 *   surChoix: (numero: number) => void, surCentre: (id: number) => void, surPersonne: (id: number) => void}} options
 */
export function dessinerEventail(conteneur, { index, numeros, centreId, choixNumero, surChoix, surCentre, surPersonne }) {
  const disposition = disposerEventail(index, centreId);
  const { cases } = disposition;
  const centre = index.parId.get(centreId);
  const entier = centreId === index.racineId;
  const noms = new Map(TETES_DE_BRANCHE.map((tete) => [tete, occupant(index, tete)])
    .filter(([, personne]) => personne)
    .map(([tete, personne]) => [tete, personne.nom || nomCourt(personne)]));
  const nomDuCentre = entier ? nomCourt(centre)
    : `${prenomUsuel(centre)} ${centre.nom.toUpperCase()}`.trim() || nomComplet(centre);
  const { total, verifies } = compterPreuves(index, cases);
  const barres = naissancesParPeriode(index, cases);

  const cleActive = conteneur.contains(document.activeElement) ? document.activeElement.dataset.cle : null;
  const { etiquette, surSurvol } = creerEtiquette(conteneur);
  const scene = h("div", { classe: "eventail__scene" });
  const frise = h("div", { classe: "eventail__frise" });
  const choix = h("section", { classe: "eventail__choix", "aria-label": "Personne choisie" });
  conteneur.replaceChildren(
    h("div", { classe: "eventail__gauche" },
      h("div", { classe: "eventail__titre" },
        h("h2", { tabIndex: -1, "data-cle": "titre" }, `Les ancêtres ${deNom(nomDuCentre)}`),
        !entier && h("button", { type: "button", classe: "bouton", "data-cle": "tout", onclick: () => surCentre(index.racineId) }, "← Tout l'éventail")),
      scene,
      barres.length > 0 && h("section", { classe: "eventail__naissances", "aria-labelledby": "eventail-naissances" },
        h("h3", { id: "eventail-naissances" }, "Naissances connues, par quart de siècle"), frise)),
    h("div", { classe: "eventail__volet" },
      h("p", { classe: "eventail__compte" },
        total === 0 ? "Aucun ancêtre connu pour l'instant."
          : [h("strong", {}, String(verifies)), ` ${verifies > 1 ? "ancêtres" : "ancêtre"} sur ${total} ${verifies > 1 ? "lus" : "lu"} sur un acte d'époque`]),
      choix,
      dessinerBranches(cases, noms, surCentre),
      h("ul", { classe: "eventail__legende", "aria-label": "Légende" },
        h("li", {}, h("span", { classe: "eventail__pastille eventail__pastille--pleine", "aria-hidden": "true" }), "Lu sur un acte"),
        h("li", {}, h("span", { classe: "eventail__pastille eventail__pastille--vide", "aria-hidden": "true" }), "Pas encore vérifié")),
      h("p", { classe: "eventail__note" },
        "Plus une case est loin du centre, plus la naissance est ancienne. Sans date connue, la place est estimée.")),
    etiquette,
  );

  const corps = parseFloat(getComputedStyle(conteneur).fontSize);
  // La frise d'abord : sa hauteur décide de la place qui reste à l'éventail.
  if (barres.length) frise.replaceChildren(dessinerFrise(barres, { noms, largeur: frise.clientWidth, corps, surSurvol }));
  const place = { largeur: scene.clientWidth, hauteur: scene.clientHeight };
  const { plan, elements, lignee } = dessinerPlan(disposition, { index, numeros, noms, place, corps });
  scene.replaceChildren(plan);

  const montrer = (choisie) => {
    remplir(choix, dessinerChoix(choisie, { index, vide: entier && !cases.length, centreId, numeros, surCentre, surPersonne }));
    const active = elements.has(choisie?.numero) ? choisie : cases[0];
    for (const [numero, element] of elements) {
      element.setAttribute("tabindex", numero === active?.numero ? "0" : "-1");
      element.setAttribute("aria-pressed", String(numero === choisie?.numero));
    }
    const chemin = [];
    for (let numero = choisie?.numero; elements.has(numero); numero = Math.floor(numero / 2)) chemin.push(numero);
    lignee.replaceChildren(...chemin.map((numero) =>
      svg("path", { d: elements.get(numero).getAttribute("d"), class: numero === choisie.numero ? "eventail__choisie" : "" })));
  };
  const choisir = (uneCase) => {
    surChoix(uneCase.numero);
    montrer(uneCase);
  };
  for (const uneCase of cases) {
    const element = elements.get(uneCase.numero);
    const personne = index.parId.get(uneCase.id);
    surSurvol(element, () => [nomComplet(personne), periodeDeVie(personne) || "Dates inconnues"]);
    element.addEventListener("click", () => choisir(uneCase));
    element.addEventListener("keydown", (evenement) => {
      const { key } = evenement;
      if (key !== "Enter" && key !== " " && !key.startsWith("Arrow")) return;
      evenement.preventDefault();
      const cible = key.startsWith("Arrow") ? voisine(cases, uneCase, key) : uneCase;
      if (!cible) return;
      choisir(cible);
      elements.get(cible.numero).focus();
    });
  }
  montrer(cases.find(({ numero }) => numero === choixNumero) ?? (entier ? null : disposition.centre));
  // Redessiné (fenêtre agrandie, tablette tournée), l'écran rend la main au même endroit.
  if (cleActive) [...conteneur.querySelectorAll("[data-cle]")].find(({ dataset }) => dataset.cle === cleActive)?.focus({ preventScroll: true });
}
