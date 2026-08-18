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

export const DEFAULTS = {
  probeSize: 7,           // Woerter im Vergleichsfenster
  windowBack: 120,        // Suchbereich hinter der Position (erlaubt Rücksprünge)
  windowFwd: 160,         // Suchbereich vor der Position
  freeBack: 250,          // erweiterter Bereich, wenn gerade frei gesprochen wird
  freeFwd: 320,
  trackThreshold: 0.5,    // Mindestguete fuer eine Positionsaktualisierung
  jumpThreshold: 0.68,    // Mindestguete fuer weite Spruenge
  maxForwardJump: 60,     // groessere Spruenge brauchen jumpThreshold
  backConfirm: 3,         // so viele Runden muss ein Ruecksprung bestaetigt sein
  backThreshold: 0.62,
  freewheelAfterMs: 2500, // ohne Treffer gilt: freies Sprechen
  stopwordWeight: 0.45,
  gapPenalty: 0.45,
  mismatchPenalty: 0.35,
};

// Aehnlichkeit zweier Woerter: exakt, stammgleich oder editierdistanznah.
export function wordSim(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const sa = stem(a), sb = stem(b);
  if (sa === sb && sa.length >= 3) return 0.92;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > Math.max(3, Math.min(la, lb))) return 0;
  const d = levenshtein(a, b);
  const ratio = 1 - d / Math.max(la, lb);
  if (ratio >= 0.75) return ratio * 0.85;
  // Zusammengesetzte Woerter: "kundenzufriedenheit" vs "zufriedenheit"
  if (la >= 6 && lb >= 6 && (a.includes(b) || b.includes(a))) return 0.7;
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
export function alignProbe(probe, weights, tokens, from, to, cfg) {
  const m = probe.length;
  const n = Math.max(0, to - from);
  if (!m || !n) return { score: 0, end: -1 };

  let maxWeight = 0;
  for (let i = 0; i < m; i++) maxWeight += weights[i];
  if (maxWeight <= 0) return { score: 0, end: -1 };

  let prev = new Float32Array(n + 1);
  let cur = new Float32Array(n + 1);
  let best = 0;
  let bestJ = -1;

  for (let i = 1; i <= m; i++) {
    const pw = probe[i - 1];
    const w = weights[i - 1];
    cur[0] = 0;
    for (let j = 1; j <= n; j++) {
      const sim = wordSim(pw, tokens[from + j - 1].w);
      const diag = prev[j - 1] + (sim > 0 ? sim * w : -cfg.mismatchPenalty * w);
      const up = prev[j] - cfg.gapPenalty * w;        // Wort gehoert, aber nicht im Skript
      const left = cur[j - 1] - cfg.gapPenalty * 0.6; // Skriptwort ausgelassen
      let v = Math.max(0, diag, up, left);
      cur[j] = v;
      // Nur Treffer, die am Ende der Probe enden, bestimmen die Position.
      if (i === m && v > best) { best = v; bestJ = j; }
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
    this.position = 0;
    this.confidence = 0;
    this.state = 'idle';        // idle | tracking | freewheel
    this.heard = [];            // rollierender Puffer normalisierter Woerter
    this.heardTotal = 0;
    this.lastMatchAt = 0;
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
  }

  // Woerter aus der Erkennung uebernehmen. `replaceTail` ersetzt die Woerter
  // der noch laufenden Aeusserung (Vosk liefert Teilergebnisse kumulativ).
  pushHeard(words, replaceTail = 0) {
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
    if (!this.tokens.length || this.heard.length < 2) return this.snapshot();

    const { probe, weights } = this.buildProbe(cfg.probeSize);
    const free = this.state === 'freewheel';
    const from = Math.max(0, this.position - (free ? cfg.freeBack : cfg.windowBack));
    const to = Math.min(this.tokens.length, this.position + (free ? cfg.freeFwd : cfg.windowFwd));

    const { score, end } = alignProbe(probe, weights, this.tokens, from, to, cfg);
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

    if (this.lastMatchAt && now - this.lastMatchAt > cfg.freewheelAfterMs) {
      this.state = 'freewheel';
    }
    return this.snapshot();
  }

  // Globale Suche ueber das gesamte Skript (Knopf "Position suchen").
  resync(now = Date.now()) {
    const cfg = this.cfg;
    const { probe, weights } = this.buildProbe(Math.max(cfg.probeSize, 12));
    if (probe.length < 3) return this.snapshot();
    const { score, end } = alignProbe(probe, weights, this.tokens, 0, this.tokens.length, cfg);
    if (score >= cfg.trackThreshold && end >= 0) {
      this.position = end;
      this.confidence = score;
      this.state = 'tracking';
      this.lastMatchAt = now;
      this.backCandidates = [];
      return this.snapshot(true);
    }
    return this.snapshot();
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
