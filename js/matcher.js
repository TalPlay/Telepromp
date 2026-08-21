// Abgleich zwischen erkannter Sprache und Skript.
//
// Grundidee: die zuletzt gehoerten Woerter werden per lokalem Alignment
// (Smith-Waterman auf Wortebene) gegen ein Fenster rund um die aktuelle
// Position gelegt. Das toleriert ausgelassene, zusaetzliche und falsch
// erkannte Woerter - genau das, was passiert, wenn man frei formuliert.
//
// Verhalten laut Anforderung:
//  - kein Treffer  -> Position friert ein ("freies Sprechen"), kein Wegdriften
//  - vorwaerts     -> reagiert sofort
//  - rueckwaerts   -> nur nach mehrfacher Bestaetigung

import { stem } from './normalize.js';
import { phoneticCode } from './phonetics.js';

export const DEFAULTS = {
  probeSize: 7,           // Woerter im Vergleichsfenster
  windowBack: 120,        // Suchbereich hinter der Position (erlaubt Rücksprünge)
  windowFwd: 160,         // Suchbereich vor der Position
  freeBack: 250,          // erweiterter Bereich, wenn gerade frei gesprochen wird
  freeFwd: 320,
  trackThreshold: 0.4,    // Mindestguete fuer eine Positionsaktualisierung
  jumpThreshold: 0.6,     // Mindestguete fuer weite Spruenge
  maxForwardJump: 60,     // groessere Spruenge brauchen jumpThreshold
  backConfirm: 3,         // so viele Runden muss ein Ruecksprung bestaetigt sein
  backThreshold: 0.55,
  freewheelAfterMs: 2500, // ohne Treffer gilt: freies Sprechen
  globalSearchAfterMs: 5000,  // so lange ohne Treffer: im ganzen Skript suchen
  globalSearchEveryMs: 2500,  // Mindestabstand zwischen zwei globalen Suchen
  globalThreshold: 0.52,      // Mindestguete fuer einen Treffer aus der Ferne
  silenceAfterMs: 5000,       // so lange kein einziges Wort: es kommt kein Ton an
  distancePenalty: 0.0002,    // bei Gleichstand gewinnt die naeherliegende Stelle
  usePhonetics: true,     // lautaehnliche Woerter als Treffer werten
  stopwordWeight: 0.45,
  gapPenalty: 0.45,
  mismatchPenalty: 0.35,
};

// Aehnlichkeit zweier Woerter: exakt, stammgleich, editierdistanznah oder
// zumindest gleich klingend. Der letzte Fall ist der wichtigste, denn die
// Erkennung verhoert sich fast immer lautaehnlich.
export function wordSim(a, b, lang = 'de', usePhonetics = true) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const sa = stem(a), sb = stem(b);
  if (sa === sb && sa.length >= 3) return 0.92;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) <= Math.max(3, Math.min(la, lb))) {
    const d = levenshtein(a, b);
    const ratio = 1 - d / Math.max(la, lb);
    if (ratio >= 0.75) return ratio * 0.85;
  }
  // Zusammengesetzte Woerter: "kundenzufriedenheit" vs "zufriedenheit"
  if (la >= 6 && lb >= 6 && (a.includes(b) || b.includes(a))) return 0.7;
  // Gleicher Klang, andere Schreibweise: "quartal" / "kartell".
  if (!usePhonetics) return 0;
  const pa = phoneticCode(a, lang);
  if (pa && pa.length >= 3 && pa === phoneticCode(b, lang)) return 0.72;
  return 0;
}

export function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}

