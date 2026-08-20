import test from 'node:test';
import assert from 'node:assert/strict';
import { appendDictation, markerOpen, closeOpenMarkers } from '../js/dictation.js';

test('schreibt den Satzanfang groß', () => {
  assert.equal(appendDictation('', 'guten morgen zusammen', 'de'), 'Guten morgen zusammen');
});

test('setzt gesprochene Satzzeichen ohne Leerzeichen davor', () => {
  const t = appendDictation('', 'guten morgen komma schön dass sie da sind punkt', 'de');
  assert.equal(t, 'Guten morgen, schön dass sie da sind.');
});

test('schreibt nach einem Satzende wieder groß', () => {
  let t = appendDictation('', 'das war der erste teil punkt', 'de');
  t = appendDictation(t, 'jetzt kommt der zweite punkt', 'de');
  assert.equal(t, 'Das war der erste teil. Jetzt kommt der zweite.');
});

test('kennt neue Zeile und neuen Absatz', () => {
  const t = appendDictation('', 'erste zeile neue zeile zweite zeile neuer absatz neuer block', 'de');
  assert.equal(t, 'Erste zeile\nZweite zeile\n\nNeuer block');
});

test('großschreiben auf Zuruf für einzelne Wörter', () => {
  const t = appendDictation('', 'wir starten in groß hamburg und groß berlin', 'de');
  assert.equal(t, 'Wir starten in Hamburg und Berlin');
});

test('mehrteilige Befehle gehen vor einteiligen', () => {
  const t = appendDictation('', 'ende neuer absatz anfang', 'de');
  assert.equal(t, 'Ende\n\nAnfang');
});

test('englische Befehle', () => {
  const t = appendDictation('', 'good morning comma welcome period new paragraph our results', 'en');
  assert.equal(t, 'Good morning, welcome.\n\nOur results');
});

test('hängt sauber an vorhandenen Text an', () => {
  assert.equal(appendDictation('Guten Morgen.', 'wie geht es ihnen fragezeichen', 'de'),
    'Guten Morgen. Wie geht es ihnen?');
});

test('leere Äußerung ändert nichts', () => {
  assert.equal(appendDictation('Text', '', 'de'), 'Text');
  assert.equal(appendDictation('Text', '   ', 'de'), 'Text');
});

test('markiert wichtige Stellen auf Zuruf', () => {
  const t = appendDictation('', 'unser ziel ist wichtig fünfundzwanzig prozent wachstum wichtig punkt', 'de');
  assert.equal(t, 'Unser ziel ist ==fünfundzwanzig prozent wachstum==.');
});

test('wichtig anfang und ende funktionieren über mehrere Äußerungen', () => {
  let t = appendDictation('', 'jetzt kommt wichtig anfang der zentrale satz', 'de');
  t = appendDictation(t, 'den ich nicht vergessen darf wichtig ende punkt', 'de');
  assert.equal(t, 'Jetzt kommt ==der zentrale satz den ich nicht vergessen darf==.');
});

test('legt Kapitel und Notizen als eigene Zeilen an', () => {
  let t = appendDictation('', 'kapitel ergebnisse punkt', 'de');
  t = appendDictation(t, 'der umsatz ist gestiegen punkt', 'de');
  t = appendDictation(t, 'notiz folie drei zeigen punkt', 'de');
  assert.equal(t, '# Ergebnisse\n\nDer umsatz ist gestiegen.\n\n> Folie drei zeigen\n\n');
});

test('schließt offene Markierungen am Ende des Diktats', () => {
  const open = appendDictation('', 'das ist wichtig ganz zentral', 'de');
  assert.ok(markerOpen(open, '=='));
  assert.equal(closeOpenMarkers(open), 'Das ist ==ganz zentral==');
  assert.equal(closeOpenMarkers('Alles ==sauber== zu'), 'Alles ==sauber== zu');
});

test('betonung als Umschalter', () => {
  const t = appendDictation('', 'das ist betont sehr entscheidend betont punkt', 'de');
  assert.equal(t, 'Das ist **sehr entscheidend**.');
});

test('eine Markierung überdauert die Sprechpause', () => {
  // "wichtig" fällt ans Ende der Äußerung - der Marker darf nicht verlorengehen.
  let t = appendDictation('', 'jetzt kommt es wichtig', 'de');
  t = appendDictation(t, 'der entscheidende satz wichtig punkt', 'de');
  assert.equal(t, 'Jetzt kommt es ==der entscheidende satz==.');
});
