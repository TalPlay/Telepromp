// Verfolgt die ==wichtigen== Stellen: gesagt, ausgelassen oder nachgeholt.
//
// Eine Markierung gilt als gesagt, wenn genug ihrer Kernwoerter in der
// juengeren Erkennung auftauchen - egal in welcher Formulierung. Sie gilt als
// ausgelassen, sobald die Leseposition den Absatz verlassen hat, in dem sie
// steht. Erinnerungen bleiben stehen, bis der Punkt nachgeholt oder
// weggewischt wurde.

import { wordSim } from './matcher.js';

export const MARK_DEFAULTS = {
  // Bei mäßiger Erkennung käme sonst ständig falscher Alarm: Lieber eine
  // Erinnerung zu wenig als eine, die während des Vortrags grundlos blinkt.
  coverage: 0.45,         // Anteil der Kernwoerter, der reicht
  simThreshold: 0.7,      // ab wann ein gehoertes Wort als Treffer zaehlt
  heardWindow: 140,       // wie weit zurueck gehoerte Woerter zaehlen
  graceTokens: 6,         // Puffer hinter dem Absatzende
};

export class MarkTracker {
  constructor(script, config = {}) {
    this.cfg = { ...MARK_DEFAULTS, ...config };
    this.setScript(script);
  }

  setScript(script) {
    this.script = script;
    this.lang = script.lang || 'de';
    this.marks = (script.marks || []).map((m) => ({
      id: m.id,
      text: m.text,
      tokenStart: m.tokenStart,
      tokenEnd: m.tokenEnd,
      block: m.block,
      keyTokens: m.keyTokens,
      keyWords: m.keyTokens.map((i) => script.tokens[i].w),
      status: 'pending',    // pending | said | missed | dismissed
      missedAt: 0,
    }));
  }

  reset() {
    for (const m of this.marks) { m.status = 'pending'; m.missedAt = 0; }
  }

  dismiss(id) {
    const m = this.marks.find((x) => x.id === id);
    if (m) m.status = 'dismissed';
  }

  coverageOf(mark, heardSet, heardList) {
    if (!mark.keyWords.length) return 1;
    let hit = 0;
    for (const kw of mark.keyWords) {
      if (heardSet.has(kw)) { hit++; continue; }
      let found = false;
      for (const hw of heardList) {
        if (wordSim(kw, hw, this.lang) >= this.cfg.simThreshold) { found = true; break; }
      }
      if (found) hit++;
    }
    return hit / mark.keyWords.length;
  }

  // position: aktuelle Leseposition, heard: rollierender Wortpuffer des Aligners.
  update(position, heard, now = Date.now()) {
    const cfg = this.cfg;
    const heardList = heard.slice(Math.max(0, heard.length - cfg.heardWindow));
    const heardSet = new Set(heardList);
    const changed = { newlyMissed: [], resolved: [] };

    for (const mark of this.marks) {
      if (mark.status === 'dismissed') continue;

      const blockEnd = this.script.blocks[mark.block]?.tokenEnd ?? mark.tokenEnd;
      const reached = position >= mark.tokenStart;
      const passed = position >= blockEnd + cfg.graceTokens;

      if (!reached && mark.status === 'pending') continue;

      const cov = this.coverageOf(mark, heardSet, heardList);
      if (cov >= cfg.coverage) {
        if (mark.status === 'missed') changed.resolved.push(mark.id);
        if (mark.status !== 'said') mark.status = 'said';
        continue;
      }

      if (passed && mark.status === 'pending') {
        mark.status = 'missed';
        mark.missedAt = now;
        changed.newlyMissed.push(mark.id);
      }
    }

    return {
      ...changed,
      missed: this.marks.filter((m) => m.status === 'missed'),
      statuses: Object.fromEntries(this.marks.map((m) => [m.id, m.status])),
    };
  }
}
