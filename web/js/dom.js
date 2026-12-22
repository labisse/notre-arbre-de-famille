// Petits outils d'affichage. Tout texte passe par des nœuds texte : jamais de HTML injecté.

const PROPRIETES = new Set([
  "value", "checked", "disabled", "hidden", "type", "name", "id", "href", "target", "rel",
  "placeholder", "required", "min", "max", "rows", "selected", "open", "tabIndex", "inputMode", "autocomplete",
]);

/**
 * Crée un élément. `classe` pour la classe CSS, `onclick`… pour les événements.
 * @param {string} balise
 * @param {Record<string, unknown>} [attributs]
 * @param {...(Node|string|null|undefined|false|Array)} enfants
 * @returns {HTMLElement}
 */
export function h(balise, attributs = {}, ...enfants) {
  const element = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === null || valeur === undefined) continue;
    if (cle === "classe") element.className = String(valeur);
    else if (cle.startsWith("on") && typeof valeur === "function") element.addEventListener(cle.slice(2), valeur);
    else if (PROPRIETES.has(cle)) element[cle] = valeur;
    else if (valeur !== false) element.setAttribute(cle, valeur === true ? "" : String(valeur));
  }
  element.append(...enfants.flat(Infinity).filter((enfant) => enfant !== null && enfant !== undefined && enfant !== false));
  return element;
}

/** Remplace le contenu d'un élément, en ignorant les morceaux absents (null, false). */
export function remplir(element, ...enfants) {
  element.replaceChildren(...enfants.flat(Infinity).filter((enfant) => enfant !== null && enfant !== undefined && enfant !== false));
}

const ESPACE_SVG = "http://www.w3.org/2000/svg";

/** Crée un élément SVG avec ses attributs. */
export function svg(balise, attributs = {}) {
  const element = document.createElementNS(ESPACE_SVG, balise);
  for (const [cle, valeur] of Object.entries(attributs)) element.setAttribute(cle, String(valeur));
  return element;
}

let minuterieAnnonce = null;

/** Affiche un court message de confirmation, lu aussi par les lecteurs d'écran. */
export function annoncer(message, type = "info") {
  const zone = document.getElementById("annonce");
  if (!zone) return;
  zone.textContent = message;
  zone.dataset.type = type;
  zone.dataset.visible = "oui";
  clearTimeout(minuterieAnnonce);
  minuterieAnnonce = setTimeout(() => {
    zone.dataset.visible = "non";
  }, 6000);
}

/** Réglage gardé dans ce navigateur, ou la valeur par défaut. */
export function lireReglage(cle, defaut) {
  try {
    const valeur = localStorage.getItem(`arbre.${cle}`);
    return valeur === null ? defaut : JSON.parse(valeur);
  } catch {
    return defaut; // stockage indisponible (navigation privée) : on garde la valeur par défaut
  }
}

/** Garde un réglage d'affichage dans ce navigateur. */
export function ecrireReglage(cle, valeur) {
  try {
    localStorage.setItem(`arbre.${cle}`, JSON.stringify(valeur));
  } catch {
    // Réglage non mémorisé : sans conséquence, il reste appliqué pour la session.
  }
}
