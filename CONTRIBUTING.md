# Contribuer

Merci de votre intérêt. Une correction d'orthographe est aussi utile qu'une fonction.

## Avant tout : aucune vraie donnée familiale

Ni dans le code, ni dans les tests, ni dans une capture, une issue ou un message de version. Utilisez la
famille fictive : `python3 scripts/creer_demo.py`. Git garde tout : un nom publié par erreur reste dans
l'historique.

## Préparer

```bash
git clone https://github.com/labisse/notre-arbre-de-famille.git
cd notre-arbre-de-famille
python3 -m unittest discover -s tests -t .
npm test
```

Python 3.11+ et Node 22+ (pour les tests JavaScript seulement). Aucune dépendance à installer.

## Proposer un changement

1. Ouvrez une issue pour une nouvelle fonction, afin d'en parler avant de coder.
2. Créez une branche, écrivez le test, puis le code.
3. Lancez les deux suites de tests. Pour l'interface, essayez aussi au clavier et sur un petit écran.
4. Message : `type: description`, avec `feat`, `fix`, `docs`, `test`, `refactor`, `chore` ou `ci`.
5. Ouvrez une pull request qui dit ce qui change et pourquoi.

## Conventions

Elles sont dans [CLAUDE.md](CLAUDE.md), que Claude Code lit aussi. L'essentiel :

- noms, messages et documentation en français ; annotations de type en Python ;
- pas de nouvelle dépendance sans discussion ;
- aucun `innerHTML` : tout passe par `h()` ;
- texte de 19 px minimum, boutons de 57 px, vocabulaire courant, toujours un bouton « Annuler ».

## Ce qui ne sera pas accepté

- Écrire dans l'arbre le résultat d'une recherche sans validation humaine.
- Affaiblir le contrôle du statut « vérifié ».
- Parcourir automatiquement un site qui l'interdit, ou contourner un captcha.
- Collecter des coordonnées ou des réseaux sociaux de personnes vivantes.
