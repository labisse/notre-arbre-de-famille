// Écran « Imprimer » : l'arbre découpé en feuilles A4 numérotées, montrées comme elles s'assembleront.

import { carteVisible, decouper, lienVisible } from "./decoupage.js";
import { disposer } from "./disposition.js";
import { h, svg } from "./dom.js";
import { nomComplet } from "./format.js";
import { creerCarte, tracerLien } from "./vue-arbre.js";

// Place utile d'une A4 en paysage avec 10 mm de marges, à 96 points par pouce ; le bas est réservé au repère.
// On garde 1 cm de réserve en hauteur : certains navigateurs ajoutent un en-tête ou élargissent les marges.
// Mêmes dimensions dans impression.css (.feuille).
const PAPIER = Object.freeze({ largeur: 1046, hauteur: 644 });
const LARGEUR_FEUILLE_APERCU = 1122 + 24; // feuille entière et son intervalle
const ZOOM_APERCU = Object.freeze({ min: 0.1, max: 0.5 });

// Mêmes mots que la légende de l'arbre (index.html), sur une seule ligne.
const LEGENDE = "✓ vérifié · ♥ famille · ? arbre en ligne · … à compléter";

export const TAILLES = Object.freeze({
  petite: { libelle: "Petite", echelle: 0.57 },
  moyenne: { libelle: "Moyenne", echelle: 0.75 },
  grande: { libelle: "Grande", echelle: 1 },
});

const pluriel = (nombre) => `${nombre} feuille${nombre > 1 ? "s" : ""}`;
const generationsDe = (arbre) => Math.max(0, ...arbre.cartes.map((carte) => carte.generation));

function feuillesPour(arbre, taille) {
  const { echelle } = TAILLES[taille];
  return decouper(arbre, { largeur: PAPIER.largeur / echelle, hauteur: PAPIER.hauteur / echelle });
}

const nombreUtile = ({ feuilles }) => feuilles.filter((feuille) => !feuille.vide).length;

function phraseVoisines({ gauche, droite, dessus, dessous }) {
  return [
    gauche && `à gauche : ${gauche}`,
    droite && `à droite : ${droite}`,
    dessus && `au-dessus : ${dessus}`,
    dessous && `en dessous : ${dessous}`,
  ].filter(Boolean).join(" · ");
}

function dessinerFeuille(feuille, rang, total, { arbre, index, numeros, echelle, titre }) {
  if (feuille.vide) return h("div", { classe: "feuille feuille--vide" }, "Rien ici : pas imprimée");
  // Seule la portion visible est placée, ramenée au coin de la feuille : avec l'arbre entier décalé,
  // les navigateurs réduisent la page et reportent des cartes sur la feuille suivante.
  const { x, y, largeur, hauteur } = feuille;
  const traits = svg("svg", { class: "arbre__traits", width: largeur, height: hauteur, viewBox: `${x} ${y} ${largeur} ${hauteur}` });
  traits.append(...arbre.liens.filter((lien) => lienVisible(lien, feuille)).map(tracerLien));
  const plan = h("div", { classe: "arbre__plan" }, traits,
    arbre.cartes
      .filter((carte) => carteVisible(carte, feuille))
      .map((carte) => creerCarte({ ...carte, x: carte.x - x, y: carte.y - y }, index.parId.get(carte.id), numeros)));
  plan.style.zoom = String(echelle); // et non « transform », que la mise en page imprimée ignore
  const { voisines } = feuille;
  const cadre = h("div", {
    classe: ["feuille__cadre", ...Object.keys(voisines).filter((cote) => voisines[cote]).map((cote) => `feuille__cadre--${cote}`)].join(" "),
  }, plan);
  cadre.style.width = `${largeur * echelle}px`;
  cadre.style.height = `${hauteur * echelle}px`;
  return h("div", { classe: "feuille", "data-theme": "clair" },
    cadre,
    h("div", { classe: "feuille__pied" },
      h("strong", { classe: "feuille__repere" }, feuille.repere),
      h("span", {}, [`Feuille ${rang} sur ${total}`, phraseVoisines(voisines)].filter(Boolean).join(" · ")),
      h("span", { classe: "feuille__titre" }, `${LEGENDE} · ${titre}`)));
}

