// Le coach : traduit les calculs de Stockfish en raisons lisibles en français.
import { Chess } from 'chess.js';
import { toCp } from './engine.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const LE = { p: 'le pion', n: 'le cavalier', b: 'le fou', r: 'la tour', q: 'la dame', k: 'le roi' };
const UN = { p: 'un pion', n: 'un cavalier', b: 'un fou', r: 'une tour', q: 'une dame', k: 'un roi' };
const FEM = { r: true, q: true };
const LETTER = { K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' };
const FILES = 'abcdefgh';
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const other = (c) => (c === 'w' ? 'b' : 'w');
const e = (t) => (FEM[t] ? 'e' : '');
const pts = (n) => `${n} point${n > 1 ? 's' : ''}`;
const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' et ' + a.at(-1));

export const frSan = (san) => san.replace(/[KQRBN]/g, (c) => LETTER[c]);
const load = (fen) => new Chess(fen, { skipValidation: true });
const uciMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

/** Suite de coups UCI -> [{ san, fen, uci, no }] prêts à afficher. */
export function pvMoves(fen, pv, max = 8) {
  const c = load(fen), out = [];
  for (const u of pv.slice(0, max)) {
    const no = c.moveNumber(), white = c.turn() === 'w';
    let m;
    try { m = c.move(uciMove(u)); } catch { break; }
    out.push({ san: frSan(m.san), fen: c.fen(), uci: u, no: white ? `${no}.` : out.length ? '' : `${no}…` });
  }
  return out;
}

export function winPct(cp) {
  if (cp > 9000) return 100;
  if (cp < -9000) return 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export const accuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

/** Évaluation en mots, du point de vue des Blancs. */
export function describeEval(cpWhite) {
  if (Math.abs(cpWhite) > 9000) {
    const n = 10000 - Math.abs(cpWhite);
    return n === 0 ? 'Échec et mat' : `Mat en ${n} pour les ${cpWhite > 0 ? 'Blancs' : 'Noirs'}`;
  }
  const a = Math.abs(cpWhite), who = cpWhite > 0 ? 'Les Blancs' : 'Les Noirs';
  if (a < 35) return 'Position équilibrée';
  if (a < 90) return `${who} sont un peu mieux`;
  if (a < 200) return `${who} ont un net avantage`;
  if (a < 500) return `${who} ont un gros avantage`;
  return `${who} sont gagnants`;
}

// --- Briques d'analyse -----------------------------------------------------

export function flipTurn(fen) {
  if (load(fen).inCheck()) return null;
  const p = fen.split(' ');
  p[1] = other(p[1]);
  p[3] = '-';
  return p.join(' ');
}

function leastCapture(c, sq) {
  const from = c.attackers(sq, c.turn()).sort((a, b) => (VAL[c.get(a).type] || 99) - (VAL[c.get(b).type] || 99));
  for (const f of from) {
    const last = sq[1] === '8' || sq[1] === '1';
    try { return c.move({ from: f, to: sq, promotion: c.get(f).type === 'p' && last ? 'q' : undefined }); } catch { /* clouée */ }
  }
  return null;
}
/** Gain net du camp au trait en prenant sur la case (échange complet). */
export function see(c, sq) {
  const v = VAL[c.get(sq)?.type] ?? 0;
  const m = leastCapture(c, sq);
  if (!m) return 0;
  const gain = v - see(c, sq);
  c.undo();
  return Math.max(0, gain);
}
/** Pièces adverses que le camp au trait peut gagner. */
function winnable(fen) {
  const out = new Map();
  if (!fen) return out;
  const c = load(fen);
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color === c.turn() || p.type === 'k') continue;
    const g = see(c, p.square);
    if (g > 0) out.set(p.square, { ...p, gain: g });
  }
  return out;
}
function mateInOne(fen) {
  if (!fen) return null;
  return load(fen).moves().find((s) => s.endsWith('#')) ?? null;
}
export function material(c, color) {
  let s = 0;
  for (const row of c.board()) for (const p of row) if (p) s += p.color === color ? VAL[p.type] : -VAL[p.type];
  return s;
}
const piecesLeft = (c) => c.board().flat().filter((p) => p && !'pk'.includes(p.type)).length;