// Lokales Alignment der Probe gegen tokens[from..to).
// Liefert { score (0..1), end (Tokenindex hinter dem Treffer) }.
// `bias` ({ ref, penalty }) laesst bei aehnlich guten Treffern den waehlen,
// der naeher an der aktuellen Position liegt.
export function alignProbe(probe, weights, tokens, from, to, cfg, bias = null, lang = 'de') {
  const m = probe.length;
  const n = Math.max(0, to - from);
  if (!m || !n) return { score: 0, end: -1 };

  let maxWeight = 0;
  for (let i = 0; i < m; i++) maxWeight += weights[i];
  if (maxWeight <= 0) return { score: 0, end: -1 };

  let prev = new Float32Array(n + 1);
  let cur = new Float32Array(n + 1);
  let best = 0;
  let bestAdjusted = 0;
  let bestJ = -1;

  for (let i = 1; i <= m; i++) {
    const pw = probe[i - 1];
    const w = weights[i - 1];
    cur[0] = 0;
    for (let j = 1; j <= n; j++) {
      const sim = wordSim(pw, tokens[from + j - 1].w, lang, cfg.usePhonetics !== false);
      const diag = prev[j - 1] + (sim > 0 ? sim * w : -cfg.mismatchPenalty * w);
      const up = prev[j] - cfg.gapPenalty * w;        // Wort gehoert, aber nicht im Skript
      const left = cur[j - 1] - cfg.gapPenalty * 0.6; // Skriptwort ausgelassen
      let v = Math.max(0, diag, up, left);
      cur[j] = v;
      // Nur Treffer, die am Ende der Probe enden, bestimmen die Position.
      if (i === m) {
        const adjusted = bias
          ? v - bias.penalty * maxWeight * Math.abs(from + j - bias.ref)
          : v;
        if (adjusted > bestAdjusted) { bestAdjusted = adjusted; best = v; bestJ = j; }
      }
    }
    const tmp = prev; prev = cur; cur = tmp;
  }

  if (bestJ < 0) return { score: 0, end: -1 };
  return { score: Math.min(1, best / maxWeight), end: from + bestJ };
}

export class Aligner {
  constructor(script, config = {}) {
    this.cfg = { ...DEFAULTS, ...config };
    this.setScript(script);
  }

  setScript(script) {
    this.script = script;
    this.tokens = script.tokens;
    this.lang = script.lang || 'de';
    this.position = 0;
    this.confidence = 0;
    this.state = 'idle';        // idle | tracking | freewheel
    this.heard = [];            // rollierender Puffer normalisierter Woerter
    this.heardTotal = 0;
    this.lastMatchAt = 0;
    this.startedAt = 0;
    this.lastWordAt = 0;
    this.lastGlobalSearchAt = 0;
    this.backCandidates = [];
    this.lastProbeKey = '';
  }

  reset() {
    this.position = 0;
    this.confidence = 0;
    this.state = 'idle';
    this.heard = [];
    this.backCandidates = [];
    this.lastMatchAt = 0;
    this.startedAt = 0;
    this.lastWordAt = 0;
    this.lastGlobalSearchAt = 0;
  }

  // Beginn des Zuhoerens. Ohne diesen Zeitpunkt koennte nie erkannt werden,
  // dass von Anfang an kein einziger Treffer zustande kam.
  begin(now = Date.now()) {
    this.startedAt = now;
    this.lastWordAt = 0;
    this.lastGlobalSearchAt = now;
  }

  // Kommt ueberhaupt Sprache an? Wenn nicht, liegt es am Mikrofon und nicht
  // am Abgleich - die Oberflaeche soll das unterscheiden koennen.
  isSilent(now = Date.now()) {
    const since = this.lastWordAt || this.startedAt;
    return Boolean(since && now - since > this.cfg.silenceAfterMs);
  }

  // Woerter aus der Erkennung uebernehmen. `replaceTail` ersetzt die Woerter
  // der noch laufenden Aeusserung (Vosk liefert Teilergebnisse kumulativ).
  pushHeard(words, replaceTail = 0) {
    const now = Date.now();
    if (!this.startedAt) this.startedAt = now;
    if (words.length) this.lastWordAt = now;
    if (replaceTail > 0) this.heard.splice(this.heard.length - replaceTail, replaceTail);
    for (const w of words) if (w) this.heard.push(w);
    this.heardTotal += words.length;
    const maxKeep = 400;
    if (this.heard.length > maxKeep) this.heard.splice(0, this.heard.length - maxKeep);
    return this.heard.length;
  }

  setPosition(index) {
    this.position = Math.max(0, Math.min(this.tokens.length, index));
    this.confidence = 0;
    this.backCandidates = [];
    this.state = 'tracking';
    this.lastMatchAt = Date.now();
    this.lastGlobalSearchAt = this.lastMatchAt;
  }

  buildProbe(size) {
    const cfg = this.cfg;
    const n = Math.min(size, this.heard.length);
    const probe = this.heard.slice(this.heard.length - n);
    const weights = probe.map((w, i) => {
      const recency = 1 + 0.18 * i;            // spaetere Woerter zaehlen mehr
      const content = w.length <= 3 ? cfg.stopwordWeight : 1;
      return recency * content;
    });
    return { probe, weights };
  }

