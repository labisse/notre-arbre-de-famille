# Protocole de recherche généalogique assistée

Méthode inspirée d'un [article de Frandroid](https://www.frandroid.com/culture-tech/intelligence-artificielle/3366089_jai-reconstitue-mon-arbre-genealogique-avec-lia-claude-700-ancetres-sur-14-generations-retrouves-en-une-semaine)
(décembre 2026), adaptée sur deux points : toute trouvaille passe par une **proposition à valider**, et les
sites qui interdisent les robots ne sont **pas** parcourus automatiquement.

Ce protocole sert aux deux modes : Claude Code le suit en entier ; le [mode API](mode-api.md) couvre la
recherche web et la lecture d'un acte dont vous avez déjà l'image.

## 1. Avant de commencer

- Saisir à la main dans `/gestion` ce que la famille sait déjà : soi, parents, grands-parents,
  arrière-grands-parents (statut « Connu par la famille »). C'est le point de départ.
- Demander à la famille : livrets de famille, faire-part, photos annotées, lieux d'origine.
- Ouvrir **une session par branche** (côté paternel, côté maternel) : une conversation trop longue
  consomme plus vite le quota et perd en précision.

## 2. Les quatre statuts de preuve

| Statut | Signification | Condition |
|---|---|---|
| Vérifié sur les registres | Lu sur un acte d'époque | Source jointe avec lien ou cote, et transcription |
| Connu par la famille | Mémoire ou papiers de famille | — |
| D'après un arbre en ligne | Repris d'un autre généalogiste | À revérifier sur un acte |
| À compléter | Informations manquantes | — |

L'erreur la plus gênante serait qu'une IA marque « vérifié » avant d'avoir lu l'acte : l'application
refuse ce statut sans acte joint.

## 3. Quelles sources, et comment

| Source | Ce qu'on y trouve | Accès |
|---|---|---|
| Fichier des décès INSEE via matchID | Dates et lieux exacts pour les décès depuis 1970. Renseigne, mais ne suffit pas pour « vérifié » (homonymes) | Bouton « Chercher dans le fichier des décès » de la fiche (API publique, 1 requête par seconde) |
| Archives départementales | État civil (en ligne jusque vers 1902 selon le département), registres paroissiaux, recensements, registres matricules | Navigateur, après lecture des conditions de réutilisation du site concerné |
| Mairies | Actes de moins de 100 à 120 ans | Courrier ou courriel : préparer un brouillon, l'utilisateur l'envoie |
| Mémoire des hommes, MemorialGenWeb | Soldats morts pour la France | Navigateur, après lecture des conditions du site |
| Archives nationales d'outre-mer | Bagnes, colonies | Navigateur, après lecture des conditions du site |
| Geneanet, Filae, Ancestry, MyHeritage, FamilySearch | Arbres d'autres généalogistes, relevés | **Consultation manuelle par l'utilisateur uniquement** : leurs conditions interdisent robots et accès automatisés |

## 4. La boucle de recherche

1. **Lister la frontière** : `python3 -m arbre.cli frontiere` donne les ancêtres sans parents connus
   (`parents_manquants`) puis ceux qui ne sont pas vérifiés (`a_verifier`), génération par génération.
2. **Choisir une personne**, la plus proche du point de départ d'abord.
3. **Chercher l'acte qui nomme ses parents**, selon l'époque :
   - décès après 1970 : fichier des décès, pour fixer les dates exactes ;
   - naissance après 1902 environ : acte en mairie, préparer la demande ; en attendant, les
     recensements (jusqu'en 1936 ou 1946) montrent les ménages et relient parents et enfants ;
   - de 1792 à 1902 environ : état civil. Passer par les tables décennales, puis viser l'**acte de
     mariage**, qui nomme les parents des deux époux et dit s'ils sont vivants ;
   - avant 1792 : registres paroissiaux (baptêmes, mariages, sépultures) ;
   - hommes nés entre 1847 et 1920 environ : fiche matricule, classe = année de naissance + 20.
4. **Lire l'acte.** La plupart des visionneuses suivent la norme IIIF : on peut demander l'agrandissement
   d'une zone précise (`…/x,y,largeur,hauteur/taille/0/default.jpg`) pour les passages difficiles.
   Transcrire mot à mot les passages utiles. Avant 1850, la lecture devient difficile : en cas de doute,
   le dire, ne pas deviner.
5. **Recouper** : au moins deux éléments concordants (date, lieu, métier, conjoint, parents). Une commune
   peut avoir changé de nom ou fusionné : chercher sous l'ancien nom.
6. **Rédiger la proposition** (format ci-dessous) et la déposer :
   `python3 -m arbre.cli proposer propositions.json`. Un lot est accepté ou refusé en entier.
7. **Garder l'image de la page lue** : `python3 -m arbre.cli image "LIEN" page.jpg`, où `LIEN` est
   exactement le lien de la source. L'image (JPEG) est rangée dans `donnees/images/` et s'affiche sous la
   source, sur la fiche et sur la carte « À valider » : rien n'est écrit dans la base. Une page par acte
   cité, jamais un registre entier, pour l'usage de la famille seulement (les sites interdisent le
   téléchargement en masse et la republication). L'enregistrer depuis la visionneuse ouverte dans le
   navigateur (bouton de téléchargement du site, ou image affichée) : plusieurs sites refusent les
   téléchargements hors navigateur, ne pas chercher à passer outre.
