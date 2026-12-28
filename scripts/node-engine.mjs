// Transport Node pour les tests et la calibration.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Engine } from '../src/engine.js';

export function engineFiles() {
  const pkg = path.dirname(createRequire(import.meta.url).resolve('stockfish/package.json'));
  return { pkg };
}
export function nodeEngine() {
  const file = createRequire(import.meta.url)('stockfish').findEngine('lite-single');
  const p = spawn(process.execPath, [file]);
  const e = new Engine({
    send: (s) => p.stdin.write(s + '\n'),
    onLine: (f) => createInterface({ input: p.stdout }).on('line', f),
    onError: (f) => p.on('error', f),
  });
  e.close = () => p.kill();
  return e;
}
