---
name: lire-acte
description: Transcrit la photo ou la capture d'un acte d'état civil ou d'un registre paroissial, puis dépose ce qu'il apprend sous forme de proposition. À utiliser quand l'utilisateur fournit l'image d'un acte.
argument-hint: "[image] [personne concernée] [lien ou cote]"
---

Demande : $ARGUMENTS

1. Il faut trois choses : l'image, la personne concernée, et le lien ou la cote de l'acte. Demande ce qui manque.
2. Transcris mot à mot les passages utiles. Mot illisible : `[illisible]`. Doute : `[lecture incertaine : …]`.
3. Vérifie que l'acte concerne bien cette personne : au moins deux éléments concordants (date, lieu,
   métier, conjoint, parents). Sinon, dis-le et ne propose rien.
4. Rédige la proposition (`docs/protocole-recherche.md`, section 5) avec la transcription, puis dépose-la avec
   `python3 -m arbre.cli proposer`.
5. Range l'image : `python3 -m arbre.cli image "LIEN OU COTE" page.jpg`, avec exactement le repère de la source.
