---
name: rechercher
description: Cherche les ancêtres manquants ou non vérifiés dans les sources publiques et dépose des propositions à valider. À utiliser quand on demande de chercher des parents, une branche ou une génération de l'arbre.
argument-hint: "[numéro de personne, nom ou branche]"
---

Demande : $ARGUMENTS

1. Lis `docs/protocole-recherche.md` en entier avant la première recherche de la session.
2. `python3 -m arbre.cli frontiere` : choisis la personne demandée ou, à défaut, l'ancêtre sans parents le
   plus proche du point de départ. Annonce ton choix en une phrase.
3. Suis la boucle du protocole (section 4). Avant de consulter un nouveau site d'archives, lis ses
   conditions de réutilisation et résume-les. S'il faut les accepter, c'est à l'utilisateur de le faire.
4. Pour chaque trouvaille, écris une proposition (section 5) dans `donnees/propositions/`, puis dépose-la
   avec `python3 -m arbre.cli proposer`. Jamais d'écriture directe dans la base.
5. Bilan : trouvé, incertain, bloqué, prochaine piste. Rappelle que les propositions attendent dans
   `/gestion`, écran « À valider ».

Un captcha, une inscription, un paiement ou un refus d'accès : arrête-toi et dis-le. Ne contourne rien.
