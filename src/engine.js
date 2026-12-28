// Pilote UCI : une file d'attente de recherches au-dessus d'un transport
// (Web Worker dans le navigateur, processus enfant dans les tests).
export class Engine {
  constructor(transport) {
    this.t = transport;
    this.queue = [];
    this.job = null;
    this.name = 'Stockfish';
    this.ready = new Promise((resolve, reject) => {
      this.onReady = resolve;
      transport.onError(reject);
    });
    transport.onLine((l) => this.line(l));
    transport.send('uci');
  }

  line(l) {
    if (l.startsWith('id name ')) this.name = l.slice(8);
    else if (l === 'uciok') this.onReady();
    else if (this.job && l.startsWith('info ') && l.includes(' pv ')) {
      const p = parseInfo(l);
      if (p) {
        this.job.lines[p.multipv - 1] = p;
        this.job.onInfo?.(this.job.lines.filter(Boolean));
      }
    } else if (this.job && l.startsWith('bestmove')) {
      const { resolve, lines } = this.job;
      const best = l.split(' ')[1];
      this.job = null;
      resolve({ best: best === '(none)' ? null : best, lines: lines.filter(Boolean) });
      this.next();
    }
  }

  /** opts : { fen, moves?, multipv?, depth?, movetime?, options? } */
  analyse(opts) {
    return new Promise((resolve) => {
      this.queue.push({ ...opts, resolve, lines: [] });
      this.next();
    });
  }

  /** Abandonne les recherches en attente et écourte celle en cours. */
  cancel() {
    for (const j of this.queue.splice(0)) j.resolve(null);
    if (this.job) {
      const { resolve } = this.job;
      this.job.resolve = () => resolve(null);
      this.t.send('stop');
    }
  }

  async next() {
    if (this.job || !this.queue.length) return;
    const j = (this.job = this.queue.shift());
    await this.ready;
    this.t.send(`setoption name MultiPV value ${j.multipv ?? 1}`);
    for (const [k, v] of Object.entries(j.options ?? {})) this.t.send(`setoption name ${k} value ${v}`);
    this.t.send(`position fen ${j.fen}${j.moves?.length ? ' moves ' + j.moves.join(' ') : ''}`);
    let go = 'go';
    if (j.depth) go += ` depth ${j.depth}`;
    if (j.movetime) go += ` movetime ${j.movetime}`;
    this.t.send(go);
  }
}

export function parseInfo(l) {
  if (/ (lowerbound|upperbound) /.test(l)) return null;
  const m = l.match(/ depth (\d+).* multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
  if (!m) return null;
  return {
    depth: +m[1],
    multipv: +m[2],
    cp: m[3] === 'cp' ? +m[4] : null,
    mate: m[3] === 'mate' ? +m[4] : null,
    pv: m[5].trim().split(' '),
  };
}

/** Score unique en centipions ; les mats dépassent toute évaluation normale. */
export function toCp(s) {
  if (s.mate == null) return s.cp;
  return s.mate > 0 ? 10000 - s.mate : -10000 - s.mate;
}
