import test from 'node:test';
import assert from 'node:assert/strict';
import { toPgn, fromPgn, splitPgn, outcomeFor } from '../src/library.js';
import { BOTS, STYLES } from '../src/bot.js';

const PGN = '[White "A"]\n[Black "B"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
test('une partie contre un bot survit à l’export PGN', () => {
  const g = { ...fromPgn(PGN, BOTS, STYLES), human: 'b', result: 'Vous avez gagné : échec et mat', bot: { id: 'theo', name: 'Théo', elo: 1600, style: 'attaquant' } };
  delete g.white; delete g.black;
  const { white, black, ...back } = fromPgn(toPgn(g), BOTS, STYLES);
  assert.deepEqual(back, g);
  assert.equal(outcomeFor(back), 'w');
});
test('fichier de plusieurs parties, position de départ libre', () => {
  const g = { ...fromPgn(PGN, BOTS, STYLES), startFen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', moves: [{ uci: 'a1a8' }] };
  const all = splitPgn([PGN, toPgn(g), PGN].join('\r\n\r\n'));
  assert.equal(all.length, 3);
  assert.equal(fromPgn(all[1], BOTS, STYLES).startFen, g.startFen);
});
test('PGN illisible refusé', () => assert.throws(() => fromPgn('n’importe quoi', BOTS, STYLES)));
