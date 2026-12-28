import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { nodeEngine } from '../scripts/node-engine.mjs';
import { compactOpenings } from '../scripts/openings.mjs';
import { parseOpenings, openingAt } from '../src/openings.js';
import { botMove, BOTS, pickMove } from '../src/bot.js';

const engine = nodeEngine();
after(() => engine.close());
const { names, book } = parseOpenings(compactOpenings(new URL('../', import.meta.url)));

test('ouvertures reconnues en français', () => {
  assert.match(openingAt(names, ['e2e4', 'c7c5']).name, /Défense sicilienne/);
});
test('tous les bots jouent des coups légaux', async () => {
  for (const bot of BOTS) {
    const c = new Chess(), hist = [];
    const n = bot.elo > 2500 ? 3 : 24;
    for (let i = 0; i < n; i++) {
      const u = await botMove(engine, { startFen: new Chess().fen(), history: hist, fen: c.fen(), bot, book: bot.elo > 2500 ? null : book });
      c.move(u);
      hist.push(u);
    }
  }
});
test('les parties varient', async () => {
  const seen = new Set();
  for (let g = 0; g < 8; g++) {
    const c = new Chess(), hist = [];
    for (let i = 0; i < 10; i++) {
      const u = await botMove(engine, { startFen: new Chess().fen(), history: hist, fen: c.fen(), bot: BOTS[5], book });
      c.move(u); hist.push(u);
    }
    seen.add(hist.join(' '));
  }
  assert.ok(seen.size >= 7, `${seen.size} parties distinctes sur 8`);
});
test('un bot de club ne rate pas un mat en 1', async () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
  const { lines } = await engine.analyse({ fen, multipv: 20, depth: 4 });
  for (let i = 0; i < 20; i++) assert.equal(pickMove(fen, lines, { elo: 1600, style: 'solide' }), 'a1a8');
});
