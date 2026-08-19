import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, languageMismatch } from '../js/language.js';
import { SCRIPT_DE } from './fixtures.mjs';

const EN = `Good morning everyone and welcome to our quarterly review. Our revenue grew by
25 percent in the third quarter, which is the strongest growth we have seen in three years.
Costs remained almost flat, and that improved our margin considerably. In the second part
I would like to talk about the service quality we delivered to our customers.`;

test('erkennt deutschen Text', () => {
  const r = detectLanguage(SCRIPT_DE);
  assert.equal(r.lang, 'de');
  assert.ok(r.confidence > 0.5, `Sicherheit nur ${r.confidence}`);
});

test('erkennt englischen Text', () => {
  const r = detectLanguage(EN);
  assert.equal(r.lang, 'en');
  assert.ok(r.confidence > 0.5, `Sicherheit nur ${r.confidence}`);
});

test('meldet die Abweichung zwischen Text und Einstellung', () => {
  assert.equal(languageMismatch(EN, 'de'), 'en');
  assert.equal(languageMismatch(SCRIPT_DE, 'en'), 'de');
  assert.equal(languageMismatch(EN, 'en'), null);
  assert.equal(languageMismatch(SCRIPT_DE, 'de'), null);
});

test('hält sich bei zu kurzem oder unklarem Text zurück', () => {
  assert.equal(languageMismatch('Hallo', 'en'), null);
  assert.equal(languageMismatch('Setup Update Meeting Team Feedback Design Review Sprint Backlog Deadline Support Service', 'de'), null);
});