function choix(titre, options) {
  const id = `impression-${titre.toLowerCase().replace(/\W+/g, "-")}`;
  return h("div", { classe: "impression__choix", role: "group", "aria-labelledby": id },
    h("span", { classe: "impression__libelle", id }, titre),
    options.map(({ libelle, detail, actif, action }) =>
      h("button", { type: "button", classe: "bouton", "aria-pressed": actif ? "true" : "false", onclick: action },
        `${libelle} (${detail})`)));
}

/**
 * Dessine l'écran d'impression pour l'arbre d'une personne.
 * @param {HTMLElement} conteneur
 * @param {{index: object, numeros: Map<number, number>, courantId: number, generationsEcran: number,
 *   generationsMax: number, reglages: {etendue: "tout"|"ecran", taille: keyof typeof TAILLES},
 *   surReglage: (reglages: object) => void, surAnnulation: () => void}} options
 */
export function dessinerImpression(conteneur, options) {
  const { index, numeros, courantId, generationsEcran, generationsMax, reglages, surReglage, surAnnulation } = options;
  const complet = disposer(index, courantId, generationsMax);
  const ecran = disposer(index, courantId, generationsEcran);
  const arbre = reglages.etendue === "ecran" ? ecran : complet;
  const decoupage = feuillesPour(arbre, reglages.taille);
  const total = nombreUtile(decoupage);
  const nom = nomComplet(index.parId.get(courantId));

  const etendues = [
    { cle: "tout", libelle: "Tout l'arbre", detail: `${generationsDe(complet)} générations` },
    { cle: "ecran", libelle: "Comme à l'écran", detail: `${generationsDe(ecran)} générations` },
  ];
  const contexte = { arbre, index, numeros, echelle: TAILLES[reglages.taille].echelle, titre: `Arbre de ${nom}` };
  let rang = 0;
  const apercu = h("div", { classe: "impression__feuilles", role: "img", "aria-label": `Aperçu : ${pluriel(total)}` },
    decoupage.feuilles.map((feuille) => {
      if (!feuille.vide) rang += 1;
      return dessinerFeuille(feuille, rang, total, contexte);
    }));

  // Changer un réglage redessine l'écran : on rend la main au bouton qui vient d'être utilisé.
  const rangActif = [...conteneur.querySelectorAll("button")].indexOf(document.activeElement);
  conteneur.replaceChildren(
    h("div", { classe: "impression__reglages" },
      h("h2", { tabindex: "-1" }, "Imprimer l'arbre"),
      h("p", {}, `L'arbre de ${nom} : ses ancêtres, son conjoint et ses enfants, sur des feuilles A4 à coller côte à côte.`),
      complet.cartes.length > ecran.cartes.length
        ? choix("Contenu", etendues.map(({ cle, ...reste }) => ({
            ...reste, actif: reglages.etendue === cle, action: () => surReglage({ etendue: cle }),
          })))
        : null,
      choix("Taille", Object.entries(TAILLES).map(([cle, { libelle }]) => ({
        libelle, detail: pluriel(nombreUtile(feuillesPour(arbre, cle))),
        actif: reglages.taille === cle, action: () => surReglage({ taille: cle }),
      }))),
      h("div", { classe: "impression__actions" },
        h("button", { type: "button", classe: "bouton bouton--principal", onclick: () => window.print() }, `Imprimer ${pluriel(total)}`),
        h("button", { type: "button", classe: "bouton", onclick: surAnnulation }, "Annuler")),
      h("p", { classe: "impression__astuce" },
        "Dans la fenêtre qui s'ouvre, gardez le papier A4, le sens « Paysage » et l'échelle 100 %."),
      total > 1
        ? h("p", { classe: "impression__astuce" },
            "Pour assembler : coupez chaque feuille le long des tirets, à gauche et en haut, puis collez-la sur le bord de sa voisine. "
            + "Le repère en bas (A1, A2, B1…) donne sa place, comme ci-dessous.")
        : null),
    h("div", { classe: "impression__apercu", tabindex: "0", "aria-label": "Aperçu des feuilles" }, apercu),
  );
  const place = conteneur.querySelector(".impression__apercu").clientWidth / (decoupage.colonnes * LARGEUR_FEUILLE_APERCU);
  apercu.style.setProperty("--colonnes", String(decoupage.colonnes));
  apercu.style.setProperty("--zoom-apercu", String(Math.min(ZOOM_APERCU.max, Math.max(ZOOM_APERCU.min, place))));
  conteneur.querySelectorAll("button")[rangActif]?.focus({ preventScroll: true });
}
