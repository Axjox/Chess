import { Chess } from 'chess.js';
import { Chessground } from '@lichess-org/chessground';
import { Engine, toCp } from './engine.js';
import { BOTS, STYLES, botMove } from './bot.js';
import { parseOpenings, openingAt } from './openings.js';
import { report, reasons, describeEval, describeThreat, flipTurn, winPct, pvMoves, LABELS } from './explain.js';

import { library, newId, outcomeFor, accuracyOf, toPgn, fromPgn, splitPgn } from './library.js';

const REPO = 'Axjox/Chess';
const START = new Chess().fen();
const $ = (s, r = document) => r.querySelector(s);
const side = $('#side');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('echecs.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('echecs.' + k, JSON.stringify(v)); } catch { /* stockage bloqué */ } },
};

// --- Moteurs ---------------------------------------------------------------
// Tout est intégré à la page : cela fonctionne même ouvert depuis un dossier.
const { ENGINE_JS, WASM_B64, OPENINGS, VERSION } = window.ASSETS;
const engineUrl = URL.createObjectURL(new Blob([
  `const b=atob("${WASM_B64}"),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);` +
  'self.fetch=()=>Promise.resolve(new Response(u,{headers:{"Content-Type":"application/wasm"}}));\n', ENGINE_JS,
], { type: 'text/javascript' }));
function webEngine() {
  const w = new Worker(engineUrl);
  return new Engine({
    send: (s) => w.postMessage(s),
    onLine: (f) => { w.onmessage = (ev) => String(ev.data).split('\n').forEach(f); },
    onError: (f) => { w.onerror = (ev) => f(new Error(ev.message)); },
  });
}
const engineFailed = () => { $('#engine').textContent = 'Stockfish n’a pas pu démarrer. Ouvrez cette page avec une version récente d’Edge, Chrome ou Firefox.'; };
let coachEngine, botEngine;
try {
  coachEngine = webEngine();
  botEngine = webEngine();
  coachEngine.ready.then(() => { $('#engine').textContent = `${coachEngine.name.replace(' WASM', '')} prêt`; }, engineFailed);
  botEngine.ready.catch(engineFailed);
} catch { engineFailed(); }

const { names, book } = parseOpenings(OPENINGS);

let cache = new Map();
/** Les 3 meilleures lignes d'une position, mémorisées. */
function analyse(fen, movetime = 900) {
  if (!cache.has(fen)) {
    const c = new Chess(fen);
    cache.set(fen, c.isGameOver() ? Promise.resolve([]) : coachEngine.analyse({ fen, multipv: 3, depth: 15, movetime }).then((r) => {
      if (!r) cache.delete(fen);
      return r?.lines ?? null;
    }));
  }
  return cache.get(fen);
}

// --- État ------------------------------------------------------------------
const prefs = store.get('prefs', { bot: 'margot', elo: 1500, style: 'equilibre', color: 'w', coach: true, evalbar: true });
let game = null;       // { startFen, moves:[{uci,san,fen,report}], human, bot, over }
let view = 0;          // nombre de coups affichés
let preview = null;    // { fen, uci } : position hors partie (variante)
let whatIf = false;
let shapes = [];
let note = null;       // contenu ponctuel du coach (indice, menace, « et si »)
let hintStep = 0;
let token = 0;         // invalide les réponses des parties précédentes
let review = null;     // progression 0..1
let orientation = 'white';

const fenAt = (n) => (n ? game.moves[n - 1].fen : game.startFen);
const history = (n = game.moves.length) => game.moves.slice(0, n).map((m) => m.uci);
const live = () => game && view === game.moves.length && !game.over;
const turnOf = (fen) => fen.split(' ')[1];
const save = () => {
  store.set('current', game?.id ?? null);
  if (game?.moves.length) library.put(game).catch(() => { libraryDown = true; });
};
let libraryDown = false;  // stockage refusé par le navigateur
let screen = 'setup';     // écran affiché hors partie : 'setup' ou 'library'
let filter = 'all';
let notice = '';

const ground = Chessground($('#board'), {
  coordinates: true,
  animation: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200 },
  premovable: { enabled: false },
  drawable: { enabled: true },
  movable: { free: false, showDests: true, events: { after: onBoardMove } },
});

