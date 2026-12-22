# Mise en ligne

Facultatif. Pour que la famille consulte l'arbre depuis chez elle, sur un site fermé par mot de passe et
caché des moteurs de recherche.

> **Avant de commencer.** L'arbre contient des données sur des personnes vivantes, visibles par tous ceux qui
> ont un mot de passe. Prévenez votre famille et retirez ce qu'elle ne souhaite pas voir en ligne.

## Deux mots de passe

- **Famille** : consulter l'arbre et raconter un souvenir.
- **Gestion** : tout faire, à l'adresse `/gestion`.

Tant qu'ils ne sont pas définis, le site reste fermé. Le minimum technique est de 4 caractères : c'est peu.
Choisissez une phrase de plusieurs mots, surtout pour la gestion.

## Avec Fly.io

Il faut un compte Fly.io (service payant à l'usage) et l'outil [`fly`](https://fly.io/docs/flyctl/install/).

1. Dans `fly.toml`, remplacez les deux `mon-arbre-de-famille` par un nom à vous, difficile à deviner. Utilisez
   le même nom ci-dessous.

2. Créez l'application et son espace de stockage :

   ```bash
   fly apps create mon-arbre-de-famille
   fly volumes create donnees --region cdg --size 1
   ```

3. Publiez le programme. Le site répond, mais il est encore fermé :

   ```bash
   fly deploy --ha=false
   ```

4. Si vous avez déjà un arbre, remplacez la base vide créée au démarrage par la vôtre :

   ```bash
   fly ssh console -C "mv /donnees/arbre.sqlite /donnees/arbre-vide.sqlite"
   fly ssh sftp put donnees/arbre.sqlite /donnees/arbre.sqlite
   ```

5. Définissez les mots de passe. La saisie est masquée et rien n'est écrit sur l'ordinateur ; le site
   redémarre, puis s'ouvre :

   ```bash
   python3 scripts/definir_mots_de_passe.py
   ```

L'image Docker ne contient que le programme : [`.dockerignore`](../.dockerignore) écarte tout le reste.

Pour publier une nouvelle version du programme sans toucher aux données, relancez l'étape 3. Pour changer les
mots de passe, relancez l'étape 5 : tout le monde devra se reconnecter.

## Après l'ouverture

**La base en ligne fait foi** : la famille y écrit. Ne la remplacez jamais par celle de votre ordinateur. Pour
en rapporter une copie :

```bash
mkdir -p donnees/sauvegardes
fly ssh sftp get /donnees/arbre.sqlite donnees/sauvegardes/en-ligne.sqlite
```

**Images d'actes** : certains services d'archives interdisent de les recopier sur un autre site. Vérifiez leurs
conditions avant d'envoyer une image. Le lien vers l'archive, lui, reste dans la fiche.

## Avec Docker, ailleurs

Définissez d'abord `ARBRE_MOT_DE_PASSE_FAMILLE` et `ARBRE_MOT_DE_PASSE_GESTION` dans votre terminal, puis :

```bash
docker build -t arbre .
docker run -p 127.0.0.1:8080:8080 -v arbre-donnees:/donnees \
  -e ARBRE_ORIGINE_PUBLIQUE=https://arbre.example.org \
  -e ARBRE_MOT_DE_PASSE_FAMILLE -e ARBRE_MOT_DE_PASSE_GESTION arbre
```

- Placez un serveur HTTPS devant : la session ne s'ouvre qu'en HTTPS.
- Faites-lui **remplacer l'en-tête `Fly-Client-IP`** par l'adresse réelle du visiteur. L'application s'en sert
  pour limiter les essais de mot de passe ; hors de Fly.io, un visiteur pourrait sinon le falsifier.

## Essayer l'écran de connexion chez soi

La configuration `arbre-mot-de-passe` de [`.claude/launch.json`](../.claude/launch.json) le lance avec la
famille fictive et deux mots de passe de démonstration.
