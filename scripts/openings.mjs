// data/*.tsv (PGN) -> lignes compactes en UCI
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
export function compactOpenings(root) {
  const out = [];
  for (const f of 'abcde') {
    for (const l of readFileSync(new URL(`data/${f}.tsv`, root), 'utf8').trim().split('\n').slice(1)) {
      const [eco, name, pgn] = l.split('\t');
      const c = new Chess();
      const uci = pgn.split(' ').filter((t) => !/^\d+\./.test(t)).map((s) => c.move(s).lan);
      out.push(`${eco}|${name}|${uci.join(' ')}`);
    }
  }
  return out.join('\n');
}