/** Gain matériel réel du camp au trait au bout de la variante, échange fini. */
function pvGain(fen, pv, max = 8) {
  const c = load(fen), me = c.turn(), start = material(c, me);
  let last = null, n = 0;
  for (const u of pv.slice(0, max)) {
    try { last = c.move(uciMove(u)); n++; } catch { break; }
  }
  if (!last) return 0;
  let g = material(c, me) - start;
  // La variante s'arrête parfois en plein échange : on le termine.
  const pending = Math.max(0, ...[...winnable(c.fen()).values()].map((p) => p.gain));
  g += c.turn() === me ? pending : -pending;
  return n ? g : 0;
}

const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
function ray(c, sq, [dx, dy]) {
  const found = [];
  let x = FILES.indexOf(sq[0]) + dx, y = +sq[1] + dy;
  while (x >= 0 && x < 8 && y >= 1 && y <= 8 && found.length < 2) {
    const p = c.get(FILES[x] + y);
    if (p) found.push({ ...p, square: FILES[x] + y });
    x += dx; y += dy;
  }
  return found;
}
function isPassed(c, sq, color) {
  const f = FILES.indexOf(sq[0]);
  for (let i = Math.max(0, f - 1); i <= Math.min(7, f + 1); i++) {
    for (let r = 2; r <= 7; r++) {
      const p = c.get(FILES[i] + r);
      if (p?.type === 'p' && p.color !== color && (color === 'w' ? r > +sq[1] : r < +sq[1])) return false;
    }
  }
  return true;
}
const pawnsOnFile = (c, file, color) =>
  [2, 3, 4, 5, 6, 7].filter((r) => { const p = c.get(file + r); return p?.type === 'p' && p.color === color; }).length;
const mobility = (c, sq) => {
  const p = c.get(sq);
  const d = DIRS[p.type];
  if (!d) return 0;
  let n = 0;
  for (const [dx, dy] of d) {
    let x = FILES.indexOf(sq[0]) + dx, y = +sq[1] + dy;
    while (x >= 0 && x < 8 && y >= 1 && y <= 8) { n++; if (c.get(FILES[x] + y)) break; x += dx; y += dy; }
  }
  return n;
};

/**
 * Raisons pour lesquelles un coup est utile, les plus fortes d'abord.
 * ctx : { pv, cp (point de vue du joueur, après le coup), prevUci }
 */
