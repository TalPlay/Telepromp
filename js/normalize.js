// Wortnormalisierung fuer den Abgleich zwischen Skripttext und Spracherkennung.
// Die Erkennung liefert reine Kleinbuchstaben ohne Interpunktion und schreibt
// Zahlen aus ("25" -> "fuenfundzwanzig"), das Skript tut das nicht. Beide Seiten
// laufen deshalb durch dieselbe Normalisierung.

const DE_ONES = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun',
  'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const DE_TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];

const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function deUnder100(n) {
  if (n < 20) return DE_ONES[n];
  const t = Math.floor(n / 10), o = n % 10;
  if (o === 0) return DE_TENS[t];
  return (o === 1 ? 'ein' : DE_ONES[o]) + 'und' + DE_TENS[t];
}

function deNumber(n) {
  if (n === 0) return 'null';
  const parts = [];
  const mio = Math.floor(n / 1000000);
  const tsd = Math.floor((n % 1000000) / 1000);
  const rest = n % 1000;
  if (mio > 0) parts.push(mio === 1 ? 'eine million' : deNumber(mio) + ' millionen');
  if (tsd > 0) parts.push((tsd === 1 ? 'ein' : deNumber(tsd)) + 'tausend');
  if (rest > 0) {
    const h = Math.floor(rest / 100), r = rest % 100;
    let s = '';
    if (h > 0) s += (h === 1 ? 'ein' : DE_ONES[h]) + 'hundert';
    if (r > 0) s += deUnder100(r);
    parts.push(s);
  }
  return parts.join(' ');
}

function enUnder100(n) {
  if (n < 20) return EN_ONES[n];
  const t = Math.floor(n / 10), o = n % 10;
  return o === 0 ? EN_TENS[t] : EN_TENS[t] + ' ' + EN_ONES[o];
}

function enNumber(n) {
  if (n === 0) return 'zero';
  const parts = [];
  const mio = Math.floor(n / 1000000);
  const tsd = Math.floor((n % 1000000) / 1000);
  const rest = n % 1000;
  if (mio > 0) parts.push(enNumber(mio) + ' million');
  if (tsd > 0) parts.push(enNumber(tsd) + ' thousand');
  if (rest > 0) {
    const h = Math.floor(rest / 100), r = rest % 100;
    if (h > 0) parts.push(EN_ONES[h] + ' hundred');
    if (r > 0) parts.push(enUnder100(r));
  }
  return parts.join(' ');
}

// Jahreszahlen spricht man anders als Mengen: 1999 -> "neunzehnhundertneunundneunzig".
function deYear(n) {
  const hi = Math.floor(n / 100), lo = n % 100;
  if (hi >= 10 && hi <= 19 && n >= 1100 && n < 2000) {
    return DE_ONES[hi] + 'hundert' + (lo ? deUnder100(lo) : '');
  }
  return deNumber(n);
}

// Deutsche Zahlwoerter werden zusammengeschrieben ("zweitausendneunzehn"),
// englische bleiben getrennt ("two thousand nineteen").
export function numberToWords(n, lang, opts = {}) {
  if (!Number.isFinite(n) || n < 0 || n > 999999999) return String(n);
  if (lang === 'en') return enNumber(n);
  // Jahreszahl-Lesart nur bei vierstelligen Zahlen ohne Tausendertrennzeichen:
  // "1999" -> neunzehnhundertneunundneunzig, "1.999" -> eintausendneunhundert...
  if (opts.plainFourDigit && n >= 1100 && n < 2000) return deYear(n).replace(/ /g, '');
  return deNumber(n).replace(/ /g, '');
}

const SYMBOLS = {
  de: { '%': 'prozent', '€': 'euro', '$': 'dollar', '&': 'und', '@': 'at', '§': 'paragraph', '+': 'plus', '=': 'gleich', '°': 'grad' },
  en: { '%': 'percent', '€': 'euro', '$': 'dollar', '&': 'and', '@': 'at', '§': 'section', '+': 'plus', '=': 'equals', '°': 'degrees' },
};

const ABBREV = {
  de: { 'z.b.': 'zum beispiel', 'zb': 'zum beispiel', 'd.h.': 'das heißt', 'usw': 'und so weiter', 'bzw': 'beziehungsweise', 'ca': 'circa', 'nr': 'nummer', 'mio': 'millionen', 'mrd': 'milliarden', 'tsd': 'tausend', 'prof': 'professor', 'dr': 'doktor', 'evtl': 'eventuell', 'inkl': 'inklusive', 'max': 'maximal', 'min': 'minimal' },
  en: { 'e.g.': 'for example', 'i.e.': 'that is', 'etc': 'et cetera', 'vs': 'versus', 'approx': 'approximately', 'no': 'number', 'dr': 'doctor', 'prof': 'professor', 'incl': 'including', 'max': 'maximum', 'min': 'minimum' },
};

// Fuellwoerter, die beim Abgleich kaum Aussagekraft haben. Sie werden nicht
// entfernt (die Reihenfolge bleibt so stabil), aber niedriger gewichtet.
const STOPWORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines',
  'und', 'oder', 'aber', 'auch', 'noch', 'schon', 'nur', 'sehr', 'so', 'wie', 'als', 'wenn',
  'ist', 'sind', 'war', 'waren', 'wird', 'werden', 'hat', 'haben', 'kann', 'können',
  'ich', 'wir', 'sie', 'er', 'es', 'man', 'mir', 'uns', 'ihr', 'ihre', 'ihren', 'sein', 'seine',
  'in', 'im', 'an', 'am', 'auf', 'aus', 'bei', 'mit', 'nach', 'von', 'vom', 'zu', 'zum', 'zur',
  'für', 'über', 'unter', 'durch', 'um', 'vor', 'da', 'dann', 'hier', 'dass', 'sich', 'nicht',
  'the', 'a', 'an', 'and', 'or', 'but', 'also', 'just', 'very', 'so', 'as', 'if', 'is', 'are',
  'was', 'were', 'will', 'has', 'have', 'can', 'i', 'we', 'you', 'they', 'it', 'he', 'she',
  'in', 'on', 'at', 'of', 'to', 'for', 'with', 'from', 'by', 'about', 'this', 'that', 'not',
]);

