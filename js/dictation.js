// Diktat: gesprochenen Text in Skripttext verwandeln.
//
// Die Erkennung liefert nur Kleinbuchstaben ohne Satzzeichen. Deshalb gibt es
// gesprochene Befehle ("Punkt", "neuer Absatz"), und der erste Buchstabe nach
// einem Satzende wird automatisch großgeschrieben.

const COMMANDS = {
  de: {
    'punkt': { punct: '.' },
    'satzzeichen punkt': { punct: '.' },
    'komma': { punct: ',' },
    'fragezeichen': { punct: '?' },
    'ausrufezeichen': { punct: '!' },
    'doppelpunkt': { punct: ':' },
    'semikolon': { punct: ';' },
    'strichpunkt': { punct: ';' },
    'bindestrich': { glue: '-' },
    'gedankenstrich': { word: '–' },
    'klammer auf': { open: '(' },
    'klammer zu': { punct: ')' },
    'neue zeile': { newline: 1 },
    'neuer absatz': { newline: 2 },
    'absatz': { newline: 2 },
    'groß': { capitalizeNext: true },
    'gross': { capitalizeNext: true },
    'wichtig': { toggle: '==' },
    'wichtig anfang': { open: '==' },
    'wichtig ende': { close: '==' },
    'betont': { toggle: '**' },
    'betont anfang': { open: '**' },
    'betont ende': { close: '**' },
    'kapitel': { line: '# ' },
    'überschrift': { line: '# ' },
    'abschnitt': { line: '## ' },
    'notiz': { line: '> ' },
    'regieanweisung': { line: '> ' },
  },
  en: {
    'period': { punct: '.' },
    'full stop': { punct: '.' },
    'comma': { punct: ',' },
    'question mark': { punct: '?' },
    'exclamation mark': { punct: '!' },
    'colon': { punct: ':' },
    'semicolon': { punct: ';' },
    'hyphen': { glue: '-' },
    'dash': { word: '–' },
    'open bracket': { open: '(' },
    'close bracket': { punct: ')' },
    'new line': { newline: 1 },
    'new paragraph': { newline: 2 },
    'capital': { capitalizeNext: true },
    'important': { toggle: '==' },
    'important start': { open: '==' },
    'important end': { close: '==' },
    'emphasis': { toggle: '**' },
    'chapter': { line: '# ' },
    'heading': { line: '# ' },
    'section': { line: '## ' },
    'note': { line: '> ' },
  },
};

const SENTENCE_END = /[.!?]$/;
const MARKERS = ['==', '**'];

function lastLineOf(text) {
  return text.slice(text.lastIndexOf('\n') + 1);
}

