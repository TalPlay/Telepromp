// Lautschrift-Vergleich für den Abgleich.
//
// Spracherkennung verhört sich meist lautähnlich: aus "hier sind" wird
// "kreuz it", aus "Quartal" wird "Kartell". Buchstabenvergleich wertet das als
// Totalausfall, obwohl es fast gleich klingt. Die Kölner Phonetik (Deutsch)
// und Soundex (Englisch) bilden solche Wörter auf denselben Code ab.

// Kölner Phonetik: bildet deutsche Wörter auf Ziffernfolgen ab.
export function koelnerPhonetik(word) {
  const w = word.toUpperCase().replace(/[ÄÖÜ]/g, (c) => ({ 'Ä': 'A', 'Ö': 'O', 'Ü': 'U' })[c])
    .replace(/ß/gi, 'S').replace(/[^A-Z]/g, '');
  if (!w) return '';

  const codes = [];
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const prev = w[i - 1];
    const next = w[i + 1];
    let code = null;

    switch (c) {
      case 'A': case 'E': case 'I': case 'J': case 'O': case 'U': case 'Y':
        code = '0'; break;
      case 'H':
        code = null; break;
      case 'B':
        code = '1'; break;
      case 'P':
        code = next === 'H' ? '3' : '1'; break;
      case 'D': case 'T':
        code = 'CSZ'.includes(next) ? '8' : '2'; break;
      case 'F': case 'V': case 'W':
        code = '3'; break;
      case 'G': case 'K': case 'Q':
        code = '4'; break;
      case 'C':
        if (i === 0) code = 'AHKLOQRUX'.includes(next) ? '4' : '8';
        else if ('SZ'.includes(prev)) code = '8';
        else code = 'AHKOQUX'.includes(next) ? '4' : '8';
        break;
      case 'X':
        code = 'CKQ'.includes(prev) ? '8' : '48'; break;
      case 'L':
        code = '5'; break;
      case 'M': case 'N':
        code = '6'; break;
      case 'R':
        code = '7'; break;
      case 'S': case 'Z':
        code = '8'; break;
      default:
        code = null;
    }
    if (code !== null) codes.push(code);
  }

  // Gleiche Ziffern zusammenfassen, Nullen außer am Anfang entfernen.
  let joined = codes.join('');
  joined = joined.replace(/(.)\1+/g, '$1');
  return joined.charAt(0) + joined.slice(1).replace(/0/g, '');
}

// Soundex für englische Wörter.
export function soundex(word) {
  const w = word.toUpperCase().replace(/[^A-Z]/g, '');
  if (!w) return '';
  const map = { B: 1, F: 1, P: 1, V: 1, C: 2, G: 2, J: 2, K: 2, Q: 2, S: 2, X: 2, Z: 2,
    D: 3, T: 3, L: 4, M: 5, N: 5, R: 6 };
  let out = w[0];
  let last = map[w[0]] || 0;
  for (let i = 1; i < w.length && out.length < 4; i++) {
    const code = map[w[i]] || 0;
    if (code && code !== last) out += code;
    if (w[i] !== 'H' && w[i] !== 'W') last = code;
  }
  return out.padEnd(4, '0');
}

const cache = new Map();

export function phoneticCode(word, lang = 'de') {
  if (word.length < 4) return '';
  const key = lang + ':' + word;
  let code = cache.get(key);
  if (code === undefined) {
    code = lang === 'en' ? soundex(word) : koelnerPhonetik(word);
    if (cache.size > 20000) cache.clear();
    cache.set(key, code);
  }
  return code;
}
