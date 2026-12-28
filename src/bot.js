// Les bots : Stockfish propose plusieurs coups, le bot en choisit un selon
// son niveau (bruit d'évaluation), son style et le hasard.
import { Chess } from 'chess.js';
import { toCp } from './engine.js';

export const STYLES = {
  equilibre: 'Équilibré',
  attaquant: 'Attaquant',
  positionnel: 'Positionnel',
  solide: 'Solide',
  piegeur: 'Piégeur',
};

export const BOTS = [
  { id: 'lea', name: 'Léa', elo: 400, style: 'equilibre', bio: 'Découvre les règles, oublie souvent ses pièces.' },
  { id: 'hugo', name: 'Hugo', elo: 700, style: 'attaquant', bio: 'Fonce sur le roi sans trop réfléchir.' },
  { id: 'ines', name: 'Inès', elo: 1000, style: 'solide', bio: 'Joue la sécurité, échange volontiers.' },
  { id: 'karim', name: 'Karim', elo: 1200, style: 'piegeur', bio: 'Tend des pièges dès l’ouverture.' },
  { id: 'margot', name: 'Margot', elo: 1400, style: 'positionnel', bio: 'Développe ses pièces et occupe le centre.' },
  { id: 'theo', name: 'Théo', elo: 1600, style: 'attaquant', bio: 'Joueur de club, aime les sacrifices.' },
  { id: 'nadia', name: 'Nadia', elo: 1800, style: 'equilibre', bio: 'Punit la plupart des fautes tactiques.' },
  { id: 'viktor', name: 'Viktor', elo: 2000, style: 'solide', bio: 'Donne peu, attend votre erreur.' },
  { id: 'sofia', name: 'Sofia', elo: 2300, style: 'positionnel', bio: 'Niveau maître, vous étouffe lentement.' },
  { id: 'magnus', name: 'Le Maître', elo: 2600, style: 'attaquant', bio: 'Niveau grand maître, attaque avec précision.' },
  { id: 'stockfish', name: 'Stockfish', elo: 3200, style: 'equilibre', bio: 'Pleine puissance. Bonne chance.' },
];

// [elo, bruit en centipions, profondeur, nombre de coups considérés]
export const LEVELS = [
  [400, 460, 1, 60],
  [700, 210, 1, 60],
  [1000, 135, 2, 50],
  [1300, 98, 3, 40],
  [1600, 60, 5, 30],
  [1900, 52, 6, 20],
  [2200, 50, 7, 18],
  [2600, 34, 8, 12],
  [3200, 3, 18, 3],
];

export function levelFor(elo) {
  const e = Math.min(3200, Math.max(400, elo));
  const i = Math.max(1, LEVELS.findIndex((l) => l[0] >= e));
  const [a, b] = [LEVELS[i - 1], LEVELS[i]];
  const t = (e - a[0]) / (b[0] - a[0]);
  const mix = (k) => a[k] + (b[k] - a[k]) * t;
  return { noise: mix(1), depth: Math.round(mix(2)), multipv: Math.round(mix(3)) };
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const dist = (a, b) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a[1] - b[1]));

/** Affinité d'un coup avec un style, environ entre -1 et 1. */
export function styleBonus(style, m, chess) {
  const them = m.color === 'w' ? 'b' : 'w';
  const fwd = (m.to[1] - m.from[1]) * (m.color === 'w' ? 1 : -1);
  const check = /[+#]/.test(m.san);
  if (style === 'attaquant') {
    const k = chess.findPiece({ type: 'k', color: them })[0];
    const closer = dist(m.from, k) - dist(m.to, k);
    return (check ? 0.5 : 0) + Math.max(-0.3, Math.min(0.4, closer * 0.15)) + (m.captured ? 0.2 : 0) +
      (m.piece === 'p' && fwd === 2 ? 0.15 : 0);
  }
  if (style === 'solide') {
    const even = m.captured && VAL[m.captured] === VAL[m.piece];
    return (m.san.startsWith('O-O') ? 0.8 : 0) + (even ? 0.6 : 0) + (m.to[1] === '4' || m.to[1] === '5' ? -0.2 : 0) +
      (m.piece === 'p' && 'fgh'.includes(m.from[0]) ? -0.4 : 0);
  }
  if (style === 'positionnel') {
    const develop = 'nb'.includes(m.piece) && m.from[1] === (m.color === 'w' ? '1' : '8');
    return (develop ? 0.5 : 0) + ('cdef'.includes(m.to[0]) && '3456'.includes(m.to[1]) ? 0.3 : 0) +
      (m.piece === 'r' && fwd === 0 ? 0.2 : 0) + (check ? -0.2 : 0);
  }
  if (style === 'piegeur') {
    // Coup qui laisse une prise « tentante » à l'adversaire ou crée une menace.
    const bait = chess.isAttacked(m.to, them) && !m.captured;
    return (bait ? 0.6 : 0) + (check ? 0.3 : 0);
  }
  return 0;
}

const gumbel = (rng) => -Math.log(-Math.log(Math.min(0.999999, Math.max(1e-9, rng()))));

/** Choisit un coup parmi les lignes de Stockfish. */
export function pickMove(fen, lines, { elo, style }, rng = Math.random) {
  const { noise } = levelFor(elo);
  const chess = new Chess(fen);
  const legal = new Map(chess.moves({ verbose: true }).map((m) => [m.lan, m]));
  const pool = lines.filter((l) => legal.has(l.pv[0]));
  if (!pool.length) return null;
  const top = Math.max(...pool.map(toCp));
  // Un bon joueur ne rate pas un mat qu'il a calculé.
  if (elo >= 1300 && top > 9000) return pool.find((l) => toCp(l) === top).pv[0];
  const flair = 12 + noise * 0.5;
  let best = null, bestScore = -Infinity;
  for (const l of pool) {
    const cp = Math.max(-1500, Math.min(1500, toCp(l)));
    const s = cp + gumbel(rng) * noise + flair * styleBonus(style, legal.get(l.pv[0]), chess);
    if (s > bestScore) [best, bestScore] = [l.pv[0], s];
  }
  return best;
}

/** Tirage pondéré dans la bibliothèque d'ouvertures. */
export function pickBook(book, history, elo, rng = Math.random) {
  // Les débutants sortent vite de la théorie.
  const maxPly = elo < 600 ? 2 : elo < 1000 ? 4 : elo < 1500 ? 8 : elo < 2200 ? 12 : 16;
  if (history.length >= maxPly) return null;
  const next = book.get(history.join(' '));
  if (!next) return null;
  const all = [...next];
  const total = all.reduce((s, [, n]) => s + n, 0);
  // Les coups marginaux n'existent que par leurs curiosités : on les écarte.
  const pool = all.filter(([, n]) => n / total >= 0.02 && (total > 3 || n > 1));
  let r = rng() * pool.reduce((s, [, n]) => s + n, 0);
  for (const [uci, n] of pool) if ((r -= n) < 0) return uci;
  return null;
}

export async function botMove(engine, { startFen, history, fen, bot, book }, rng = Math.random) {
  if (book) {
    const b = pickBook(book, history, bot.elo, rng);
    if (b) return b;
  }
  const { depth, multipv } = levelFor(bot.elo);
  const res = await engine.analyse({ fen: startFen, moves: history, multipv, depth, movetime: 2500 });
  if (!res) return null;
  return pickMove(fen, res.lines, bot, rng) ?? res.best;
}
