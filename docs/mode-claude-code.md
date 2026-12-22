# Mode Claude Code

Le mode le plus complet : vous discutez avec Claude, qui connaît déjà les règles du projet grâce à
[`CLAUDE.md`](../CLAUDE.md).

## Ouvrir le projet

1. Clonez le dépôt (voir le [README](../README.md#démarrer-en-deux-minutes)).
2. **Dans l'app Claude** : onglet Code, choisissez le dossier du projet, vérifiez que la session s'exécute
   en local, puis écrivez votre demande.
   **Dans le terminal** : `cd notre-arbre-de-famille`, puis `claude`.
3. Tapez `/demarrer`.

## Les quatre commandes

| Commande | Ce qu'elle fait |
|---|---|
| `/demarrer` | Vérifie l'installation, lance l'application, guide la première saisie |
| `/rechercher [personne ou branche]` | Cherche dans les sources publiques et dépose des propositions |
| `/lire-acte [image] [personne] [lien ou cote]` | Transcrit un acte et propose ce qu'il apprend |
| `/importer-document [fichier]` | Transcrit un tableau ou un arbre de famille, essai à blanc d'abord |

Vous pouvez aussi écrire normalement : « cherche les parents de mon arrière-grand-père maternel ».

## Une séance type

1. Saisissez ce que la famille sait dans `/gestion#/depart`.
2. `/rechercher côté maternel`. Claude annonce la personne choisie, cherche, puis dépose ses propositions.
3. Ouvrez `/gestion`, « À valider ». Comparez chaque carte avec le document, puis acceptez ou refusez.
4. Dites « continue » : la frontière a avancé.

Une session par branche donne de meilleurs résultats qu'une très longue conversation.

## Ce que Claude peut faire sans demander

Les réglages partagés sont dans [`.claude/settings.json`](../.claude/settings.json) :

- **permis** : lire la frontière, déposer des propositions, lancer les tests, créer la démonstration ;
- **sur accord** : importer un document, interroger la base avec `sqlite3` ;
- **interdit** : lire `.env` et la clé de session, modifier le fichier de la base, récupérer les pages des
  sites qui interdisent les robots.

Ces réglages complètent les règles de `CLAUDE.md`, ils ne remplacent pas votre relecture. Pour vos
préférences personnelles, utilisez `.claude/settings.local.json` et `CLAUDE.local.md`, ignorés par Git.

## Lancer l'application depuis l'app

[`.claude/launch.json`](../.claude/launch.json) déclare quatre configurations : `arbre` (votre arbre),
`arbre-demo` (famille fictive), `arbre-apercu` (copie pour essayer un import) et `arbre-mot-de-passe`
(écran de connexion). Demandez par exemple « lance arbre-demo ».

## Navigateur et archives

Beaucoup de visionneuses d'archives ne s'ouvrent que dans un vrai navigateur. Claude peut en utiliser un si
vous l'y autorisez. Il s'arrête devant un captcha, une inscription ou des conditions à accepter : c'est à
vous de décider.