// --- Affichage -------------------------------------------------------------
function drawBoard() {
  const fen = preview?.fen ?? (game ? fenAt(view) : START);
  const c = new Chess(fen);
  const dests = new Map();
  const hypothetical = game && (preview || whatIf || !live());
  const canMove = game && !c.isGameOver() && (hypothetical || c.turn() === game.human);
  if (canMove) for (const m of c.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
  const last = preview?.uci ?? (game && view ? game.moves[view - 1].uci : null);
  ground.set({
    fen, orientation,
    turnColor: c.turn() === 'w' ? 'white' : 'black',
    check: c.inCheck(),
    lastMove: last ? [last.slice(0, 2), last.slice(2, 4)] : undefined,
    movable: { color: canMove ? (c.turn() === 'w' ? 'white' : 'black') : undefined, dests },
  });
  ground.setAutoShapes(shapes);
}
const arrow = (uci, brush = 'blue') => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush });

function drawPlayers() {
  const bottom = orientation === 'white' ? 'w' : 'b';
  for (const [id, color] of [['top', bottom === 'w' ? 'b' : 'w'], ['bottom', bottom]]) {
    let name = color === 'w' ? 'Blancs' : 'Noirs', extra = '';
    if (game?.bot) {
      if (color === game.human) name = 'Vous';
      else { name = game.bot.name; extra = `${game.bot.elo} Elo, style ${STYLES[game.bot.style].toLowerCase()}`; }
    }
    const turn = game && !game.over && turnOf(fenAt(game.moves.length)) === color;
    $('#' + id).innerHTML = `${esc(name)} <small>${esc(extra)}</small>${turn ? '<span class="turn" title="Au trait"></span>' : ''}`;
  }
}

function drawEval() {
  const bar = $('#evalbar');
  bar.hidden = !game || !(prefs.evalbar && (prefs.coach || game.over));
  bar.classList.toggle('flipped', orientation === 'black');
  const fen = preview?.fen ?? (game ? fenAt(view) : START);
  const show = (cp) => {
    $('i', bar).style.height = winPct(cp) + '%';
    bar.setAttribute('aria-label', describeEval(cp));
    bar.title = describeEval(cp);
  };
  const c = new Chess(fen);
  if (c.isGameOver()) return show(c.isCheckmate() ? (c.turn() === 'w' ? -10000 : 10000) : 0);
  if (!bar.hidden) cache.get(fen)?.then((l) => {
    if (l?.[0] && fen === (preview?.fen ?? fenAt(view))) show(toCp(l[0]) * (turnOf(fen) === 'w' ? 1 : -1));
  });
}

