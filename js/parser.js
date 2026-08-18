// Parser fuer das Skriptformat.
//
//   # Kapitel / ## Abschnitt   -> Sprungmarke, wird mitgesprochen
//   > Regieanweisung           -> Notiz, wird NICHT gesprochen und nicht abgeglichen
//   ==wichtiger Teil==         -> Kernaussage; erinnert dich, wenn du sie auslaesst
//   **betont**                 -> nur optisch hervorgehoben
//   Leerzeile                  -> neuer Absatz
//
// Ergebnis: eine flache Tokenliste fuer den Abgleich plus Bloecke mit
// Anzeigewoertern, die auf diese Tokens zeigen.

import { tokenizeWords, isStopword } from './normalize.js';

const MARK_RE = /==([^=]+)==/g;
const BOLD_RE = /\*\*([^*]+)\*\*/g;

function splitStyledRuns(text) {
  // Liefert [{ text, mark:bool, bold:bool }] fuer eine Zeile.
  const runs = [];
  let rest = text;
  let idx = 0;
  const markers = [];
  MARK_RE.lastIndex = 0;
  let m;
  while ((m = MARK_RE.exec(text))) markers.push({ start: m.index, end: m.index + m[0].length, inner: m[1], kind: 'mark' });
  BOLD_RE.lastIndex = 0;
  while ((m = BOLD_RE.exec(text))) {
    const overlaps = markers.some((k) => m.index < k.end && m.index + m[0].length > k.start);
    if (!overlaps) markers.push({ start: m.index, end: m.index + m[0].length, inner: m[1], kind: 'bold' });
  }
  markers.sort((a, b) => a.start - b.start);
  for (const k of markers) {
    if (k.start > idx) runs.push({ text: text.slice(idx, k.start), mark: false, bold: false });
    runs.push({ text: k.inner, mark: k.kind === 'mark', bold: k.kind === 'bold' });
    idx = k.end;
  }
  if (idx < text.length) runs.push({ text: text.slice(idx), mark: false, bold: false });
  rest = null;
  return runs.filter((r) => r.text.length > 0);
}

export function parseScript(source, lang = 'de') {
  const tokens = [];      // { w, block, mark, stop }
  const blocks = [];      // { type, level, words:[], tokenStart, tokenEnd }
  const marks = [];       // { id, tokenStart, tokenEnd, text, block, keyTokens }
  const chapters = [];

  const rawBlocks = String(source || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);

  for (const rawBlock of rawBlocks) {
    const lines = rawBlock.split('\n').map((l) => l.trim()).filter((l) => l.length);
    if (!lines.length) continue;

    for (const line of lines) {
      const blockIndex = blocks.length;
      const tokenStart = tokens.length;

      if (line.startsWith('>')) {
        blocks.push({ type: 'note', level: 0, words: [{ text: line.replace(/^>\s?/, ''), tokenStart, tokenCount: 0, mark: null, bold: false }], tokenStart, tokenEnd: tokenStart });
        continue;
      }

      let type = 'para';
      let level = 0;
      let content = line;
      const h = line.match(/^(#{1,3})\s+(.*)$/);
      if (h) {
        type = 'heading';
        level = h[1].length;
        content = h[2];
      }

      const words = [];
      let openMark = null;
      for (const run of splitStyledRuns(content)) {
        if (run.mark) {
          openMark = { id: marks.length, tokenStart: tokens.length, tokenEnd: tokens.length, text: run.text.trim(), block: blockIndex, keyTokens: [] };
        }
        const pieces = run.text.split(/(\s+)/);
        for (const piece of pieces) {
          if (!piece) continue;
          if (/^\s+$/.test(piece)) {
            words.push({ text: piece, space: true, tokenStart: tokens.length, tokenCount: 0, mark: openMark ? openMark.id : null, bold: run.bold });
            continue;
          }
          const norm = tokenizeWords(piece, lang);
          const start = tokens.length;
          for (const w of norm) {
            tokens.push({ w, block: blockIndex, mark: openMark ? openMark.id : null, stop: isStopword(w) });
          }
          words.push({ text: piece, tokenStart: start, tokenCount: norm.length, mark: openMark ? openMark.id : null, bold: run.bold });
        }
        if (run.mark && openMark) {
          openMark.tokenEnd = tokens.length;
          openMark.keyTokens = [];
          for (let i = openMark.tokenStart; i < openMark.tokenEnd; i++) {
            if (!tokens[i].stop) openMark.keyTokens.push(i);
          }
          // Reine Stoppwort-Markierungen brauchen trotzdem etwas zum Pruefen.
          if (!openMark.keyTokens.length) {
            for (let i = openMark.tokenStart; i < openMark.tokenEnd; i++) openMark.keyTokens.push(i);
          }
          marks.push(openMark);
          openMark = null;
        }
      }

      blocks.push({ type, level, words, tokenStart, tokenEnd: tokens.length });
      if (type === 'heading') {
        chapters.push({ blockIndex, title: content.replace(/==|\*\*/g, ''), tokenStart });
      }
    }
  }

  return { tokens, blocks, marks, chapters, lang };
}

// Schaetzt die Sprechdauer in Sekunden bei gegebener Wortrate.
export function estimateDuration(tokenCount, wordsPerMinute = 130) {
  return (tokenCount / wordsPerMinute) * 60;
}
