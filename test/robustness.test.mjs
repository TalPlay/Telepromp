import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript } from '../js/parser.js';
import { Aligner, wordSim } from '../js/matcher.js';
import { SCRIPT_DE } from './fixtures.mjs';

const script = parseScript(SCRIPT_DE + '\n\n' + SCRIPT_DE.replace(/Quartal/g, 'Halbjahr'), 'de');
const words = script.tokens.map((t) => t.w);

// Verhört sich lautähnlich, so wie es echte Erkennung tut.
function verhoeren(word, rnd) {
  const swaps = [[/t/g, 'd'], [/k/g, 'g'], [/f/g, 'v'], [/ei/g, 'ai'], [/s/g, 'z'],
                 [/ch/g, 'sch'], [/b/g, 'p'], [/ü/g, 'u'], [/ä/g, 'e']];
  const [from, to] = swaps[Math.floor(rnd() * swaps.length)];
  return word.replace(from, to);
}

// Erzeugt eine Erkennung mit vorgegebener Trefferquote.
function schlechteErkennung(list, korrektAnteil, seed = 3) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const fremdwoerter = ['also', 'irgendwie', 'system', 'projekt', 'bereich', 'ähm', 'dinge'];
  return list.map((w) => {
    const r = rnd();
    if (r < korrektAnteil) return w;                       // korrekt erkannt
    if (r < korrektAnteil + (1 - korrektAnteil) * 0.6) return verhoeren(w, rnd); // lautähnlich verhört
    return fremdwoerter[Math.floor(rnd() * fremdwoerter.length)];                // komplett daneben
  });
}

function vortragen(aligner, gesprochen, schrittMs = 400) {
  let t = 1000;
  aligner.begin(t);
  for (let i = 0; i < gesprochen.length; i += 2) {
    aligner.pushHeard(gesprochen.slice(i, i + 2));
    t += schrittMs;
    aligner.update(t);
  }
  return aligner.position;
}

test('folgt bei rund einem Drittel korrekt erkannter Wörter', () => {
  const gesprochen = schlechteErkennung(words.slice(0, 90), 0.34);
  const a = new Aligner(script);
  const pos = vortragen(a, gesprochen);
  assert.ok(Math.abs(pos - 90) <= 15, `Position ${pos} statt ~90`);
  assert.equal(a.state, 'tracking');
});

test('folgt bei der Hälfte korrekt erkannter Wörter', () => {
  const gesprochen = schlechteErkennung(words.slice(0, 90), 0.5, 11);
  const a = new Aligner(script);
  const pos = vortragen(a, gesprochen);
  assert.ok(Math.abs(pos - 90) <= 12, `Position ${pos} statt ~90`);
});

test('die Toleranzschwelle entscheidet über Mitlaufen oder Stillstand', () => {
  // Härtere Simulation: falsch erkannt heißt hier wirklich falsch.
  const fremd = ['also', 'irgendwie', 'system', 'projekt', 'bereich', 'denke'];
  let s = 3;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const gesprochen = words.slice(0, 90).map((w) => (rnd() < 0.3 ? w : fremd[Math.floor(rnd() * fremd.length)]));

  const jetzt = new Aligner(script);
  const frueher = new Aligner(script, { trackThreshold: 0.5, jumpThreshold: 0.68, backThreshold: 0.62 });
  const p1 = vortragen(jetzt, gesprochen);
  const p2 = vortragen(frueher, gesprochen);
  assert.ok(p1 > 40, `folgt bei 30 % Erkennung nicht: ${p1}`);
  assert.ok(p1 > p2 + 30, `kaum besser als vorher: jetzt ${p1}, vorher ${p2}`);
});

test('lautähnliche Verwechslungen zählen als Treffer', () => {
  // Der Lautvergleich rettet nur einen Teil, aber er kostet nichts.
  assert.ok(wordSim('quartal', 'kartell', 'de', true) >= 0.5);
  assert.equal(wordSim('quartal', 'kartell', 'de', false), 0);
});

test('reiner Fremdtext lässt die Position auch auf Dauer stehen', () => {
  const a = new Aligner(script);
  a.begin(1000);
  let t = 1000;
  const fremd = 'also irgendwie system projekt bereich denke sache frage moment lösung ansatz'.split(' ');
  for (let i = 0; i < 60; i++) {
    a.pushHeard([fremd[i % fremd.length]]);
    t += 400;
    a.update(t);
  }
  assert.ok(a.position < 8, `Position driftete auf ${a.position}`);
});

test('springt trotz Toleranz nicht in den zweiten, fast gleichen Teil', () => {
  // Das Skript enthält denselben Text zweimal - der Abgleich muss im ersten bleiben.
  const gesprochen = schlechteErkennung(words.slice(0, 60), 0.5, 5);
  const a = new Aligner(script);
  const pos = vortragen(a, gesprochen);
  assert.ok(pos < words.length / 2, `sprang in die zweite Hälfte: ${pos} von ${words.length}`);
});

test('reine Fremdwörter bewegen die Position weiterhin nicht', () => {
  const a = new Aligner(script);
  a.begin(1000);
  let t = 1000;
  for (const w of 'gartenzwerge winterfest einwintern lackieren gießkanne'.split(' ')) {
    a.pushHeard([w]);
    t += 400;
    a.update(t);
  }
  assert.equal(a.position, 0);
});
