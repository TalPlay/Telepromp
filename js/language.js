// Erkennt, ob ein Skript deutsch oder englisch ist. Das Sprachmodell muss zum
// Text passen - ein deutsches Modell macht aus englischer Rede Kauderwelsch,
// der zu keiner Stelle im Skript passt.

const DE_MARKERS = new Set(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'wir', 'sie', 'mit',
  'für', 'auf', 'von', 'zu', 'dass', 'ein', 'eine', 'sich', 'auch', 'im', 'den', 'dem', 'werden',
  'haben', 'wird', 'sind', 'noch', 'nach', 'bei', 'oder', 'aber', 'wie', 'als', 'um', 'uns']);

const EN_MARKERS = new Set(['the', 'and', 'is', 'are', 'of', 'to', 'in', 'that', 'we', 'you',
  'for', 'with', 'this', 'it', 'our', 'have', 'has', 'will', 'not', 'but', 'they', 'from',
  'was', 'were', 'their', 'which', 'been', 'would', 'about', 'can']);

// Liefert { lang: 'de' | 'en', confidence: 0..1, counts }.
export function detectLanguage(text) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length < 12) return { lang: null, confidence: 0, counts: { de: 0, en: 0 } };

  let de = 0;
  let en = 0;
  for (const w of words) {
    if (DE_MARKERS.has(w)) de++;
    else if (EN_MARKERS.has(w)) en++;
  }
  // Umlaute und ß kommen im Englischen nicht vor und wiegen entsprechend schwer.
  const umlauts = (text.match(/[äöüßÄÖÜ]/g) || []).length;
  de += Math.min(umlauts, words.length * 0.08) * 2;

  const total = de + en;
  if (total < 3) return { lang: null, confidence: 0, counts: { de, en } };

  const lang = de >= en ? 'de' : 'en';
  const confidence = Math.abs(de - en) / total;
  return { lang, confidence, counts: { de, en } };
}

// Passt die eingestellte Sprache nicht zum Text, ist das fast immer ein Versehen.
export function languageMismatch(text, configured) {
  const { lang, confidence } = detectLanguage(text);
  if (!lang || confidence < 0.5) return null;
  return lang === configured ? null : lang;
}
