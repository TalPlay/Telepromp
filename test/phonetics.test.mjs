import test from 'node:test';
import assert from 'node:assert/strict';
import { koelnerPhonetik, soundex, phoneticCode } from '../js/phonetics.js';

test('Kölner Phonetik bildet gleich klingende Wörter gleich ab', () => {
  assert.equal(koelnerPhonetik('Meyer'), koelnerPhonetik('Maier'));
  assert.equal(koelnerPhonetik('Wirtz'), koelnerPhonetik('Wirz'));
  // Genau solche Verwechslungen produziert die Erkennung.
  assert.equal(koelnerPhonetik('Quartal'), koelnerPhonetik('Kartell'));
});

test('Kölner Phonetik trennt klar verschiedene Wörter', () => {
  assert.notEqual(koelnerPhonetik('Umsatz'), koelnerPhonetik('Kosten'));
  assert.notEqual(koelnerPhonetik('Wachstum'), koelnerPhonetik('Vorstand'));
});

test('Soundex für englische Wörter', () => {
  assert.equal(soundex('Robert'), soundex('Rupert'));
  assert.equal(soundex('quarter'), soundex('quartor'));
  assert.notEqual(soundex('revenue'), soundex('costs'));
});

test('kurze Wörter bekommen keinen Code', () => {
  assert.equal(phoneticCode('und', 'de'), '');
  assert.ok(phoneticCode('quartal', 'de').length > 0);
});