const lineHtml = (line) => `<div class="line">${line.map((m) => `${m.no ? `<span>${m.no}</span>` : ''}<button data-fen="${m.fen}" data-uci="${m.uci}">${esc(m.san)}</button>`).join('')}</div>`;
const ul = (a) => (a.length ? `<ul>${a.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');

function reportHtml(r, who) {
  const L = LABELS[r.label];
  const weak = r.issues.length;
  let h = `<h2><span class="mark">${esc(r.san)}${L.mark}</span> <span class="${L.tone}">${L.name}</span></h2>`;
  h += `<p class="evalword">${who ? esc(who) + ' ' : ''}${esc(describeEval(r.cpWhite))}.</p>`;
  if (r.why.length) h += ul(r.why);
  if (weak) h += `<h3>Ce qui ne va pas</h3>${ul(r.issues)}${lineHtml(r.line)}`;
  if (r.better) h += `<h3>${weak ? 'Il fallait jouer' : 'Encore mieux :'} ${esc(r.better.san)}</h3>${ul(r.better.why)}${lineHtml(r.better.line)}`;
  else if (!weak && r.line.length > 1) h += `<h3>Suite probable</h3>${lineHtml(r.line)}`;
  return h;
}

function coachHtml() {
  if (note) return note + (preview || whatIf ? '<div class="row"><button data-act="back">Revenir à la partie</button></div>' : '');
  if (preview) return '<h2>Variante</h2><p>Jouez un coup sur l’échiquier pour savoir ce qu’il vaut.</p><div class="row"><button data-act="back">Revenir à la partie</button></div>';
  if (review != null) return `<h2>Analyse de la partie</h2><p>Stockfish relit chaque coup : ${Math.round(review * 100)} %.</p><progress max="1" value="${review}"></progress>`;
  if (view === 0) {
    if (!game.moves.length && game.bot && turnOf(game.startFen) === game.human) return `<h2>À vous de jouer</h2><p>${prefs.coach ? 'Jouez un coup : le coach vous dira ce qu’il vaut et pourquoi.' : 'Le coach se tait jusqu’à la fin de la partie.'}</p>`;
    return '<h2>Position de départ</h2><p>Avancez avec les flèches du clavier pour lire l’explication de chaque coup.</p>';
  }
  const m = game.moves[view - 1];
  if (!prefs.coach && !game.over) return `<h2>${esc(m.san)}</h2><p>Coach en pause. Vous pourrez revoir toute la partie à la fin.</p>`;
  const color = view % 2 === (turnOf(game.startFen) === 'w' ? 1 : 0) ? 'w' : 'b';
  // En direct, après la réponse du bot, on montre aussi l'avis sur votre coup.
  const mine = live() && game.bot && color !== game.human ? game.moves[view - 2] : null;
  let h = '';
  if (mine) h += mine.report ? `<p class="evalword">Votre coup</p>${reportHtml(mine.report)}` : `<h2>${esc(mine.san)}</h2><p>Analyse de votre coup…</p>`;
  if (mine) h += `<p class="evalword">Réponse de ${esc(game.bot.name)}</p>`;
  h += m.report ? reportHtml(m.report) : `<h2>${esc(m.san)}</h2><p>${game.over && !m.pending ? 'Lancez l’analyse de la partie pour lire l’explication.' : 'Analyse en cours…'}</p>`;
  return h;
}

function movesHtml() {
  const black = turnOf(game.startFen) === 'b' ? 1 : 0;
  const cells = [...Array(black).fill(null), ...game.moves.map((m, i) => ({ ...m, i: i + 1 }))];
  const no = +game.startFen.split(' ')[5] || 1;
  let rows = '';
  const showMarks = prefs.coach || game.over;
  for (let i = 0; i < cells.length; i += 2) {
    const td = (m) => m ? `<td><button data-view="${m.i}"${m.i === view && !preview ? ' aria-current="true"' : ''}>${esc(m.san)}<span class="mark ${showMarks && m.report ? LABELS[m.report.label].tone : ''}">${showMarks && m.report ? LABELS[m.report.label].mark : ''}</span></button></td>` : '<td></td>';
    rows += `<tr><th>${no + i / 2}</th>${td(cells[i])}${td(cells[i + 1])}</tr>`;
  }
  return rows ? `<table>${rows}</table>` : '';
}

function graphHtml() {
  const pts = game.moves.map((m) => m.report && winPct(m.report.cpWhite));
  if (!game.over || pts.length < 2 || pts.some((p) => p == null)) return '';
  const w = pts.length;
  const d = `M0,100 L0,50 ${pts.map((p, i) => `L${i + 1},${(100 - p).toFixed(1)}`).join(' ')} L${w},100 Z`;
  const acc = (c) => {
    const a = game.moves.filter((m) => m.report.color === c).map((m) => m.report.accuracy);
    return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) + ' %' : '–';
  };
  const n = (c, l) => game.moves.filter((m) => m.report.color === c && m.report.label === l).length;
  const row = (t, f) => `<span>${t}</span><b>${f('w')}</b><b>${f('b')}</b>`;
  return `<svg id="graph" viewBox="0 0 ${w} 100" preserveAspectRatio="none" role="img" aria-label="Chances de gain des Blancs au fil de la partie"><path d="${d}"/><line x1="${view}" x2="${view}" y1="0" y2="100"/></svg>
  <div class="scores"><span></span><b>Blancs</b><b>Noirs</b>${row('Précision', acc)}${row('Imprécisions', (c) => n(c, 'imprecision'))}${row('Erreurs', (c) => n(c, 'erreur'))}${row('Gaffes', (c) => n(c, 'gaffe'))}</div>`;
}

function drawSide() {
  if (!game) return screen === 'library' ? drawLibrary() : drawSetup();
  const o = openingAt(names, game.startFen === START ? history(view) : []);
  const myTurn = live() && game.bot && turnOf(fenAt(view)) === game.human;
  const c = new Chess(fenAt(view));
  const keep = $('#moves')?.scrollTop ?? 0;
  const needReview = game.over && game.moves.length && game.moves.some((m) => !m.report) && review == null;
  side.innerHTML = `
    ${game.result ? `<h2>${esc(game.result)}</h2>` : ''}
    ${needReview ? '<p><button class="main" data-act="review">Analyser la partie</button></p>' : ''}
    <div id="coach" aria-live="polite">${coachHtml()}</div>
    <div class="row tools">
      <button data-act="hint" ${myTurn || (game.over && !c.isGameOver()) ? '' : 'disabled'}>${hintStep === 1 ? 'Montrer le coup' : 'Indice'}</button>
      <button data-act="threat" ${c.isGameOver() || c.inCheck() ? 'disabled' : ''}>Que menace l’adversaire ?</button>
      ${live() ? `<button data-act="whatif" aria-pressed="${whatIf}" ${myTurn ? '' : 'disabled'}>Et si je jouais…</button>` : ''}
    </div>
    ${o ? `<p class="opening">${esc(o.name)} (${o.eco})</p>` : ''}
    <div id="moves">${movesHtml()}</div>
    ${graphHtml()}
    <div class="row tools">
      ${live() ? `<button data-act="undo" ${myTurn && game.moves.length > 1 ? '' : 'disabled'}>Reprendre le coup</button><button data-act="resign">Abandonner</button>` : ''}
      <button data-act="pgn">Copier le PGN</button>
      <button data-act="new">Nouvelle partie</button>
      <button data-act="library">Mes parties</button>
    </div>
    <div class="row">
      <label class="check"><input type="checkbox" data-pref="coach" ${prefs.coach ? 'checked' : ''}> Coach en direct</label>
      <label class="check"><input type="checkbox" data-pref="evalbar" ${prefs.evalbar ? 'checked' : ''}> Barre d’évaluation</label>
    </div>`;
  const box = $('#moves'), cur = $('[aria-current]', box);
  box.scrollTop = keep;
  if (cur) {
    const t = cur.closest('tr');
    if (t.offsetTop < box.scrollTop || t.offsetTop + t.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = t.offsetTop - box.clientHeight / 2;
  }
}

function drawSetup() {
  const stats = store.get('stats', {});
  side.innerHTML = `
    <div class="row head"><h2>Choisissez votre adversaire</h2><button data-act="library">Mes parties</button></div>
    <form id="setup">
      <ul class="bots">${BOTS.map((b) => {
        const s = stats[b.id];
        return `<li><label><input type="radio" name="bot" value="${b.id}" ${prefs.bot === b.id ? 'checked' : ''}><span class="elo">${b.elo}</span><span>${b.name} <span class="bio">${b.bio}</span></span><span class="score">${s ? `${s.w} V, ${s.d} N, ${s.l} D` : ''}</span></label></li>`;
      }).join('')}
      <li><label><input type="radio" name="bot" value="custom" ${prefs.bot === 'custom' ? 'checked' : ''}><span class="elo" id="eloOut">${prefs.elo}</span><span>Sur mesure <span class="bio">Réglez le niveau et le style.</span></span></label>
      <div class="custom"><input type="range" name="elo" min="400" max="3200" step="50" value="${prefs.elo}" aria-label="Niveau Elo"><select name="style" aria-label="Style de jeu">${Object.entries(STYLES).map(([k, v]) => `<option value="${k}" ${prefs.style === k ? 'selected' : ''}>${v}</option>`).join('')}<option value="hasard" ${prefs.style === 'hasard' ? 'selected' : ''}>Au hasard</option></select></div></li></ul>
      <div class="row start">
        <div class="row" role="radiogroup" aria-label="Votre couleur">${[['w', 'Blancs'], ['b', 'Noirs'], ['r', 'Au hasard']].map(([k, v]) => `<label class="check"><input type="radio" name="color" value="${k}" ${prefs.color === k ? 'checked' : ''}> ${v}</label>`).join('')}</div>
        <button class="main">Jouer</button>
      </div>
    </form>
    <details><summary>Analyser une partie ou une position</summary>
      <p><label for="import">Collez un PGN (Chess.com, Lichess…) ou une position FEN.</label></p>
      <textarea id="import" spellcheck="false"></textarea>
      <p class="row"><button data-act="import">Ouvrir l’analyse</button><button data-act="playfen">Jouer à partir de cette FEN</button><span id="importErr" class="bad" role="alert"></span></p>
    </details>`;
}

async function drawLibrary() {
  let games = [];
  try { games = await library.all(); } catch { libraryDown = true; }
  if (game || screen !== 'library') return;
  const done = games.filter(outcomeFor);
  const count = (k) => done.filter((g) => outcomeFor(g) === k).length;
  const accs = done.map((g) => accuracyOf(g, g.human)).filter((a) => a != null);
  const FILTERS = { all: 'Toutes', w: 'Gagnées', l: 'Perdues', d: 'Nulles', open: 'En cours', other: 'Importées' };
  const kind = (g) => outcomeFor(g) ?? (g.bot ? 'open' : 'other');
  const shown = games.filter((g) => filter === 'all' || kind(g) === filter);
  const label = { w: ['Gagnée', 'good'], l: ['Perdue', 'bad'], d: ['Nulle', ''], open: ['En cours', 'warn'], other: ['Importée', ''] };
  const day = new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeStyle: 'short' });
  const item = (g) => {
    const [t, tone] = label[kind(g)];
    const o = g.startFen === START && openingAt(names, g.moves.map((m) => m.uci));
    const acc = g.bot ? accuracyOf(g, g.human) : null;
    const title = g.bot ? `${g.bot.name} (${g.bot.elo})` : g.result || 'Partie importée';
    return `<li><button class="open" data-open="${g.id}"><b>${esc(title)}</b> <span class="${tone}">${t}</span>
      <small>${esc(day.format(g.date))}, ${Math.ceil(g.moves.length / 2)} coups${acc != null ? `, précision ${acc} %` : ''}${o ? `<br>${esc(o.name)}` : ''}</small></button>
      <button data-del="${g.id}" aria-label="Supprimer la partie contre ${esc(title)}">Supprimer</button></li>`;
  };
  side.innerHTML = `
    <div class="row head"><h2>Mes parties</h2><button data-act="home">Nouvelle partie</button></div>
    ${libraryDown ? '<p class="bad" role="alert">Votre navigateur refuse le stockage local : les parties ne sont pas conservées. Quittez la navigation privée ou autorisez le stockage.</p>' : ''}
    ${done.length ? `<p>${done.length} partie${done.length > 1 ? 's' : ''} : ${count('w')} V, ${count('d')} N, ${count('l')} D.${accs.length ? ` Précision moyenne : ${Math.round(accs.reduce((a, b) => a + b, 0) / accs.length)} %.` : ''}</p>` : ''}
    ${games.length ? `<p><label>Afficher <select id="filter">${Object.entries(FILTERS).map(([k, v]) => `<option value="${k}" ${k === filter ? 'selected' : ''}>${v}</option>`).join('')}</select></label></p>` : '<p>Aucune partie pour l’instant. Chaque partie jouée ou importée apparaîtra ici.</p>'}
    <ul class="games">${shown.map(item).join('')}</ul>
    ${games.length && !shown.length ? '<p>Aucune partie dans cette catégorie.</p>' : ''}
    <div class="row tools"><button data-act="exportAll" ${games.length ? '' : 'disabled'}>Exporter toutes les parties</button>
      <label class="file">Importer un fichier PGN<input type="file" id="pgnFile" accept=".pgn,.txt"></label></div>
    <p class="evalword" role="status">${esc(notice)}</p>
    <p class="evalword">Les parties restent dans ce navigateur. Exportez-les pour les sauvegarder ou les passer sur un autre appareil.</p>`;
  notice = '';
}
async function openStored(id) {
  const g = await library.get(id);
  if (!g) return drawLibrary();
  open(g);
  if (g.over && g.moves.some((m) => !m.report)) runReview();
}
async function importFile(file) {
  const have = new Set((await library.all()).map((g) => g.id));
  let ok = 0, dup = 0, bad = 0;
  for (const t of splitPgn(await file.text())) {
    try {
      const g = fromPgn(t, BOTS, STYLES);
      if (have.has(g.id)) { dup++; continue; }
      await library.put(g);
      have.add(g.id);
      ok++;
    } catch { bad++; }
  }
  notice = `${ok} partie(s) importée(s)` + (dup ? `, ${dup} déjà présente(s)` : '') + (bad ? `, ${bad} illisible(s)` : '') + '.';
  filter = 'all';
  drawLibrary();
}
function leave(to) {
  token++;
  coachEngine?.cancel(); botEngine?.cancel();
  game = null; screen = to; clearNote(); orientation = 'white';
  save(); draw();
}

function draw() { drawBoard(); drawPlayers(); drawEval(); drawSide(); $('#nav').style.visibility = game ? '' : 'hidden'; }
function clearNote() { note = null; preview = null; whatIf = false; shapes = []; hintStep = 0; }

// --- Partie ----------------------------------------------------------------
function newGame(startFen = START) {
  const f = new FormData($('#setup'));
  Object.assign(prefs, { bot: f.get('bot'), elo: +f.get('elo'), style: f.get('style'), color: f.get('color') });
  store.set('prefs', prefs);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const bot = BOTS.find((b) => b.id === prefs.bot) ??
    { id: 'custom', name: 'Bot', elo: prefs.elo, style: prefs.style === 'hasard' ? pick(Object.keys(STYLES)) : prefs.style };
  const human = prefs.color === 'r' ? pick(['w', 'b']) : prefs.color;
  open({ id: newId(), date: Date.now(), startFen, moves: [], human, bot: { id: bot.id, name: bot.name, elo: bot.elo, style: bot.style }, over: false, result: '' });
}
function open(g) {
  token++;
  coachEngine?.cancel(); botEngine?.cancel();
  cache = new Map();
  game = g; view = g.moves.length; review = null; clearNote();
  orientation = g.human === 'b' ? 'black' : 'white';
  finishIfOver();
  save(); draw(); proceed();
}

function push(uci) {
  const c = new Chess(fenAt(game.moves.length));
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  game.moves.push({ uci: m.lan, san: pvMoves(m.before, [m.lan])[0].san, fen: c.fen(), report: null });
  view = game.moves.length;
  clearNote();
  finishIfOver();
  save(); draw();
}
function finishIfOver() {
  if (game.over) return;
  const c = new Chess(fenAt(game.moves.length));
  const seen = game.moves.map((m) => m.fen).concat(game.startFen).map((f) => f.split(' ').slice(0, 4).join(' '));
  const now = c.fen().split(' ').slice(0, 4).join(' ');
  if (c.isCheckmate()) end(c.turn() === game.human ? 'l' : 'w', 'échec et mat');
  else if (c.isStalemate()) end('d', 'pat');
  else if (c.isInsufficientMaterial()) end('d', 'matériel insuffisant');
  else if (c.isDrawByFiftyMoves()) end('d', 'règle des 50 coups');
  else if (seen.filter((f) => f === now).length >= 3) end('d', 'triple répétition');
}
function end(res, why) {
  game.over = true;
  game.outcome = res === 'd' ? '1/2-1/2' : (res === 'w') === (game.human === 'w') ? '1-0' : '0-1';
  game.result = game.bot ? `${{ w: 'Vous avez gagné', l: `${game.bot.name} gagne`, d: 'Partie nulle' }[res]} : ${why}` : '';
  if (game.bot) {
    const stats = store.get('stats', {});
    const s = (stats[game.bot.id] ??= { w: 0, d: 0, l: 0 });
    s[res]++;
    store.set('stats', stats);
  }
}

async function explainMove(i) {
  const g = game, m = g.moves[i], fen = i ? g.moves[i - 1].fen : g.startFen;
  if (m.report) return;
  m.pending = true;
  const [before, after] = await Promise.all([analyse(fen), analyse(m.fen)]);
  if (g !== game || g.moves[i] !== m || !before?.length || !after) return;
  const seq = g.moves.slice(0, i + 1).map((x) => x.uci);
  m.report = report({
    fen, uci: m.uci, linesBefore: before, linesAfter: after, prevUci: i ? g.moves[i - 1].uci : null,
    inBook: g.startFen === START && book.has(seq.slice(0, -1).join(' ')) && book.get(seq.slice(0, -1).join(' ')).has(m.uci),
  });
  delete m.pending;
  save();
}

/** Fait avancer la partie : analyse du dernier coup, puis tour du bot. */
async function proceed() {
  if (!game || !coachEngine) return;
  const t = token, n = game.moves.length, fen = fenAt(n);
  if (prefs.coach && game.bot && review == null) {
    for (const i of [n - 2, n - 1]) if (i >= 0) explainMove(i).then(() => { if (t === token) { drawSide(); drawEval(); } });
    if (!game.over) analyse(fen).then(() => t === token && drawEval());
  }
  if (game.over || !game.bot || turnOf(fen) === game.human) return;
  const wait = new Promise((r) => setTimeout(r, 450 + Math.random() * 700));
  const uci = await botMove(botEngine, { startFen: game.startFen, history: history(), fen, bot: game.bot, book: game.startFen === START ? book : null });
  await wait;
  if (t !== token || !uci || game.over || game.moves.length !== n) return;
  push(uci);
  proceed();
}

async function runReview() {
  const t = token;
  clearNote();
  for (let i = 0; i < game.moves.length; i++) {
    review = i / game.moves.length;
    drawSide();
    await explainMove(i);
    if (t !== token) return;
  }
  review = null;
  view = Math.min(view, game.moves.length);
  draw();
}

// --- Actions sur l'échiquier -----------------------------------------------
async function onBoardMove(from, to) {
  const base = preview?.fen ?? fenAt(view);
  const c = new Chess(base);
  const options = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
  const promotion = options.length > 1 ? await askPromotion(c.turn()) : undefined;
  if (options.length > 1 && !promotion) return draw();
  const uci = from + to + (promotion ?? '');
  if (preview || whatIf || !live()) return tryMove(base, uci);
  push(uci);
  proceed();
}
function askPromotion(color) {
  const box = $('#promo');
  const names = { q: 'Dame', r: 'Tour', b: 'Fou', n: 'Cavalier' };
  box.innerHTML = Object.entries(names).map(([k, v]) => `<button data-p="${k}">${v}</button>`).join('') + '<button>Annuler</button>';
  box.hidden = false;
  $('button', box).focus();
  return new Promise((r) => { box.onclick = (ev) => { const b = ev.target.closest('button'); if (b) { box.hidden = true; r(b.dataset.p); } }; });
}

/** « Et si je jouais… » : juge un coup sans l'ajouter à la partie. */
async function tryMove(fen, uci) {
  const [first] = pvMoves(fen, [uci]);
  const t = token;
  shapes = []; hintStep = 0;
  const mine = (preview = { fen: first.fen, uci });
  note = `<h2>${esc(first.san)}</h2><p>Analyse de cette idée…</p>`;
  draw();
  const [before, after] = await Promise.all([analyse(fen), analyse(first.fen)]);
  if (t !== token || preview !== mine || !before?.length || !after) return;
  const r = report({ fen, uci, linesBefore: before, linesAfter: after });
  note = `<p class="evalword">Coup d’essai, la partie n’est pas modifiée.</p>${reportHtml(r)}`;
  if (after[0]) shapes = [arrow(after[0].pv[0], 'red')];
  draw();
}

async function hint() {
  const fen = fenAt(view), t = token, v = view;
  const step = hintStep + 1;
  const lines = await analyse(fen);
  if (t !== token || v !== view || !lines?.length) return;
  const top = lines[0], uci = top.pv[0];
  const why = reasons(fen, uci, { pv: top.pv, cp: toCp(top), prevUci: view ? game.moves[view - 1].uci : null });
  clearNote();
  if (step === 1) {
    const THEME = { mat: 'Il y a un mat à trouver.', gain: 'Il y a du matériel à gagner.', combinaison: 'Une combinaison gagne du matériel.', fourchette: 'Cherchez une attaque double.', clouage: 'Cherchez un clouage.', enfilade: 'Cherchez une enfilade.', decouverte: 'Cherchez une attaque à la découverte.', 'menace-mat': 'Vous pouvez créer une menace de mat.', 'pare-mat': 'Attention, vous êtes menacé de mat.', fuite: 'Une de vos pièces est en danger.', defense: 'Une de vos pièces a besoin d’aide.', roque: 'Pensez à la sécurité du roi.', developpement: 'Une pièce attend encore de sortir.', centre: 'Regardez du côté du centre.', reprise: 'Pensez à reprendre.' };
    note = `<h2>Indice</h2><p>${THEME[why[0].tag] ?? 'Cherchez à rendre une pièce plus active.'} La pièce à jouer est entourée sur l’échiquier.</p>`;
    shapes = [{ orig: uci.slice(0, 2), brush: 'blue' }];
    hintStep = 1;
  } else {
    const line = pvMoves(fen, top.pv);
    note = `<h2>Jouez <span class="mark">${esc(line[0].san)}</span></h2>${ul(why.slice(0, 4).map((r) => r.text))}<h3>Suite probable</h3>${lineHtml(line)}`;
    if (lines[1]) note += `<p class="evalword">Autres idées : ${lines.slice(1).map((l) => esc(pvMoves(fen, l.pv, 1)[0].san)).join(', ')}.</p>`;
    shapes = [arrow(uci, 'blue')];
  }
  draw();
}

async function threat() {
  const base = fenAt(view), t = token, v = view;
  // Au trait du joueur, on fait « passer » son tour ; sinon l'adversaire joue déjà.
  const fen = !game.bot || turnOf(base) === game.human ? flipTurn(base) : base;
  if (!fen) return;
  const lines = await analyse(fen, 500);
  if (t !== token || v !== view || !lines?.length) return;
  const d = describeThreat(fen, lines[0]);
  clearNote();
  note = d.serious
    ? `<h2>La menace : <span class="bad">${esc(d.san)}</span></h2>${ul(d.why)}${lineHtml(d.line)}`
    : `<h2>Pas de menace directe</h2><p>Si vous passiez votre tour, l’adversaire jouerait sans doute ${esc(d.san)}, sans danger immédiat.</p>`;
  shapes = [arrow(d.uci, 'red')];
  draw();
}

function importGame(text, play) {
  const err = (t) => { $('#importErr').textContent = t; };
  text = text.trim();
  if (!text) return err('Collez d’abord un PGN ou une FEN.');
  const c = new Chess();
  try {
    c.load(text);
    return play ? newGame(c.fen()) : open({ id: newId(), date: Date.now(), startFen: c.fen(), moves: [], human: 'w', bot: null, over: true, result: '' });
  } catch { if (play) return err('Cette FEN n’est pas valide.'); }
  const games = splitPgn(text);
  if (games.length > 1) return err('Il y a plusieurs parties : importez le fichier depuis « Mes parties ».');
  let g;
  try { g = fromPgn(text, BOTS, STYLES); } catch { return err('Ce texte n’est ni un PGN ni une FEN lisible.'); }
  g.over = true;
  open(g);
  runReview();
}

const actions = {
  hint, threat, review: runReview,
  whatif() { const on = !whatIf; clearNote(); whatIf = on; if (on) note = '<h2>Et si je jouais…</h2><p>Jouez le coup qui vous tente. Le coach vous dira ce qu’il vaut, sans toucher à la partie.</p>'; draw(); },
  back() { clearNote(); draw(); },
  undo() {
    token++;
    coachEngine.cancel(); botEngine.cancel();
    game.moves.splice(-2);
    view = game.moves.length;
    clearNote(); save(); draw(); proceed();
  },
  resign() { token++; botEngine.cancel(); end('l', 'abandon'); clearNote(); save(); draw(); },
  new() { leave('setup'); },
  home() { leave('setup'); },
  library() { leave('library'); },
  async exportAll() {
    const text = (await library.all()).map(toPgn).join('\n\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
    a.download = `mes-parties-${new Date().toISOString().slice(0, 10)}.pgn`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },
  async pgn(b) {
    try { await navigator.clipboard.writeText(toPgn(game)); b.textContent = 'PGN copié'; } catch { note = `<h2>PGN de la partie</h2><textarea readonly>${esc(toPgn(game))}</textarea>`; drawSide(); }
  },
  import() { importGame($('#import').value, false); },
  playfen() { importGame($('#import').value, true); },
};

function go(n) {
  if (!game) return;
  view = Math.max(0, Math.min(game.moves.length, n));
  clearNote();
  draw();
}

side.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (ev.target.closest('#graph')) {
    const r = $('#graph').getBoundingClientRect();
    return go(Math.round(((ev.clientX - r.left) / r.width) * game.moves.length));
  }
  if (!b) return;
  if (b.dataset.open) openStored(b.dataset.open);
  else if (b.dataset.del) {
    // Deux clics : le premier demande confirmation sur le bouton lui-même.
    if (b.dataset.sure) library.remove(b.dataset.del).then(drawLibrary);
    else { b.dataset.sure = '1'; b.textContent = 'Confirmer'; b.classList.add('bad'); }
  } else if (b.dataset.act) actions[b.dataset.act](b);
  else if (b.dataset.view) go(+b.dataset.view);
  else if (b.dataset.fen) {
    note ??= coachHtml(); // garde l'explication affichée pendant qu'on suit la variante
    preview = { fen: b.dataset.fen, uci: b.dataset.uci };
    shapes = [];
    draw();
  }
});
side.addEventListener('submit', (ev) => { ev.preventDefault(); newGame(); });
side.addEventListener('input', (ev) => {
  if (ev.target.name === 'elo') { $('#eloOut').textContent = ev.target.value; }
  if (['elo', 'style'].includes(ev.target.name)) $('[value=custom]', side).checked = true;
});
side.addEventListener('change', (ev) => {
  if (ev.target.id === 'filter') { filter = ev.target.value; return drawLibrary(); }
  if (ev.target.id === 'pgnFile' && ev.target.files[0]) return importFile(ev.target.files[0]);
  const k = ev.target.dataset.pref;
  if (!k) return;
  prefs[k] = ev.target.checked;
  store.set('prefs', prefs);
  draw();
  if (k === 'coach' && prefs.coach && live()) proceedCoachOnly();
});
function proceedCoachOnly() {
  const t = token, n = game.moves.length;
  for (const i of [n - 2, n - 1]) if (i >= 0) explainMove(i).then(() => { if (t === token) { drawSide(); drawEval(); } });
}
const NAV = { first: () => go(0), prev: () => go(view - 1), next: () => go(view + 1), last: () => go(Infinity) };
$('#nav').addEventListener('click', (ev) => {
  const k = ev.target.dataset.nav;
  if (k) NAV[k]();
  else if (ev.target.id === 'flip') { orientation = orientation === 'white' ? 'black' : 'white'; draw(); }
});
addEventListener('keydown', (ev) => {
  if (/INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
  const k = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last' }[ev.key];
  if (k && game) { ev.preventDefault(); NAV[k](); }
});

// --- Mise à jour -----------------------------------------------------------
// Version site : le service worker garde l'outil disponible hors ligne et sert
// toujours la dernière version. Version fichier : on compare avec le dépôt.
const online = location.protocol === 'https:';
if (online) navigator.serviceWorker?.register('sw.js').catch(() => {});
else fetch(`https://raw.githubusercontent.com/${REPO}/main/version.json`, { cache: 'no-store' }).then((r) => r.json()).then((v) => {
  if (v.version && v.version !== VERSION) {
    $('#update').hidden = false;
    $('#update').href = `https://github.com/${REPO}/blob/main/echecs.html`;
  }
}).catch(() => {});

(async () => {
  // Reprise de la partie en cours (et de celle d'avant l'historique).
  const old = store.get('game', null);
  let g = old && { id: newId(), date: Date.now(), ...old };
  try { localStorage.removeItem('echecs.game'); } catch { /* stockage bloqué */ }
  const id = store.get('current', null);
  if (!g && id) g = await library.get(id).catch(() => null);
  if (g) open(g); else draw();
})();