export function reasons(fen, uci, { pv = [uci], cp = null, prevUci = null } = {}) {
  const out = [];
  const add = (w, tag, text) => out.push({ w, tag, text });
  const before = load(fen), after = load(fen);
  const legal = before.moves().length;
  const m = after.move(uciMove(uci));
  const me = m.color, them = other(me), to = m.to;
  const type = m.promotion ?? m.piece;
  const phaseOpening = before.moveNumber() <= 12;
  const endgame = piecesLeft(before) <= 5;

  if (after.isCheckmate()) return [{ w: 100, tag: 'mat', text: 'C’est échec et mat : le roi n’a plus aucune case et rien ne peut parer l’échec.' }];
  if (after.isStalemate()) return [{ w: 100, tag: 'pat', text: 'C’est pat : l’adversaire n’a plus de coup légal, la partie est nulle.' }];
  if (legal === 1) add(95, 'force', 'C’est le seul coup légal de la position.');
  else if (before.inCheck()) add(40, 'echec', m.captured ? 'Pare l’échec en capturant.' : m.piece === 'k' ? 'Met le roi hors d’échec.' : 'Pare l’échec en s’interposant.');

  if (cp != null && cp > 9000) add(98, 'mat', `Mène à un mat forcé en ${Math.max(1, 10000 - cp)} coup${10000 - cp > 1 ? 's' : ''}, quoi que réponde l’adversaire.`);

  const risk = see(after, to); // ce que l'adversaire gagne en reprenant
  const safe = risk <= 0;
  const forced = pvGain(fen, pv);
  const matBefore = material(before, me);
  const sound = cp == null || cp / 100 >= matBefore + forced * 0.4 - 0.5;

  // Captures
  if (m.captured) {
    const v = VAL[m.captured], net = v - risk;
    if (prevUci?.slice(2, 4) === to && before.get(to)) {
      add(70, 'reprise', `Reprend ${LE[m.captured]} en ${to}${material(after, me) === 0 ? ' et rétablit l’égalité matérielle' : ''}.`);
    } else if (v === 1 && forced < 1) {
      add(44, 'echange', `Prend le pion ${to}, même si l’adversaire pourra récupérer un pion plus tard.`);
    } else if (risk === 0) {
      add(85, 'gain', `Gagne ${UN[m.captured]} : rien ne peut reprendre en ${to} de façon rentable (+${pts(v)}).`);
    } else if (net > 0) {
      add(82, 'gain', `Prend ${UN[m.captured]} contre ${UN[m.piece]} : l’échange rapporte ${pts(net)}.`);
    } else if (net === 0) {
      add(45, 'echange', `Échange ${UN[m.piece]} contre ${UN[m.captured]}.` +
        (matBefore >= 2 ? ' Avec un avantage matériel, simplifier rapproche de la victoire.' : ''));
    }
  }
  const sacrifice = risk - (m.captured ? VAL[m.captured] : 0);
  if (sacrifice >= 2 && m.piece !== 'p' && cp != null && cp > -50) {
    add(88, 'sacrifice', `Sacrifie ${LE[m.piece]} : si l’adversaire le prend, l’attaque ou la suite tactique compense largement.`.replace('le prend', FEM[m.piece] ? 'la prend' : 'le prend'));
  }
  if (m.promotion) add(86, 'promotion', `Promeut le pion en ${LE[m.promotion].split(' ')[1]}.`);

  // Gain forcé par la variante, si la capture immédiate ne l'explique pas déjà
  if (forced >= 1 && sound && !out.some((r) => r.tag === 'gain' || r.tag === 'reprise' || r.tag === 'promotion')) {
    add(80, 'combinaison', `Gagne du matériel par force : environ ${pts(forced)} au bout de la variante.`);
  }

  // Attaques créées
  const flip = flipTurn(after.fen());
  const winBefore = winnable(fen), winAfter = winnable(flip);
  const reach = (sq) => after.attackers(sq, me).includes(to);
  const enemies = after.board().flat().filter((p) => p && p.color === them);
  const targets = enemies.filter((p) => reach(p.square) && (p.type === 'k' || VAL[p.type] > VAL[type] || winAfter.has(p.square)) && p.type !== 'p');
  if (safe && targets.length >= 2) {
    add(84, 'fourchette', `${type === 'n' || type === 'p' ? 'Fourchette' : 'Attaque double'} : ${LE[type]} attaque à la fois ${list(targets.map((p) => `${LE[p.type]} (${p.square})`))}.`);
  }
  if (DIRS[type] && safe) {
    for (const d of DIRS[type]) {
      const [a, b] = ray(after, to, d);
      if (!a || !b || a.color !== them || b.color !== them) continue;
      if (b.type === 'k' && a.type !== 'p') add(66, 'clouage', `Cloue ${LE[a.type]} ${a.square} sur le roi : ${FEM[a.type] ? 'elle' : 'il'} ne peut plus quitter la ligne.`);
      else if (a.type === 'k' && VAL[b.type] >= 3 && !after.isAttacked(to, them)) add(78, 'enfilade', `Enfilade : le roi doit s’écarter et laisse ${LE[b.type]} ${b.square} sans protection.`);
      else if (VAL[a.type] >= 3 && VAL[b.type] > VAL[a.type] && VAL[b.type] > VAL[type]) add(50, 'clouage', `Cloue ${LE[a.type]} ${a.square} : bouger exposerait ${LE[b.type]} ${b.square}.`);
      else if (VAL[a.type] > VAL[type] && VAL[a.type] >= 5 && VAL[b.type] >= 3 && winAfter.has(a.square)) add(64, 'enfilade', `Enfilade : ${LE[a.type]} ${a.square} est attaqué${e(a.type)}, et ${LE[b.type]} ${b.square} se trouve juste derrière.`);
    }
  }
  // Attaque à la découverte
  for (const p of enemies) {
    if (p.type === 'p') continue;
    const line = after.attackers(p.square, me).find((s) => s !== to && DIRS[after.get(s).type] && before.get(s) && !before.attackers(p.square, me).includes(s));
    if (line && (p.type === 'k' || VAL[p.type] > VAL[after.get(line).type] || winAfter.has(p.square)) && !m.san.startsWith('O-O')) {
      add(76, 'decouverte', p.type === 'k'
        ? `Échec à la découverte : en partant, ${LE[m.piece]} libère ${LE[after.get(line).type]} ${line}.`
        : `Attaque à la découverte : ${LE[after.get(line).type]} ${line} vise maintenant ${LE[p.type]} ${p.square}.`);
      break;
    }
  }
  const menaceMat = mateInOne(flip);
  if (menaceMat && !mateInOne(fen)) add(79, 'menace-mat', `Menace mat au prochain coup par ${frSan(menaceMat)}.`);
  if (!out.some((r) => ['fourchette', 'enfilade'].includes(r.tag))) {
    const fresh = [...winAfter.values()].filter((p) => !winBefore.has(p.square) && p.gain >= 1).sort((a, b) => b.gain - a.gain)[0];
    if (fresh && safe) add(fresh.type === 'p' ? 37 : 48 + fresh.gain, 'menace', `Attaque ${LE[fresh.type]} ${fresh.square} et menace de ${FEM[fresh.type] ? 'la' : 'le'} gagner.`);
  }
  if (after.inCheck() && !out.some((r) => r.tag === 'mat')) add(46, 'echec', 'Donne échec, ce qui oblige l’adversaire à répondre tout de suite.');

  // Défense
  const danger = winnable(flipTurn(fen)); // mes pièces en prise avant le coup
  const dangerAfter = winnable(after.fen());
  if (danger.has(m.from) && !dangerAfter.has(to) && !m.captured) {
    add(68, 'fuite', `Met ${LE[m.piece]} à l’abri : ${FEM[m.piece] ? 'elle' : 'il'} était en prise en ${m.from}.`);
  }
  const saved = [...danger.values()].filter((p) => p.square !== m.from && after.get(p.square)?.color === me && !dangerAfter.has(p.square)).sort((a, b) => b.gain - a.gain)[0];
  if (saved) add(saved.type === 'p' ? 32 : 58 + saved.gain, 'defense', `Protège ${LE[saved.type]} ${saved.square}, qui était en prise.`);
  const threat = mateInOne(flipTurn(fen));
  if (threat && !mateInOne(after.fen())) add(90, 'pare-mat', `Pare la menace de mat ${frSan(threat)}.`);

  // Stratégie
  if (m.piece === 'p' && phaseOpening && ['b3', 'g3', 'b6', 'g6'].includes(to) && before.get(to[0] === 'g' ? (me === 'w' ? 'f1' : 'f8') : (me === 'w' ? 'c1' : 'c8'))?.type === 'b') {
    add(27, 'fianchetto', `Prépare le fianchetto : le fou ira en ${to[0]}${me === 'w' ? 2 : 7}, sur la grande diagonale.`);
  }
  if (m.piece === 'b' && ['b2', 'g2', 'b7', 'g7'].includes(to)) add(39, 'fianchetto', 'Installe le fou sur la grande diagonale, d’où il pèse sur le centre à distance.');
  if (m.san.startsWith('O-O')) add(60, 'roque', 'Met le roi en sécurité derrière ses pions et fait entrer la tour en jeu.');
  const home = me === 'w' ? '1' : '8';
  if ('nb'.includes(m.piece) && m.from[1] === home && phaseOpening) {
    const centre = ['d4', 'e4', 'd5', 'e5'].filter(reach);
    add(38, 'developpement', `Développe ${LE[m.piece]}` + (centre.length ? `, qui contrôle désormais ${list(centre)} au centre.` : ' et prépare la mise en sécurité du roi.'));
  }
  if (m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(to)) {
    add(phaseOpening ? 42 : 25, 'centre', 'Occupe le centre et gagne de l’espace' + (phaseOpening && m.from[1] === (me === 'w' ? '2' : '7') ? ', en ouvrant la voie au fou et à la dame.' : '.'));
  } else if (m.piece === 'p' && ['c4', 'c5', 'f4', 'f5'].includes(to) && phaseOpening) {
    add(28, 'centre', 'Conteste le centre depuis l’aile.');
  } else if (m.piece === 'p' && ['c3', 'e3', 'd3', 'c6', 'e6', 'd6'].includes(to) && phaseOpening) {
    add(24, 'centre', 'Consolide le centre et ouvre une diagonale.');
  }
  if (m.piece === 'p' && !m.promotion && isPassed(after, to, me)) {
    const left = me === 'w' ? 8 - to[1] : to[1] - 1;
    add(endgame ? 56 : 34, 'passe', `Avance un pion passé : aucun pion adverse ne peut l’arrêter, il est à ${left} case${left > 1 ? 's' : ''} de la promotion.`);
  }
  if (m.piece === 'r') {
    const own = pawnsOnFile(after, to[0], me), opp = pawnsOnFile(after, to[0], them);
    if (!own && pawnsOnFile(before, m.from[0], me)) add(36, 'colonne', opp ? `Place la tour sur la colonne ${to[0]} semi-ouverte, pour viser le pion adverse.` : `Place la tour sur la colonne ${to[0]} ouverte, où elle agit sur toute la longueur.`);
    if (to[1] === (me === 'w' ? '7' : '2') && m.from[1] !== to[1]) add(44, 'septieme', 'Installe la tour sur l’avant-dernière rangée, où elle attaque les pions et enferme le roi.');
  }
  if (m.piece === 'n' && 'cdef'.includes(to[0]) && (me === 'w' ? '56' : '34').includes(to[1])) {
    const supported = after.attackers(to, me).some((s) => after.get(s).type === 'p');
    const kick = [-1, 1].some((dx) => {
      const f = FILES[FILES.indexOf(to[0]) + dx];
      return f && [2, 3, 4, 5, 6, 7].some((r) => { const p = after.get(f + r); return p?.type === 'p' && p.color === them && (me === 'w' ? r > +to[1] : r < +to[1]); });
    });
    if (supported && !kick) add(47, 'avant-poste', `Installe le cavalier en avant-poste en ${to} : défendu par un pion, aucun pion ne peut le chasser.`);
  }
  if (m.piece === 'k' && endgame && !before.inCheck() && !m.san.startsWith('O-O')) add(30, 'roi-actif', 'Active le roi : en finale, il devient une pièce d’attaque.');
  if ('brq'.includes(m.piece) && !m.captured) {
    const gain = mobility(after, to) - mobility(before, m.from);
    if (gain >= 3) add(26, 'activite', `Rend ${LE[m.piece]} plus acti${FEM[m.piece] ? 've' : 'f'} : ${gain} cases contrôlées de plus.`);
  }
  if (m.piece === 'p' && 'ah'.includes(to[0]) && m.to[1] === (me === 'w' ? '3' : '6')) {
    add(16, 'aeration', 'Prend une case à l’adversaire et donne une case de fuite au roi.');
  }

  if (!out.length) add(5, 'attente', 'Améliore tranquillement la position sans créer de faiblesse.');
  out.sort((a, b) => b.w - a.w);
  const seen = new Set();
  return out.filter((r) => !seen.has(r.tag) && seen.add(r.tag));
}