export function isStopword(w) {
  return STOPWORDS.has(w);
}

// Zerlegt beliebigen Text in normalisierte Woerter.
export function tokenizeWords(text, lang = 'de') {
  const syms = SYMBOLS[lang] || SYMBOLS.de;
  const abbr = ABBREV[lang] || ABBREV.de;
  const out = [];
  // Symbole vereinzeln, damit sie als eigenes Wort auftauchen.
  let s = text.toLowerCase();
  for (const [sym, word] of Object.entries(syms)) {
    if (s.includes(sym)) s = s.split(sym).join(' ' + word + ' ');
  }
  const raw = s.split(/[\s]+/);
  for (let chunk of raw) {
    if (!chunk) continue;
    const abbrKey = chunk.replace(/[^a-zäöüß.]/g, '');
    const expansion = abbr[abbrKey] || abbr[abbrKey.replace(/\.+$/, '')];
    if (expansion) {
      for (const w of expansion.split(' ')) out.push(w);
      continue;
    }
    // Zahlen mit Tausendertrennung/Dezimalstellen aufloesen.
    const numMatch = chunk.match(/^[^0-9]*([0-9][0-9.,]*)[^0-9]*$/);
    if (numMatch) {
      const grouped = /[.,]\d{3}\b/.test(numMatch[1]);
      const digits = numMatch[1].replace(/\.(?=\d{3}\b)/g, '').replace(/,(?=\d{3}\b)/g, '');
      const [intPart, fracPart] = digits.split(/[.,]/);
      const n = parseInt(intPart, 10);
      if (Number.isFinite(n)) {
        const plainFourDigit = !grouped && intPart.length === 4;
        for (const w of numberToWords(n, lang, { plainFourDigit }).split(' ')) if (w) out.push(w);
        if (fracPart) {
          out.push(lang === 'en' ? 'point' : 'komma');
          for (const d of fracPart.split('')) out.push(numberToWords(parseInt(d, 10), lang));
        }
        continue;
      }
    }
    const cleaned = chunk.replace(/[^\p{L}\p{N}]/gu, '');
    if (cleaned) out.push(cleaned);
  }
  return mergeNumberWords(out, lang);
}

// Ein einzelnes Wort normalisieren (ohne Aufspaltung).
export function normalizeWord(w, lang = 'de') {
  const t = tokenizeWords(w, lang);
  return t.length ? t[0] : '';
}

// Wortstamm-Naeherung: deutsche Flexionsendungen abschneiden, damit
// "Kundenzufriedenheit" und "Kundenzufriedenheiten" noch zusammenfinden.
export function stem(w) {
  if (w.length <= 4) return w;
  return w.replace(/(en|er|es|em|te|ten|est|st|e|s|n)$/, '');
}

// Die Erkennung liefert deutsche Zahlwoerter oft zerlegt ("fünf und zwanzig",
// "ein hundert"), das Skript enthaelt sie als eine Zahl. Hier werden solche
// Folgen wieder zu einem Wort zusammengezogen, damit beide Seiten passen.
const DE_UNITS = new Set(['ein', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun']);
const DE_TENS_SET = new Set(['zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig']);
const DE_SCALES = ['hundert', 'tausend'];

export function mergeNumberWords(words, lang = 'de') {
  if (lang !== 'de' || words.length < 2) return words;
  let out = words;

  // "fünf und zwanzig" -> "fünfundzwanzig"
  const joined = [];
  for (let i = 0; i < out.length; i++) {
    if (i + 2 < out.length && DE_UNITS.has(out[i]) && out[i + 1] === 'und' && DE_TENS_SET.has(out[i + 2])) {
      joined.push((out[i] === 'eins' ? 'ein' : out[i]) + 'und' + out[i + 2]);
      i += 2;
      continue;
    }
    joined.push(out[i]);
  }
  out = joined;

  // "ein hundert" -> "einhundert", "zwei tausend neunzehn" -> "zweitausendneunzehn"
  const scaled = [];
  for (let i = 0; i < out.length; i++) {
    let word = out[i];
    let merged = true;
    while (merged && i + 1 < out.length) {
      merged = false;
      const next = out[i + 1];
      const wordIsNumber = DE_UNITS.has(word) || DE_TENS_SET.has(word) || /(?:und(?:zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig)|hundert|tausend)$/.test(word);
      if (wordIsNumber && DE_SCALES.includes(next)) {
        word += next;
        i++;
        merged = true;
      } else if (/(?:hundert|tausend)$/.test(word) && (DE_UNITS.has(next) || DE_TENS_SET.has(next) || /und(?:zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig)$/.test(next) || /^(zehn|elf|zwölf|dreizehn|vierzehn|fünfzehn|sechzehn|siebzehn|achtzehn|neunzehn)$/.test(next))) {
        word += next;
        i++;
        merged = true;
      }
    }
    scaled.push(word);
  }
  return scaled;
}
