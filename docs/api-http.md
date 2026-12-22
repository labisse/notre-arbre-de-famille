# API HTTP locale

Le serveur expose à l'interface une API JSON sur `http://127.0.0.1:8765/api/`. À ne pas confondre avec
l'API Claude, décrite dans [mode-api.md](mode-api.md).

Toutes les réponses ont la même forme :

```json
{ "succes": true, "donnees": {}, "erreur": null, "champ": null }
```

En cas de refus, `erreur` contient un message lisible et `champ` le champ concerné.

## Routes

La dernière colonne indique qui peut appeler la route sur un site en ligne. En local, il n'y a pas de mot de passe.

| Méthode | Route | Rôle | En ligne |
|---|---|---|---|
| GET | `/api/arbre` | Tout l'arbre | famille |
| GET | `/api/personnes/{id}` | Fiche, documents, souvenirs publiés | famille |
| POST | `/api/personnes/{id}/souvenirs` | Laisser un souvenir ou signaler une erreur | famille |
| POST | `/api/personnes` | Créer une fiche | gestion |
| PUT, DELETE | `/api/personnes/{id}` | Modifier, supprimer | gestion |
| POST | `/api/depart` | Saisir la famille proche | gestion |
| POST | `/api/personnes/{id}/proches` | Ajouter un parent, conjoint ou enfant | gestion |
| PUT | `/api/personnes/{id}/parents` | Relier ou détacher un parent | gestion |
| POST | `/api/personnes/{id}/sources` | Joindre un document | gestion |
| DELETE | `/api/sources/{id}` | Retirer un document | gestion |
| PUT, DELETE | `/api/unions/{id}` | Modifier, supprimer une union | gestion |
| GET | `/api/souvenirs?statut=nouveau` | Messages de la famille | gestion |
| PUT | `/api/souvenirs/{id}` | Publier ou classer | gestion |
| GET | `/api/propositions?statut=en_attente` | Propositions | gestion |
| POST | `/api/propositions` | Déposer une proposition | gestion |
| POST | `/api/propositions/{id}/accepter` | Appliquer à l'arbre | gestion |
| POST | `/api/propositions/{id}/rejeter` | Écarter | gestion |
| PUT | `/api/racine` | Changer le point de départ | gestion |
| GET | `/api/frontiere` | Ancêtres à chercher | gestion |
| POST | `/api/personnes/{id}/recherche-deces` | Interroger le fichier des décès | gestion |
| GET | `/api/export/gedcom` | Télécharger l'arbre | gestion |

## Exemples

```bash
curl -s http://127.0.0.1:8765/api/frontiere
```

```bash
curl -s -X POST http://127.0.0.1:8765/api/propositions \
  -H "Content-Type: application/json" \
  -d '{"type":"modification","personne_id":12,"justification":"Recensement de 1906","contenu":{"champs":{"profession":"Tisserand"},"sources":[{"type":"recensement","titre":"Recensement, Cholet, 1906","reference":"vue 12"}]}}'
```

Le format des propositions est détaillé dans le [protocole](protocole-recherche.md#5-format-dune-proposition).
Une recherche automatisée ne doit appeler que `frontiere` et `propositions` : accepter reste un geste humain.