/** Principes enfreints par un coup faible, faute de réfutation tactique nette. */
function principles(fen, uci) {
  const c = load(fen), out = [];
  const rights = c.getCastlingRights(c.turn());
  const n = c.moveNumber();
  const m = c.move(uciMove(uci));
  const home = m.color === 'w' ? '1' : '8';
  if (m.piece === 'k' && (rights.k || rights.q) && !m.san.startsWith('O-O')) out.push('Déplacer le roi fait perdre le droit de roquer.');
  if (m.piece === 'q' && n <= 6 && m.from[1] === home && !m.captured) out.push('Sortir la dame si tôt permet à l’adversaire de se développer en l’attaquant.');
  if ('nb'.includes(m.piece) && m.from[1] !== home && n <= 9 && !m.captured) out.push('Rejouer une pièce déjà sortie retarde le développement des autres.');
  if (m.piece === 'n' && 'ah'.includes(m.to[0])) out.push('Un cavalier au bord contrôle deux fois moins de cases.');
  const k = c.findPiece({ type: 'k', color: m.color })[0];
  if (m.piece === 'p' && Math.abs(FILES.indexOf(k[0]) - FILES.indexOf(m.from[0])) <= 1 && 'abcfgh'.includes(m.from[0]) && k[1] === home) out.push('Avancer ce pion affaiblit l’abri du roi.');
  if (m.piece === 'p' && 'ah'.includes(m.from[0]) && n <= 8 && !out.length) out.push('Un pion de bord n’aide ni le centre ni le développement.');
  return out;
}

