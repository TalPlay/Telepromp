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
  },
};

const SENTENCE_END = /[.!?]$/;

function capitalize(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

// Soll das nächste Wort großgeschrieben werden?
function needsCapital(text) {
  const trimmed = text.replace(/[\s]+$/, '');
  if (!trimmed) return true;
  if (/\n$/.test(text)) return true;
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
        text = text.replace(/\s+$/, '') + command.punct;
        continue;
      }
      if (command.newline) {
        text = text.replace(/[ \t]+$/, '') + '\n'.repeat(command.newline);
        continue;
      }
      if (command.open) {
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

    const glued = /[\n]$/.test(text) || text === '';
    const separator = glued ? '' : (/\s$/.test(text) ? '' : ' ');
    text += separator + pendingOpen + word;
    pendingOpen = '';
  }

  return text;
}

// Kurzhilfe für die Oberfläche.
export function commandHints(lang = 'de') {
  return lang === 'en'
    ? ['period', 'comma', 'question mark', 'new line', 'new paragraph', 'capital']
    : ['Punkt', 'Komma', 'Fragezeichen', 'neue Zeile', 'neuer Absatz', 'groß'];
}
