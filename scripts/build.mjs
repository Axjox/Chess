// Assemble tout (interface, Stockfish, ouvertures, police) dans echecs.html.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { compactOpenings } from './openings.mjs';

const root = new URL('../', import.meta.url);
const read = (p, enc = 'utf8') => readFileSync(new URL(p, root), enc);
const engine = createRequire(import.meta.url)('stockfish').findEngine('lite-single');

const { outputFiles } = await build({
  entryPoints: [new URL('src/main.js', root).pathname], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8',
});
const cg = 'node_modules/@lichess-org/chessground/assets/chessground.';
const font = read('node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2', 'base64');
const css = `@font-face{font-family:'Schibsted Grotesk Variable';font-weight:400 900;src:url(data:font/woff2;base64,${font}) format('woff2')}\n` +
  read(cg + 'base.css') + read(cg + 'cburnett.css') + read('src/style.css');
const assets = {
  ENGINE_JS: readFileSync(engine, 'utf8'),
  WASM_B64: readFileSync(engine.replace(/\.js$/, '.wasm'), 'base64'),
  OPENINGS: compactOpenings(root),
};
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const js = outputFiles[0].text, html = read('src/index.html');
// La version dépend du contenu : même contenu, même fichier.
const version = createHash('sha256').update(js + css + html + JSON.stringify(assets)).digest('hex').slice(0, 12);
const page = html
  .replace('/*CSS*/', () => css)
  .replace('/*ASSETS*/', () => 'window.ASSETS=' + safe(JSON.stringify({ ...assets, VERSION: version })))
  .replace('/*JS*/', () => safe(js));
const stockfish = JSON.parse(readFileSync(new URL('node_modules/stockfish/package.json', root))).version;
writeFileSync(new URL('echecs.html', root), page);
writeFileSync(new URL('version.json', root), JSON.stringify({ version, stockfish }) + '\n');
console.log(`echecs.html ${(page.length / 1e6).toFixed(1)} Mo, version ${version}, Stockfish ${stockfish}`);
