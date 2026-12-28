// Bibliothèque d'ouvertures (base CC0 de Lichess), lignes « eco|nom|coups UCI ».
export function parseOpenings(text) {
  const names = new Map(), book = new Map();
  for (const line of text.split('\n')) {
    const [eco, name, moves] = line.split('|');
    if (!moves) continue;
    names.set(moves, { eco, name: frenchName(name) });
    const seq = moves.split(' ');
    for (let i = 0; i < seq.length; i++) {
      const key = seq.slice(0, i).join(' ');
      if (!book.has(key)) book.set(key, new Map());
      const m = book.get(key);
      m.set(seq[i], (m.get(seq[i]) ?? 0) + 1);
    }
  }
  return { names, book };
}

export function openingAt(names, history) {
  for (let n = history.length; n > 0; n--) {
    const o = names.get(history.slice(0, n).join(' '));
    if (o) return { ...o, ply: n };
  }
  return null;
}

const FR = {
  'Sicilian Defense': 'Défense sicilienne', 'French Defense': 'Défense française', 'Caro-Kann Defense': 'Défense Caro-Kann',
  'Ruy Lopez': 'Partie espagnole', 'Italian Game': 'Partie italienne', 'Scotch Game': 'Partie écossaise',
  "Queen's Gambit": 'Gambit dame', "Queen's Gambit Declined": 'Gambit dame refusé', "Queen's Gambit Accepted": 'Gambit dame accepté',
  "King's Gambit": 'Gambit roi', "King's Gambit Accepted": 'Gambit roi accepté', "King's Gambit Declined": 'Gambit roi refusé',
  'Slav Defense': 'Défense slave', 'Semi-Slav Defense': 'Défense semi-slave', "King's Indian Defense": 'Défense est-indienne',
  "Queen's Indian Defense": 'Défense ouest-indienne', 'Nimzo-Indian Defense': 'Défense nimzo-indienne',
  'Grünfeld Defense': 'Défense Grünfeld', 'English Opening': 'Ouverture anglaise', 'Zukertort Opening': 'Ouverture Zukertort',
  'Réti Opening': 'Ouverture Réti', 'Scandinavian Defense': 'Défense scandinave', 'Pirc Defense': 'Défense Pirc',
  'Modern Defense': 'Défense moderne', 'Alekhine Defense': 'Défense Alekhine', 'Dutch Defense': 'Défense hollandaise',
  'Vienna Game': 'Partie viennoise', 'Four Knights Game': 'Partie des quatre cavaliers', "Three Knights Opening": 'Partie des trois cavaliers',
  'Russian Game': 'Défense russe (Petrov)', "Petrov's Defense": 'Défense russe (Petrov)', "Bishop's Opening": 'Partie du fou',
  'Philidor Defense': 'Défense Philidor', 'Catalan Opening': 'Ouverture catalane', 'London System': 'Système de Londres',
  'Benoni Defense': 'Défense Benoni', 'Benko Gambit': 'Gambit Benko', 'Indian Defense': 'Défense indienne',
  "King's Pawn Game": 'Partie du pion roi', "Queen's Pawn Game": 'Partie du pion dame', "King's Knight Opening": 'Ouverture du cavalier roi',
  'Bird Opening': 'Ouverture Bird', 'Trompowsky Attack': 'Attaque Trompowsky', 'Nimzowitsch Defense': 'Défense Nimzowitsch',
  'Ponziani Opening': 'Ouverture Ponziani', 'Bogo-Indian Defense': 'Défense bogo-indienne', "King's Indian Attack": 'Attaque est-indienne',
};
function frenchName(name) {
  const i = name.indexOf(':');
  const fam = i < 0 ? name : name.slice(0, i);
  return (FR[fam] ?? fam) + (i < 0 ? '' : ' :' + name.slice(i + 1));
}