// Überschriften und Regieanweisungen sind Zeilen, keine Sätze: Ein gesprochenes
// "Punkt" beendet dort die Zeile, statt einen Punkt zu setzen.
function inStructuredLine(text) {
  return /^(#{1,3}|>)\s/.test(lastLineOf(text));
}

// Steht gerade eine Markierung offen? Das steht im Text selbst - eine ungerade
// Zahl an Markern bedeutet: noch nicht geschlossen.
export function markerOpen(text, marker) {
  const count = text.split(marker).length - 1;
  return count % 2 === 1;
}

// Am Ende des Diktats offen gebliebene Markierungen schließen.
export function closeOpenMarkers(text) {
  let out = text;
  for (const marker of MARKERS) {
    if (markerOpen(out, marker)) out = out.replace(/\s+$/, '') + marker;
  }
  return out;
}

function capitalize(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

// Soll das nächste Wort großgeschrieben werden?
function needsCapital(text) {
  const trimmed = text.replace(/[\s]+$/, '');
  if (!trimmed) return true;
  if (/\n$/.test(text)) return true;
  // Direkt hinter "# " oder "> " beginnt ebenfalls etwas Neues.
  if (/^(#{1,3}|>)\s*$/.test(lastLineOf(text))) return true;
  const openMarker = MARKERS.find((m) => trimmed.endsWith(m));
  if (openMarker) return needsCapital(trimmed.slice(0, -openMarker.length));
  const lastChar = trimmed.slice(-1);
  return SENTENCE_END.test(lastChar) || lastChar === ':';
}

// Hängt eine erkannte Äußerung an vorhandenen Text an.
export function appendDictation(existing, spoken, lang = 'de') {
  const commands = COMMANDS[lang] || COMMANDS.de;
  const words = String(spoken || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return existing;

  let text = existing;
  let capitalizeNext = false;
  let pendingOpen = '';

  for (let i = 0; i < words.length; i++) {
    // Zweiwortbefehle haben Vorrang ("neuer absatz" vor "absatz").
    const pair = i + 1 < words.length ? `${words[i]} ${words[i + 1]}` : null;
    const command = (pair && commands[pair]) || commands[words[i]];
    if (command) {
      if (pair && commands[pair]) i++;

      if (command.punct) {
        // In einer Überschrift oder Notiz beendet ein Satzzeichen die Zeile.
        if (inStructuredLine(text) && /[.!?]/.test(command.punct)) {
          text = text.replace(/[ \t]+$/, '') + '\n\n';
          continue;
        }
        text = text.replace(/\s+$/, '') + command.punct;
        continue;
      }
      if (command.line) {
        text = text.replace(/\s+$/, '');
        text += (text ? '\n\n' : '') + command.line;
        continue;
      }
      if (command.toggle) {
        if (markerOpen(text, command.toggle)) {
          text = text.replace(/\s+$/, '') + command.toggle;
        } else {
          pendingOpen = command.toggle;
        }
        continue;
      }
      if (command.close) {
        if (markerOpen(text, command.close)) text = text.replace(/\s+$/, '') + command.close;
        continue;
      }
      if (command.newline) {
        text = text.replace(/[ \t]+$/, '') + '\n'.repeat(command.newline);
        continue;
      }
      if (command.open) {
        if (MARKERS.includes(command.open) && markerOpen(text, command.open)) continue;
        pendingOpen = command.open;
        continue;
      }
      if (command.glue) {
        text = text.replace(/\s+$/, '') + command.glue;
        continue;
      }
      if (command.capitalizeNext) {
        capitalizeNext = true;
        continue;
      }
      if (command.word) {
        text += (text && !/\s$/.test(text) ? ' ' : '') + command.word;
        continue;
      }
    }

    let word = words[i];
    if (capitalizeNext || needsCapital(text)) word = capitalize(word);
    capitalizeNext = false;

    const glued = /[\n]$/.test(text) || text === ''
      || MARKERS.some((m) => text.endsWith(m) && markerOpen(text, m));
    const separator = glued ? '' : (/\s$/.test(text) ? '' : ' ');
    text += separator + pendingOpen + word;
    pendingOpen = '';
  }

  // Ein Marker am Ende der Äußerung bleibt im Text stehen, damit die nächste
  // Äußerung nach der Sprechpause dahinter weiterschreibt.
  if (pendingOpen) {
    text += (text && !/\s$/.test(text) ? ' ' : '') + pendingOpen;
  }

  return text;
}

// Vollständige Übersicht für die Oberfläche.
export function commandList(lang = 'de') {
  return lang === 'en'
    ? ['period / comma / question mark → . , ?', 'new line, new paragraph',
       'capital → next word capitalised', 'important … important → ==marked==',
       'emphasis … emphasis → **bold**', 'chapter, section → heading', 'note → stage direction']
    : ['Punkt / Komma / Fragezeichen → . , ?', 'neue Zeile, neuer Absatz',
       'groß → nächstes Wort groß', 'wichtig … wichtig → ==Markierung==',
       'betont … betont → **Betonung**', 'Kapitel, Abschnitt → Überschrift',
       'Notiz → Regieanweisung'];
}

// Kurzhilfe für die Oberfläche.
export function commandHints(lang = 'de') {
  return lang === 'en'
    ? ['period', 'comma', 'new paragraph', 'capital', 'important', 'chapter', 'note']
    : ['Punkt', 'Komma', 'neuer Absatz', 'groß', 'wichtig', 'Kapitel', 'Notiz'];
}