export const LABELS = {
  theorie: { name: 'Théorie', mark: '', tone: 'neutral' },
  brillant: { name: 'Brillant', mark: '!!', tone: 'good' },
  seul: { name: 'Seul bon coup', mark: '!', tone: 'good' },
  meilleur: { name: 'Meilleur coup', mark: '', tone: 'good' },
  excellent: { name: 'Excellent', mark: '', tone: 'good' },
  bon: { name: 'Bon coup', mark: '', tone: 'neutral' },
  imprecision: { name: 'Imprécision', mark: '?!', tone: 'warn' },
  erreur: { name: 'Erreur', mark: '?', tone: 'bad' },
  gaffe: { name: 'Gaffe', mark: '??', tone: 'bad' },
};

/**
 * Bilan complet d'un coup.
 * linesBefore / linesAfter : lignes MultiPV de Stockfish avant et après.
 */
export function report({ fen, uci, linesBefore, linesAfter, prevUci = null, inBook = false }) {
  const c = load(fen);
  const m = c.move(uciMove(uci));
  const fenAfter = c.fen(), white = m.color === 'w';
  const top = linesBefore[0], isBest = top.pv[0] === uci;
  const bestCp = toCp(top);
  const cp = c.isCheckmate() ? 10000 : c.isGameOver() ? 0 : -toCp(linesAfter[0]);
  const played = linesBefore.find((l) => l.pv[0] === uci);
  const loss = isBest || c.isCheckmate() ? 0 : Math.max(0, winPct(bestCp) - winPct(cp));
  const pv = isBest ? top.pv : [uci, ...(linesAfter[0]?.pv ?? [])];
  const why = reasons(fen, uci, { pv, cp: isBest ? bestCp : cp, prevUci });

  const second = linesBefore[1];
  const gap = isBest && second ? winPct(bestCp) - winPct(toCp(second)) : 0;
  const obvious = why.some((r) => ['reprise', 'force'].includes(r.tag));
  let label;
  if (loss > 20) label = 'gaffe';
  else if (loss > 10) label = 'erreur';
  else if (loss > 5) label = 'imprecision';
  else if (inBook) label = 'theorie';
  else if (loss <= 2 && why.some((r) => r.tag === 'sacrifice') && winPct(cp) > 45 && winPct(bestCp) < 98) label = 'brillant';
  else if (isBest && gap > 12 && !obvious && !c.isCheckmate()) label = 'seul';
  else if (isBest) label = 'meilleur';
  else if (loss <= 2) label = 'excellent';
  else label = 'bon';

  const r = {
    uci, san: frSan(m.san), color: m.color, label, loss, accuracy: accuracy(loss),
    cpWhite: white ? cp : -cp, fen, fenAfter, why: [], issues: [], better: null,
    line: pvMoves(fen, pv), played: !!played,
  };
  const weak = ['imprecision', 'erreur', 'gaffe'].includes(label);
  // Pour un mauvais coup, ses petits mérites ne sont pas des « raisons ».
  r.why = weak ? [] : why.slice(0, 4).map((x) => x.text);
  if (label === 'seul') r.why.push('Les autres coups laissent filer nettement l’avantage ou la défense.');

  if (weak || label === 'bon') {
    r.better = { uci: top.pv[0], line: pvMoves(fen, top.pv), why: reasons(fen, top.pv[0], { pv: top.pv, cp: bestCp, prevUci }).slice(0, 3).map((x) => x.text) };
    r.better.san = r.better.line[0].san;
  }
  const chance = weak && reasons(fen, top.pv[0], { pv: top.pv, cp: bestCp, prevUci }).some((x) => ['gain', 'combinaison', 'fourchette', 'enfilade'].includes(x.tag));
  const missed = chance ? `Rate l’occasion de gagner du matériel avec ${r.better.san}.` : null;
  if (weak) r.issues = problems({ fen, uci, fenAfter, cp, bestCp, reply: linesAfter[0], over: c.isGameOver(), missed });
  return r;
}

