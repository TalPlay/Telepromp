import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript } from '../js/parser.js';
import { Aligner } from '../js/matcher.js';
import { SCRIPT_DE } from './fixtures.mjs';

const script = parseScript(SCRIPT_DE, 'de');
const words = script.tokens.map((t) => t.w);

// Simuliert eine Erkennung, die Woerter auslaesst, verwechselt und ergaenzt.
function garble(list, rate, seed = 1) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const out = [];
  for (const w of list) {
    const r = rnd();
    if (r < rate * 0.4) continue;                                  // ausgelassen
    if (r < rate * 0.7) { out.push(w.slice(0, Math.max(3, w.length - 2))); continue; } // falsch erkannt
    if (r < rate) { out.push(w); out.push('äh'); continue; }        // Fuellwort
    out.push(w);
  }
  return out;
}

function speak(aligner, spoken, { chunk = 2, startTime = 1000, stepMs = 400 } = {}) {
  let t = startTime;
  const trace = [];
  for (let i = 0; i < spoken.length; i += chunk) {
    aligner.pushHeard(spoken.slice(i, i + chunk));
    t += stepMs;
    trace.push(aligner.update(t));
  }
  return trace;
}

test('folgt wortgetreuem Vortrag eng', () => {
  const a = new Aligner(script);
  const spoken = words.slice(0, 60);
  speak(a, spoken);
  assert.ok(Math.abs(a.position - 60) <= 4, `Position ${a.position} statt ~60`);
  assert.equal(a.state, 'tracking');
  assert.ok(a.confidence > 0.7, `Confidence ${a.confidence}`);
});

test('folgt trotz freier Formulierung (25 % Abweichung)', () => {
  const a = new Aligner(script);
  speak(a, garble(words.slice(0, 80), 0.25, 7));
  assert.ok(Math.abs(a.position - 80) <= 10, `Position ${a.position} statt ~80`);
  assert.equal(a.state, 'tracking');
});

test('friert bei freiem Sprechen ein und findet danach zurück', () => {
  const a = new Aligner(script);
  speak(a, words.slice(0, 40));
  const frozen = a.position;

  // Laengerer Exkurs, der im Skript nicht vorkommt.
  const digression = ('das erinnert mich an eine geschichte aus meiner zeit in hamburg damals hatten wir ' +
    'einen kollegen der immer zu spät kam und trotzdem jede diskussion gewonnen hat').split(' ');
  const trace = speak(a, digression, { startTime: 20000 });
  assert.equal(a.state, 'freewheel', 'sollte in freies Sprechen wechseln');
  assert.ok(Math.abs(a.position - frozen) <= 6, `Position driftete: ${frozen} -> ${a.position}`);

  // Wiedereinstieg an der richtigen Stelle im Skript.
  speak(a, words.slice(45, 70), { startTime: 40000 });
  assert.ok(Math.abs(a.position - 70) <= 8, `Wiedereinstieg misslungen: ${a.position}`);
  assert.equal(a.state, 'tracking');
});

test('springt bei Wiederholung träge zurück', () => {
  const a = new Aligner(script);
  speak(a, words.slice(0, 90));
  const before = a.position;
  // Rednerin greift einen frueheren Punkt noch einmal auf.
  const trace = speak(a, words.slice(30, 48), { startTime: 60000 });
  assert.ok(a.position < before - 20, `kein Rücksprung: ${before} -> ${a.position}`);
  assert.ok(Math.abs(a.position - 48) <= 8, `Rücksprungziel ungenau: ${a.position}`);
  // Traegheit: in den ersten Runden darf die Position noch nicht zurückfallen.
  const earlyBackJump = trace.slice(0, 2).some((s) => s.position < before - 10);
  assert.equal(earlyBackJump, false, 'Rücksprung war nicht träge');
});

test('resync findet die Stelle im ganzen Skript', () => {
  const a = new Aligner(script);
  a.setPosition(0);
  a.pushHeard(words.slice(85, 100));
  const before = a.position;
  const s = a.resync(5000);
  assert.ok(Math.abs(a.position - 100) <= 6, `resync landete bei ${a.position}`);
  assert.ok(s.confidence > 0.6);
});

test('ignoriert Stille ohne Positionsverlust', () => {
  const a = new Aligner(script);
  speak(a, words.slice(0, 30));
  const p = a.position;
  for (let i = 0; i < 5; i++) a.update(100000 + i * 1000);
  assert.equal(a.position, p);
});