8. **L'utilisateur valide** dans `/gestion`, écran « À valider », en comparant avec le document.
9. Recommencer à l'étape 1. En fin de session : résumer ce qui a été trouvé, ce qui reste bloqué
   (actes en mairie, lacunes des registres) et les contradictions entre sources.

## 5. Format d'une proposition

Ajouter un parent, un conjoint ou un enfant (`lien` : `pere`, `mere`, `conjoint`, `enfant`) :

```json
{
  "type": "ajout_proche",
  "personne_id": 12,
  "justification": "Acte de mariage du 4 février 1862 : « fils de Pierre Martin, tisserand, et de feue Jeanne Bodin ».",
  "contenu": {
    "lien": "pere",
    "personne": {
      "prenoms": "Pierre",
      "nom": "Martin",
      "naissance_date": "1805",
      "naissance_precision": "vers",
      "profession": "Tisserand",
      "statut": "verifie"
    },
    "sources": [
      {
        "type": "acte_mariage",
        "titre": "Acte de mariage, Le Pin-en-Mauges, 1862",
        "url": "https://…/permalien-de-la-vue",
        "reference": "AD49, cote et numéro de vue",
        "transcription": "… fils majeur de Pierre Martin, tisserand, ici présent et consentant…"
      }
    ]
  }
}
```

Corriger ou compléter une fiche existante :

```json
{
  "type": "modification",
  "personne_id": 12,
  "justification": "Fiche matricule : né le 20 mars 1836 au May-sur-Èvre.",
  "contenu": {
    "champs": { "naissance_date": "1836-03-20", "naissance_lieu": "Le May-sur-Èvre" },
    "sources": [{ "type": "fiche_matricule", "titre": "Fiche matricule, classe 1856", "reference": "AD49, 1 R …" }]
  }
}
```

Dates : `AAAA`, `AAAA-MM` ou `AAAA-MM-JJ`, avec une précision `exacte`, `vers`, `avant` ou `apres`.
Types de source : `acte_naissance`, `acte_bapteme`, `acte_mariage`, `acte_deces`, `acte_sepulture`,
`recensement`, `fiche_matricule`, `fichier_deces_insee`, `arbre_en_ligne`, `temoignage_famille`, `autre`.

## 6. Garde-fous

- Un acte peut se tromper lui aussi (orthographe variable, date erronée) : noter les écarts.
- Les arbres communautaires font gagner du temps et propagent des erreurs : tout ce qui en vient reste
  « D'après un arbre en ligne » jusqu'à lecture d'un acte.
- Accepter les zones d'ombre : père inconnu, adoption, départ à l'étranger. Mieux vaut une branche
  arrêtée qu'une branche fausse.
- À la fin, exporter le fichier GEDCOM depuis `/gestion` pour garder une copie réutilisable ailleurs.

## 7. Importer un document de famille

Quand l'utilisateur fournit un arbre déjà dessiné (tableau, cahier, fichier) et demande de l'ajouter, on ne
passe pas par les propositions : on le transcrit en un **lot** que l'on importe d'un coup.

```json
{
  "sources": { "tableau": { "type": "temoignage_famille", "titre": "Tableau de famille", "reference": "donnees/documents/tableau.xlsx" } },
  "personnes": [
    { "cle": "moi", "id": 1, "attendu": { "nom": "Martin", "annee": 1971 } },
    { "cle": "pere", "prenoms": "Pierre", "nom": "Martin", "sexe": "H", "naissance_date": "1942", "sources": ["tableau"] },
    { "cle": "mere", "prenoms": "Jeanne", "nom": "Bodin", "sexe": "F", "vivant": true, "sources": ["tableau"] }
  ],
  "familles": [
    { "pere": "pere", "mere": "mere", "union": { "date": "1968" }, "enfants": ["moi"] }
  ]
}
```

- Une personne déjà dans l'arbre est désignée par son `id`, contrôlé par `attendu` ; sa fiche n'est pas réécrite.
- Les autres reçoivent le statut « Connu par la famille », sauf mention contraire. `verifie` reste refusé sans acte.
- Une famille a un père, une mère ou les deux ; les deux sont unis, les enfants leur sont rattachés.
- Tout ou rien : fiche qui ne correspond pas, doublon (mêmes prénoms, nom et date de naissance ; sans date,
  un homonyme déjà dans l'arbre suffit), enfant qui a déjà un autre parent, clé inconnue… et rien n'est importé.
- `python3 -m arbre.cli importer lot.json` fait un essai sans rien écrire. Regarder le résultat sur une copie
  (`--base donnees/apercu.sqlite`, configuration `arbre-apercu`), puis relancer avec `--appliquer` : la base est
  d'abord copiée dans `donnees/sauvegardes/`.
- Ne transcrire que ce que le document montre. Un lien que rien ne dessine clairement reste hors du lot et
  est signalé à l'utilisateur ; deux versions d'un même fait sont citées toutes les deux dans les notes.
