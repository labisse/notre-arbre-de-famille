// Image d'un acte rangée dans `donnees/images/` : un aperçu, et un bouton pour l'ouvrir en grand.

import { h } from "./dom.js";

/**
 * @param {{ titre: string, image?: string | null }} source
 * @returns {HTMLElement | null} null si aucune image n'est rangée pour cette source
 */
export function imageActe(source) {
  if (!source.image) return null;
  return h(
    "figure",
    { classe: "image-acte" },
    h("img", { classe: "image-acte__apercu", src: source.image, alt: `Image du document : ${source.titre}`, loading: "lazy" }),
    h("figcaption", {},
      h("a", { classe: "bouton bouton--lien", href: source.image, target: "_blank", rel: "noopener" }, "Voir l'image en grand")),
  );
}
