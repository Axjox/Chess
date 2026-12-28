// Historique des parties, gardé dans le navigateur (IndexedDB), et échange en PGN.
import { Chess } from 'chess.js';
import { frSan } from './explain.js';

let opening;
const db = () => (opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('echecs-coach', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('games', { keyPath: 'id' });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
async function run(mode, f) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('games', mode);
    const req = f(tx.objectStore('games'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const library = {
  put: (g) => run('readwrite', (s) => s.put(g)),
  remove: (id) => run('readwrite', (s) => s.delete(id)),
  get: (id) => run('readonly', (s) => s.get(id)),
  all: async () => (await run('readonly', (s) => s.getAll())).sort((a, b) => b.date - a.date),
};
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** 'w' gagnée, 'l' perdue, 'd' nulle, null si en cours ou partie importée. */
export function outcomeFor(g) {
  if (!g.over || !g.bot || !g.outcome) return null;
  if (g.outcome === '1/2-1/2') return 'd';
  return (g.outcome === '1-0') === (g.human === 'w') ? 'w' : 'l';
}
export function accuracyOf(g, color) {
  if (!g.moves.length || g.moves.some((m) => !m.report)) return null;
  const a = g.moves.filter((m) => m.report.color === color).map((m) => m.report.accuracy);
  return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
}

export function toPgn(g) {
  const c = new Chess(g.startFen);
  const bot = g.bot ? `${g.bot.name} (${g.bot.elo})` : '';
  const d = new Date(g.date);
  const h = {
    Event: 'Échecs Coach',
    Date: [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('.'),
    White: g.bot ? (g.human === 'w' ? 'Vous' : bot) : g.white ?? '?',
    Black: g.bot ? (g.human === 'b' ? 'Vous' : bot) : g.black ?? '?',
    Result: g.outcome ?? '*',
    CoachId: g.id, CoachDate: String(g.date),
  };
  if (g.bot) Object.assign(h, { CoachBot: g.bot.id, CoachElo: String(g.bot.elo), CoachStyle: g.bot.style, CoachColor: g.human });
  if (g.bot && g.over) h.CoachResult = g.result;
  for (const [k, v] of Object.entries(h)) c.setHeader(k, v.replace(/["\\]/g, ''));
  for (const m of g.moves) c.move(m.uci);
  return c.pgn();
}

/** Un PGN -> une partie. Lève une erreur si le texte est illisible. */
export function fromPgn(text, bots, styles) {
  const c = new Chess();
  c.loadPgn(text);
  const h = c.history({ verbose: true }), head = c.getHeaders();
  if (!h.length) throw new Error('vide');
  const outcome = ['1-0', '0-1', '1/2-1/2'].includes(head.Result) ? head.Result : null;
  const named = (n) => (n && n !== '?' ? n : null);
  const g = {
    id: /^[a-z0-9]{8,30}$/.test(head.CoachId ?? '') ? head.CoachId : newId(),
    date: +head.CoachDate || Date.parse((head.Date ?? '').replaceAll('.', '-')) || Date.now(),
    startFen: h[0].before, human: 'w', bot: null, over: true, outcome,
    white: named(head.White), black: named(head.Black), result: '',
    moves: h.map((m) => ({ uci: m.lan, san: frSan(m.san), fen: m.after, report: null })),
  };
  if (g.white || g.black) g.result = `${g.white ?? '?'} contre ${g.black ?? '?'}`;
  const elo = +head.CoachElo;
  if (head.CoachBot && elo >= 400 && elo <= 3200 && Object.hasOwn(styles, head.CoachStyle)) {
    const known = bots.find((b) => b.id === head.CoachBot);
    g.bot = { id: known?.id ?? 'custom', name: known?.name ?? 'Bot', elo, style: head.CoachStyle };
    g.human = head.CoachColor === 'b' ? 'b' : 'w';
    g.over = !!outcome;
    g.result = outcome ? head.CoachResult ?? '' : '';
  }
  return g;
}
export const splitPgn = (text) => text.replace(/\r/g, '').split(/\n\s*\n(?=\s*\[)/).map((t) => t.trim()).filter(Boolean);
