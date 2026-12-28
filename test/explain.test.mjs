import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { reasons, report, flipTurn, frSan, describeEval, pvMoves } from '../src/explain.js';
import { nodeEngine } from '../scripts/node-engine.mjs';

const engine = nodeEngine();
after(() => engine.close());
const lines = async (fen) => (await engine.analyse({ fen, multipv: 3, depth: 12 })).lines;
async function rep(fen, uci) {
  const linesBefore = await lines(fen);
  const fenAfter = pvMoves(fen, [uci])[0].fen;
  return report({ fen, uci, linesBefore, linesAfter: await lines(fenAfter) });
}
const tags = (fen, uci, ctx) => reasons(fen, uci, ctx).map((r) => r.tag);

test('mat du couloir', async () => {
  const r = await rep('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a8');
  assert.match(r.why[0], /échec et mat/);
  assert.equal(r.loss, 0);
});
test('fourchette royale', () => {
  assert.ok(tags('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7').includes('fourchette'));
});
test('clouage sur le roi', () => {
  assert.ok(tags('4k3/8/2n5/8/8/8/4B3/4K3 w - - 0 1', 'e2b5').includes('clouage'));
});
test('enfilade', () => {
  assert.ok(tags('4q3/8/8/4k3/8/8/8/R3K3 w - - 0 1', 'a1a5').every((t) => t !== 'enfilade'));
  assert.ok(tags('8/4q3/8/4k3/8/8/8/R5K1 w - - 0 1', 'a1e1').includes('enfilade'));
});
test('reprise et roque', () => {
  assert.ok(tags('rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2', 'd8d5', { prevUci: 'e4d5' }).includes('reprise'));
  assert.ok(tags('r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'e1g1').includes('roque'));
});
test('gaffe : dame donnée', async () => {
  const r = await rep('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1g4');
  assert.ok(['erreur', 'gaffe'].includes(r.label), r.label);
  assert.ok(r.better && r.issues.length);
});
test('gaffe : mat du berger autorisé', async () => {
  const r = await rep('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', 'g8f6');
  assert.equal(r.label, 'gaffe');
  assert.match(r.issues.join(' '), /mat en 1.*Dxf7#/);
});
test('utilitaires', () => {
  assert.equal(frSan('Nxe5+'), 'Cxe5+');
  assert.equal(frSan('O-O-O'), 'O-O-O');
  assert.equal(flipTurn('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1'), null);
  assert.match(describeEval(9997), /Mat en 3 pour les Blancs/);
});
test('une réponse défensive n’est jamais présentée comme une punition', async () => {
  const r = await rep('rn2kb1r/pp2qppp/5n2/4p3/2B1P3/1Q6/PPP2PPP/RNB1K2R w KQkq - 3 8', 'b1c3');
  assert.doesNotMatch(r.issues.join(' '), /Protège|Pare |rétablit/);
});
