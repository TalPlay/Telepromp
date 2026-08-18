import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript } from '../js/parser.js';
import { Aligner } from '../js/matcher.js';
import { tokenizeWords } from '../js/normalize.js';
import { SCRIPT_DE } from './fixtures.mjs';

// Ein Skript in der Länge eines echten Vortrags, ohne Wiederholungen.
const LONG = SCRIPT_DE + '\n\n' + [
  'Im zweiten Teil geht es um die Entwicklung unserer Servicequalität über die vergangenen Monate.',
  'Die Zahl der Reklamationen ist um ein Drittel zurückgegangen, obwohl wir deutlich mehr Aufträge bearbeitet haben.',
  'Besonders erfreulich finde ich die Rückmeldungen zur telefonischen Erreichbarkeit unserer Hotline.',
  'Wir haben die Wartezeit von im Schnitt vier Minuten auf unter neunzig Sekunden gedrückt.',
  'Dafür haben wir im Frühjahr zwei zusätzliche Kolleginnen eingestellt und die Schichtplanung umgestellt.',
  'Der dritte Abschnitt behandelt unsere Investitionen in die Fertigung am Standort Regensburg.',
  'Die neue Anlage läuft seit Mai im Zweischichtbetrieb und hat die Durchlaufzeit halbiert.',
  'Damit können wir Aufträge annehmen, die wir im vergangenen Jahr noch ablehnen mussten.',
].join('\n\n');

const script = parseScript(LONG, 'de');
const words = script.tokens.map((t) => t.w);

test('das Testskript ist lang genug für den Fernfall', () => {
  assert.ok(words.length > 200, `nur ${words.length} Wörter`);
});

test('findet die Stelle, wenn weit entfernt vom Skriptanfang eingestiegen wird', () => {
  const a = new Aligner(script);
  a.begin(1000);
  const start = words.length - 40;   // Rednerin beginnt im letzten Abschnitt
  let t = 1000;
  for (let i = start; i < start + 30; i += 2) {
    a.pushHeard(words.slice(i, i + 2));
    t += 400;
    a.update(t);
  }
  assert.ok(Math.abs(a.position - (start + 30)) <= 10,
    `Position ${a.position}, erwartet ~${start + 30}`);
  assert.equal(a.state, 'tracking');
});

test('meldet ehrlich, wenn nie ein Treffer zustande kommt', () => {
  const a = new Aligner(script);
  a.begin(1000);
  let t = 1000;
  for (const w of tokenizeWords('gartenzwerge im winter richtig einwintern und pflegen damit der lack hält', 'de')) {
    a.pushHeard([w]);
    t += 400;
    a.update(t);
  }
  assert.equal(a.state, 'freewheel', 'Zustand muss den fehlenden Bezug zeigen');
  assert.equal(a.position, 0);
});

test('meldet ehrlich, wenn das Mikrofon gar nichts liefert', () => {
  const a = new Aligner(script);
  a.begin(1000);
  for (let i = 0; i < 20; i++) a.update(1000 + i * 600);
  assert.equal(a.state, 'silent', 'Stille muss von freiem Sprechen unterscheidbar sein');
});

test('die globale Suche bevorzugt bei Gleichstand die nähere Stelle', () => {
  // Derselbe Satz zweimal im Skript - die Position soll nicht quer springen.
  const doubled = parseScript('Guten Tag allerseits.\n\n' + 'x '.repeat(300) + '\n\nGuten Tag allerseits.', 'de');
  const a = new Aligner(doubled);
  a.begin(1000);
  a.setPosition(doubled.tokens.length - 4);
  a.pushHeard(tokenizeWords('guten tag allerseits', 'de'));
  const s = a.searchGlobally(20000, 0.6);
  assert.ok(s && s.position > 200, `sprang auf ${s && s.position} statt zur nahen Fundstelle`);
});
