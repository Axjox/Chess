// Mesure le niveau réel des bots contre Stockfish bridé (UCI_Elo).
// node scripts/calibrate.mjs <elo bot> <elo adversaire> <parties>
import { Chess } from 'chess.js';
import { nodeEngine } from './node-engine.mjs';
import { botMove, STYLES } from '../src/bot.js';
import { parseOpenings } from '../src/openings.js';
import { compactOpenings } from './openings.mjs';

const [botElo, refElo, games = 40] = process.argv.slice(2).map(Number);
const { book } = parseOpenings(compactOpenings(new URL('../', import.meta.url)));
const A = nodeEngine(), B = nodeEngine();
const styles = Object.keys(STYLES);
let score = 0;
// Stockfish bridé fixe son choix à la profondeur 1 + niveau : inutile d'aller au-delà.
const x = (refElo - 1320) / (3190 - 1320);
const refDepth = 2 + Math.max(0, Math.ceil(((37.2473 * x - 40.8525) * x + 22.2943) * x - 0.311438));
for (let g = 0; g < games; g++) {
  const c = new Chess(), start = c.fen(), hist = [];
  const color = g % 2 ? 'b' : 'w';
  while (!c.isGameOver() && hist.length < 300) {
    let u;
    if (c.turn() === color) {
      u = await botMove(A, { startFen: start, history: hist, fen: c.fen(), bot: { elo: botElo, style: styles[g % 5] }, book });
    } else if (hist.length < 4 && book.get(hist.join(' '))) {
      u = [...book.get(hist.join(' '))].sort((a, b) => b[1] * Math.random() - a[1] * Math.random())[0][0];
    } else {
      // refElo < 1320 : l'adversaire est un autre bot.
      u = refElo < 1320
        ? await botMove(B, { startFen: start, history: hist, fen: c.fen(), bot: { elo: refElo, style: styles[(g + 2) % 5] } })
        : (await B.analyse({ fen: start, moves: hist, depth: refDepth, movetime: 1500, options: { UCI_LimitStrength: true, UCI_Elo: refElo } })).best;
    }
    c.move(u);
    hist.push(u);
  }
  score += c.isCheckmate() ? (c.turn() === color ? 0 : 1) : 0.5;
}
const p = Math.min(0.99, Math.max(0.01, score / games));
console.log(`bot ${botElo} vs ${refElo}: ${score}/${games} => ~${Math.round(refElo - 400 * Math.log10(1 / p - 1))}`);
A.close(); B.close();
