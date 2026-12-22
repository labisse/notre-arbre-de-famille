// Accès à l'API du serveur. Toute erreur devient une ErreurApi avec un message lisible.

/** Erreur renvoyée par le serveur : message lisible, et champ concerné s'il y en a un. */
export class ErreurApi extends Error {
  /**
   * @param {string} message
   * @param {string|null} [champ] nom du champ de formulaire concerné
   * @param {number} [code] code HTTP
   */
  constructor(message, champ = null, code = 0) {
    super(message);
    this.name = "ErreurApi";
    this.champ = champ;
    this.code = code;
  }
}

async function appeler(methode, chemin, corps = {}) {
  const options = { method: methode };
  if (methode !== "GET") {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(corps);
  }
  let reponse;
  try {
    reponse = await fetch(chemin, options);
  } catch {
    throw new ErreurApi("L'application ne répond pas. Vérifiez qu'elle est bien démarrée, puis réessayez.");
  }
  if (reponse.status === 401) location.assign("/connexion"); // en ligne, session de trois mois terminée
  const enveloppe = await reponse.json().catch(() => null);
  if (!enveloppe || !enveloppe.succes) {
    throw new ErreurApi(enveloppe?.erreur || "Une erreur est survenue. Réessayez.", enveloppe?.champ, reponse.status);
  }
  return enveloppe.donnees;
}

/** Une fonction par route du serveur (voir docs/api-http.md). */
export const api = Object.freeze({
  arbre: () => appeler("GET", "/api/arbre"),
  personne: (id) => appeler("GET", `/api/personnes/${id}`),
  creerPersonne: (donnees) => appeler("POST", "/api/personnes", donnees),
  saisirDepart: (personnes) => appeler("POST", "/api/depart", { personnes }),
  modifierPersonne: (id, donnees) => appeler("PUT", `/api/personnes/${id}`, donnees),
  supprimerPersonne: (id) => appeler("DELETE", `/api/personnes/${id}`),
  ajouterProche: (id, corps) => appeler("POST", `/api/personnes/${id}/proches`, corps),
  changerParent: (id, role, parentId) => appeler("PUT", `/api/personnes/${id}/parents`, { role, parent_id: parentId }),
  ajouterSource: (id, donnees) => appeler("POST", `/api/personnes/${id}/sources`, donnees),
  supprimerSource: (id) => appeler("DELETE", `/api/sources/${id}`),
  ajouterSouvenir: (id, donnees) => appeler("POST", `/api/personnes/${id}/souvenirs`, donnees),
  souvenirs: () => appeler("GET", "/api/souvenirs"),
  classerSouvenir: (id, statut) => appeler("PUT", `/api/souvenirs/${id}`, { statut }),
  propositions: () => appeler("GET", "/api/propositions"),
  accepterProposition: (id) => appeler("POST", `/api/propositions/${id}/accepter`),
  rejeterProposition: (id) => appeler("POST", `/api/propositions/${id}/rejeter`),
  definirRacine: (id) => appeler("PUT", "/api/racine", { personne_id: id }),
  rechercherDeces: (id) => appeler("POST", `/api/personnes/${id}/recherche-deces`),
});
