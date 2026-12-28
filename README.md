# Échecs Coach

Jouez contre des bots de 400 à 3200 Elo et comprenez chaque coup, en français. Stockfish 19 tourne dans votre navigateur : rien à installer, aucun droit administrateur, et ça marche hors ligne.

## Lancer

**Le plus simple :** ouvrez [`echecs.html`](echecs.html) sur GitHub, cliquez sur « Download raw file », puis double-cliquez sur le fichier téléchargé.

**Avec mise à jour automatique (Windows 10 ou 11) :** téléchargez [`Lancer.bat`](Lancer.bat) de la même façon. À chaque lancement, il récupère la dernière version du dépôt dans votre dossier utilisateur et l'ouvre. Sans connexion, il ouvre la version déjà présente.

**En ligne :** dans Settings, Pages, choisissez « Deploy from a branch », `main`, `/ (root)`. Le site sera à l'adresse `https://axjox.github.io/Chess/`. Dans Edge ou Chrome, « Installer l'application » (dans la barre d'adresse) en fait une appli avec sa propre fenêtre, sans droits administrateur ; elle marche aussi hors ligne.

## Ce que fait l'outil

- **Bots variés.** 11 adversaires, ou un niveau et un style sur mesure (attaquant, positionnel, solide, piégeur, équilibré). Les ouvertures et les choix sont tirés au sort : les parties diffèrent.
- **Coach.** Chaque coup reçoit une note et ses raisons : fourchette, clouage, menace de mat, pièce en prise, développement… Pour un mauvais coup : ce qui ne va pas, la punition, et ce qu'il fallait jouer.
- **Indice**, en deux temps : le thème et la pièce, puis le coup.
- **Que menace l'adversaire ?** montre ce qu'il jouerait si vous passiez votre tour.
- **Et si je jouais…** juge un coup sans toucher à la partie.
- **Mes parties** garde toutes vos parties avec leur analyse : revoir, reprendre une partie en cours, filtrer, suivre sa précision, exporter et importer en PGN.
- **Analyse complète** après la partie, ou d'un PGN de Chess.com ou Lichess. Une position FEN peut aussi être analysée ou jouée.

## Limites

- L'historique est propre à chaque navigateur, et le site et le fichier local ont chacun le leur. Effacer les données du navigateur l'efface aussi : pensez à « Exporter toutes les parties ».
- L'Elo des bots a été mesuré contre Stockfish bridé (`UCI_Elo`), sur 14 à 40 parties par palier : comptez ±100 à 200 points, et davantage face aux classements de Chess.com. Les niveaux 400 à 1000 sont estimés de proche en proche, et 3200 n'a pas été mesuré.
- Les explications viennent de règles appliquées aux calculs de Stockfish, pas d'une IA qui rédige. Les idées stratégiques subtiles peuvent être résumées de façon générale.

## Développer

```bash
npm ci --ignore-scripts
npm test
npm run build
```

`npm run build` régénère `echecs.html` ; ne le modifiez pas à la main. `node scripts/e2e.cjs` joue une partie dans un vrai navigateur (Playwright requis). `npm run calibrate -- 1600 1600 40` mesure un bot.

Sur `main`, une action GitHub reconstruit le fichier à chaque modification et installe chaque lundi la dernière version de Stockfish, si les tests passent.

## Licence

GPL-3.0. Contient [Stockfish.js](https://github.com/nmrugg/stockfish.js) et [chessground](https://github.com/lichess-org/chessground) (GPL-3.0), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2), les [ouvertures de Lichess](https://github.com/lichess-org/chess-openings) (CC0), les pièces de Colin M.L. Burnett (GPL) et la police Schibsted Grotesk (OFL).