function problems({ fen, uci, fenAfter, cp, bestCp, reply, over, missed }) {
  const out = [];
  if (over) return ['La partie s’arrête sur une nulle alors que la position était gagnante.'];
  if (bestCp > 9000 && cp < 9000) out.push(`Laisse passer un mat en ${10000 - bestCp}.`);
  const r = pvMoves(fenAfter, reply.pv, 1)[0];
  if (cp < -9000) {
    const n = 10000 + cp;
    out.push(bestCp < -9000 ? `Accélère la fin : mat en ${n} par ${r.san}.` : `Permet un mat en ${n}, qui commence par ${r.san}.`);
    return out;
  }
  const lost = pvGain(fenAfter, reply.pv);
  const c = load(fenAfter);
  const hit = c.get(reply.pv[0].slice(2, 4));
  const free = hit && see(c, reply.pv[0].slice(2, 4)) > 0;
  const mine = load(fen).move(uciMove(uci));
  const credit = mine.captured ? VAL[mine.captured] : 0;
  if (free && lost - credit >= 1) {
    out.push(`Laisse ${LE[hit.type]} ${reply.pv[0].slice(2, 4)} en prise : l’adversaire joue ${r.san}.`);
  } else if (lost - credit >= 1) {
    out.push(`Perd du matériel par force (environ ${pts(lost - credit)}) après ${r.san}.`);
  }
  const idea = reasons(fenAfter, reply.pv[0], { pv: reply.pv, cp: toCp(reply), prevUci: uci })
    .filter((x) => ['mat', 'menace-mat', 'fourchette', 'clouage', 'enfilade', 'decouverte', 'menace', 'sacrifice', 'promotion'].includes(x.tag) && x.w >= 45)[0];
  if (idea) out.push(`La réponse ${r.san} fait mal. ${idea.text}`);
  if (!out.length && missed) out.push(missed);
  if (out.length < 2) out.push(...principles(fen, uci).slice(0, 1));
  if (!out.length) out.push(`Laisse l’initiative à l’adversaire, qui répond ${r.san}.`);
  return out;
}

/** Ce que l'adversaire jouerait si on passait son tour. */
export function describeThreat(flipFen, line) {
  const cp = toCp(line);
  const first = pvMoves(flipFen, line.pv, 6);
  const why = reasons(flipFen, line.pv[0], { pv: line.pv, cp }).filter((r) => r.w >= 45);
  return { uci: line.pv[0], san: first[0].san, line: first, serious: why.length > 0, why: why.slice(0, 2).map((r) => r.text) };
}
