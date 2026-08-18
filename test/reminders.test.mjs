import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript } from '../js/parser.js';
import { MarkTracker } from '../js/reminders.js';
import { tokenizeWords } from '../js/normalize.js';
import { SCRIPT_DE } from './fixtures.mjs';

const script = parseScript(SCRIPT_DE, 'de');
const words = script.tokens.map((t) => t.w);
const firstMark = script.marks[0];

test('markiert eine gesagte Stelle als erledigt', () => {
  const mt = new MarkTracker(script);
  const heard = words.slice(0, firstMark.tokenEnd + 10);
  const r = mt.update(firstMark.tokenEnd + 30, heard);
  assert.equal(r.statuses[firstMark.id], 'said');
  assert.equal(r.missed.length, 0);
});

test('erinnert erst nach dem Absatz, wenn die Stelle ausgelassen wurde', () => {
  const mt = new MarkTracker(script);
  // Rednerin spricht die Kernaussage nicht aus, sondern umschreibt sie vage.
  const heard = tokenizeWords('wir hatten ein ordentliches quartal und alle haben gut gearbeitet', 'de');
  const block = script.blocks[firstMark.block];

  const mid = mt.update(firstMark.tokenEnd + 1, heard);
  assert.equal(mid.missed.length, 0, 'zu früh erinnert');

  const after = mt.update(block.tokenEnd + 10, heard);
  assert.equal(after.missed.length, 1);
  assert.equal(after.missed[0].id, firstMark.id);
});

test('erkennt Nachholen und löst die Erinnerung auf', () => {
  const mt = new MarkTracker(script);
  const block = script.blocks[firstMark.block];
  const vague = tokenizeWords('naja es lief insgesamt ganz gut im letzten quartal', 'de');
  mt.update(block.tokenEnd + 10, vague);
  assert.equal(mt.marks[0].status, 'missed');

  const later = vague.concat(tokenizeWords('unser umsatz ist im dritten quartal um 25 prozent gestiegen', 'de'));
  const r = mt.update(block.tokenEnd + 20, later);
  assert.deepEqual(r.resolved, [firstMark.id]);
  assert.equal(r.missed.length, 0);
});

test('weggewischte Erinnerung kommt nicht zurück', () => {
  const mt = new MarkTracker(script);
  const block = script.blocks[firstMark.block];
  mt.update(block.tokenEnd + 10, tokenizeWords('anderes thema', 'de'));
  mt.dismiss(firstMark.id);
  const r = mt.update(block.tokenEnd + 40, tokenizeWords('noch ein anderes thema', 'de'));
  assert.equal(r.missed.length, 0);
});

test('erkennt umformulierte Wiedergabe als gesagt', () => {
  const mt = new MarkTracker(script);
  const block = script.blocks[firstMark.block];
  // Andere Wortstellung, gleiche Kernbegriffe.
  const heard = tokenizeWords('im dritten quartal ist der umsatz gestiegen und zwar um 25 prozent', 'de');
  const r = mt.update(block.tokenEnd + 10, heard);
  assert.equal(r.statuses[firstMark.id], 'said');
});