  // Ein Abgleichschritt. `now` ist injizierbar, damit Tests deterministisch sind.
  update(now = Date.now()) {
    const cfg = this.cfg;
    if (!this.tokens.length) return this.snapshot();
    if (this.heard.length < 2) {
      if (this.isSilent(now)) this.state = 'silent';
      return this.snapshot();
    }
    if (this.isSilent(now)) {
      this.state = 'silent';
      return this.snapshot();
    }

    const { probe, weights } = this.buildProbe(cfg.probeSize);
    const free = this.state === 'freewheel';
    const from = Math.max(0, this.position - (free ? cfg.freeBack : cfg.windowBack));
    const to = Math.min(this.tokens.length, this.position + (free ? cfg.freeFwd : cfg.windowFwd));

    const { score, end } = alignProbe(probe, weights, this.tokens, from, to, cfg, null, this.lang);
    this.confidence = score;

    if (score >= cfg.trackThreshold && end >= 0) {
      const delta = end - this.position;
      if (delta >= -2) {
        const bigJump = delta > cfg.maxForwardJump;
        if (!bigJump || score >= cfg.jumpThreshold) {
          this.position = end;
          this.state = 'tracking';
          this.lastMatchAt = now;
          this.backCandidates = [];
          return this.snapshot(true);
        }
      } else if (score >= cfg.backThreshold) {
        // Ruecksprung nur, wenn mehrere Runden hintereinander dieselbe Stelle zeigen.
        this.backCandidates.push(end);
        if (this.backCandidates.length > cfg.backConfirm) this.backCandidates.shift();
        if (this.backCandidates.length >= cfg.backConfirm) {
          const spread = Math.max(...this.backCandidates) - Math.min(...this.backCandidates);
          if (spread <= 8) {
            this.position = end;
            this.state = 'tracking';
            this.lastMatchAt = now;
            this.backCandidates = [];
            return this.snapshot(true);
          }
        }
        return this.snapshot();
      }
      // Treffer, aber nicht stark genug: Position haelt, Zustand bleibt aktiv.
      this.lastMatchAt = now;
      this.state = 'tracking';
      return this.snapshot();
    }

    // Auch wenn es noch nie einen Treffer gab, muss der Zustand ehrlich sein.
    const since = this.lastMatchAt || this.startedAt;
    if (since && now - since > cfg.freewheelAfterMs) {
      this.state = 'freewheel';
    }

    // Nach laengerer Suche im Nahbereich einmal das ganze Skript durchsehen -
    // sonst findet die Position nie zurueck, wenn weit entfernt eingestiegen wird.
    if (since && now - since > cfg.globalSearchAfterMs &&
        now - this.lastGlobalSearchAt > cfg.globalSearchEveryMs &&
        this.heard.length >= 4) {
      this.lastGlobalSearchAt = now;
      const found = this.searchGlobally(now, cfg.globalThreshold);
      if (found) return found;
    }
    return this.snapshot();
  }

  // Sucht die beste Stelle im gesamten Skript. Bei aehnlich guten Treffern
  // gewinnt der naeherliegende, damit wiederkehrende Formulierungen die
  // Position nicht quer durchs Skript werfen.
  searchGlobally(now, threshold) {
    const cfg = this.cfg;
    const { probe, weights } = this.buildProbe(Math.max(cfg.probeSize, 10));
    if (probe.length < 3) return null;

    const bias = { ref: this.position, penalty: cfg.distancePenalty };
    let best = { score: 0, end: -1, adjusted: 0 };
    const chunk = 400;
    for (let from = 0; from < this.tokens.length; from += chunk) {
      const to = Math.min(this.tokens.length, from + chunk + 40);
      const hit = alignProbe(probe, weights, this.tokens, from, to, cfg, bias, this.lang);
      if (hit.end >= 0) {
        const adjusted = hit.score - cfg.distancePenalty * Math.abs(hit.end - this.position);
        if (adjusted > best.adjusted) best = { score: hit.score, end: hit.end, adjusted };
      }
      if (to >= this.tokens.length) break;
    }

    if (best.end < 0 || best.score < threshold) return null;
    this.position = best.end;
    this.confidence = best.score;
    this.state = 'tracking';
    this.lastMatchAt = now;
    this.backCandidates = [];
    return this.snapshot(true);
  }

  // Globale Suche ueber das gesamte Skript (Knopf "Position suchen").
  resync(now = Date.now()) {
    this.lastGlobalSearchAt = now;
    return this.searchGlobally(now, this.cfg.trackThreshold) || this.snapshot();
  }

  snapshot(moved = false) {
    return {
      position: this.position,
      confidence: this.confidence,
      state: this.state,
      moved,
      progress: this.tokens.length ? this.position / this.tokens.length : 0,
    };
  }
}
