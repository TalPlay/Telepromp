// Darstellung des Skripts und das Mitlaufen der Leseposition.

export class Prompter {
  constructor(scroller, doc, { onUserScroll, onSeek } = {}) {
    this.scroller = scroller;
    this.doc = doc;
    this.onUserScroll = onUserScroll || (() => {});
    this.onSeek = onSeek || (() => {});
    this.script = null;
    this.wordEls = [];        // sortiert nach tokenStart
    this.markEls = new Map(); // markId -> [Elemente]
    this.position = 0;
    this.follow = true;
    this.readLine = 0.38;
    this.targetScroll = 0;
    this.animating = false;
    this.expectedScroll = 0;   // was wir selbst gesetzt haben
    this.drifting = false;      // Ansicht läuft ohne Erkennung weiter
    this.driftLimit = 0;        // so weit darf sie der Position vorauslaufen
    this.driftExhausted = false; // Limit erreicht: erst nach einem Treffer wieder
    this._bindScroll();
  }

  _bindScroll() {
    // Eigenes Scrollen des Nutzers schaltet das Mitlaufen ab und stoppt eine
    // laufende Animation sofort - sonst zieht sie gegen den Finger.
    const stop = () => {
      this.animating = false;
      this.drifting = false;
      if (this.follow) {
        this.follow = false;
        this.onUserScroll();
      }
    };
    this.scroller.addEventListener('wheel', stop, { passive: true });
    this.scroller.addEventListener('touchmove', stop, { passive: true });
    this.scroller.addEventListener('pointerdown', () => { this.animating = false; });

    // Alles, was sonst noch scrollt - Scrollbalken, Tastatur, Trackpad-Nachlauf:
    // Weicht die Position von der zuletzt selbst gesetzten ab, war es der Nutzer.
    this.scroller.addEventListener('scroll', () => {
      if (Math.abs(this.scroller.scrollTop - this.expectedScroll) > 6) stop();
    }, { passive: true });

    // Tippen auf ein Wort setzt die Position - aber nur, wenn nicht gewischt wurde.
    let downX = 0, downY = 0, downT = 0;
    this.scroller.addEventListener('pointerdown', (e) => {
      downX = e.clientX; downY = e.clientY; downT = Date.now();
    });
    this.scroller.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 10 || Date.now() - downT > 700) return;
      const el = e.target.closest('.w');
      if (!el) return;
      const start = Number(el.dataset.ts);
      const count = Number(el.dataset.tc) || 0;
      this.onSeek(start + count);
    });
  }

  render(script) {
    this.script = script;
    this.wordEls = [];
    this.markEls = new Map();
    const frag = document.createDocumentFragment();

    for (const block of script.blocks) {
      let el;
      if (block.type === 'note') {
        el = document.createElement('p');
        el.className = 'note';
        el.textContent = block.words[0]?.text || '';
        frag.appendChild(el);
        continue;
      }
      if (block.type === 'heading') {
        el = document.createElement(block.level >= 3 ? 'h4' : block.level === 2 ? 'h3' : 'h2');
      } else {
        el = document.createElement('p');
      }

      let markWrap = null;
      let markId = null;
      for (const word of block.words) {
        if (word.mark !== markId) {
          markId = word.mark;
          markWrap = null;
          if (markId !== null) {
            markWrap = document.createElement('span');
            markWrap.className = 'mark';
            markWrap.dataset.mark = String(markId);
            el.appendChild(markWrap);
            if (!this.markEls.has(markId)) this.markEls.set(markId, []);
            this.markEls.get(markId).push(markWrap);
          }
        }
        const parent = markWrap || el;
        if (word.space) {
          parent.appendChild(document.createTextNode(word.text));
          continue;
        }
        const span = document.createElement('span');
        span.className = 'w' + (word.bold ? ' b' : '');
        span.dataset.ts = String(word.tokenStart);
        span.dataset.tc = String(word.tokenCount);
        span.textContent = word.text;
        parent.appendChild(span);
        this.wordEls.push(span);
      }
      frag.appendChild(el);
    }

    this.doc.replaceChildren(frag);
    this.position = 0;
    this.applyPosition(0, { instant: true });
  }

  setReadLine(ratio) {
    this.readLine = ratio;
    document.documentElement.style.setProperty('--readline', `${(ratio * 100).toFixed(1)}%`);
  }

  setFollow(on) {
    this.follow = on;
    if (on) this.applyPosition(this.position, { instant: false });
  }

  // Element, das das Token an `index` enthaelt (oder das naechstliegende davor).
  wordElementAt(index) {
    let lo = 0, hi = this.wordEls.length - 1, best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const el = this.wordEls[mid];
      const start = Number(el.dataset.ts);
      if (start <= index) { best = el; lo = mid + 1; } else { hi = mid - 1; }
    }
    return best;
  }

  applyPosition(index, { instant = false } = {}) {
    this.position = index;
    // Woerter faerben: gesprochen / aktuell / kommend.
    for (const el of this.wordEls) {
      const start = Number(el.dataset.ts);
      const count = Number(el.dataset.tc) || 0;
      const end = start + count;
      const isCurrent = count > 0 && start < index && end >= index;
      const isSpoken = end <= index && !isCurrent;
      el.classList.toggle('spoken', isSpoken);
      el.classList.toggle('current', isCurrent);
      el.classList.toggle('upcoming', !isSpoken && !isCurrent);
    }
    this.scrollToPosition(index, instant);
  }

  // Nur den veraenderten Bereich neu einfaerben (guenstiger bei langen Skripten).
  updatePosition(index, { instant = false } = {}) {
    if (index === this.position) return;
    const from = Math.min(index, this.position);
    const to = Math.max(index, this.position);
    for (const el of this.wordEls) {
      const start = Number(el.dataset.ts);
      const count = Number(el.dataset.tc) || 0;
      const end = start + count;
      if (end < from - 2 || start > to + 2) continue;
      const isCurrent = count > 0 && start < index && end >= index;
      const isSpoken = end <= index && !isCurrent;
      el.classList.toggle('spoken', isSpoken);
      el.classList.toggle('current', isCurrent);
      el.classList.toggle('upcoming', !isSpoken && !isCurrent);
    }
    this.position = index;
    this.scrollToPosition(index, instant);
  }

  scrollToPosition(index, instant = false) {
    if (!this.follow) return;
    this.drifting = false;
    this.driftExhausted = false;
    const el = this.wordElementAt(index);
    if (!el) return;
    const view = this.scroller.clientHeight;
    const target = el.offsetTop - view * this.readLine + el.offsetHeight / 2;
    this.targetScroll = Math.max(0, Math.min(target, this.scroller.scrollHeight - view));
    if (instant) {
      this.scroller.scrollTop = this.targetScroll;
      this.expectedScroll = this.scroller.scrollTop;
      return;
    }
    this._animate();
  }

  // Weiches Nachziehen: wirkt ruhiger als sprunghaftes Scrollen bei jedem Wort.
  _animate() {
    if (this.animating) return;
    this.animating = true;
    const step = () => {
      // Greift der Nutzer ein, hört die Animation sofort auf.
      if (!this.animating || !this.follow) {
        this.animating = false;
        return;
      }
      const current = this.scroller.scrollTop;
      const diff = this.targetScroll - current;
      if (Math.abs(diff) < 0.6) {
        this.scroller.scrollTop = this.targetScroll;
        this.expectedScroll = this.scroller.scrollTop;
        this.animating = false;
        return;
      }
      this.scroller.scrollTop = current + diff * 0.18;
      this.expectedScroll = this.scroller.scrollTop;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Läuft die Erkennung ins Leere, kriecht die Ansicht mit dem geschätzten
  // Sprechtempo weiter - sonst sähe man nicht, wie der Text weitergeht. Die
  // Leseposition bleibt dabei stehen; sie wird nur von der Erkennung gesetzt.
  startDrift(wordsPerMinute) {
    if (this.drifting || this.driftExhausted || !this.follow || !this.script) return;
    const tokenCount = this.script.tokens.length;
    if (!tokenCount) return;

    const pixelsPerToken = this.doc.scrollHeight / tokenCount;
    const pixelsPerSecond = Math.max(4, (wordsPerMinute / 60) * pixelsPerToken);
    // Nur eine halbe Bildschirmhöhe vorauslaufen: Wer nebenher viel frei
    // erklärt, würde sonst weit von der Stelle wegkommen, an der er steht.
    this.driftLimit = this.scroller.scrollTop + this.scroller.clientHeight * 0.5;
    this.drifting = true;

    let last = performance.now();
    const step = (now) => {
      if (!this.drifting || !this.follow) { this.drifting = false; return; }
      const dt = (now - last) / 1000;
      last = now;
      const next = this.scroller.scrollTop + pixelsPerSecond * dt;
      const maxScroll = this.scroller.scrollHeight - this.scroller.clientHeight;
      if (next >= this.driftLimit || next >= maxScroll) {
        this.scroller.scrollTop = Math.min(this.driftLimit, maxScroll);
        this.expectedScroll = this.scroller.scrollTop;
        this.drifting = false;
        // Nicht sofort neu anlaufen lassen - sonst kröche die Ansicht in
        // Etappen unbegrenzt weiter. Erst ein echter Treffer gibt sie frei.
        this.driftExhausted = true;
        return;
      }
      this.scroller.scrollTop = next;
      this.expectedScroll = next;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  stopDrift() {
    this.drifting = false;
  }

  // Nach eigenem Scrollen oder einem Sprung ist der Vorlauf wieder frei.
  resetDrift() {
    this.drifting = false;
    this.driftExhausted = false;
  }

  // Welches Wort steht gerade auf Höhe der Lesezeile? Das ist die Stelle, die
  // der Nutzer meint, wenn er von Hand dorthin gescrollt hat.
  positionAtReadLine() {
    if (!this.wordEls.length) return 0;
    const y = this.scroller.scrollTop + this.scroller.clientHeight * this.readLine;
    let lo = 0, hi = this.wordEls.length - 1, best = this.wordEls[0];
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const el = this.wordEls[mid];
      if (el.offsetTop <= y) { best = el; lo = mid + 1; } else { hi = mid - 1; }
    }
    return Number(best.dataset.ts) + (Number(best.dataset.tc) || 0);
  }

  setMarkStatuses(statuses) {
    for (const [id, els] of this.markEls) {
      const status = statuses[id] || 'pending';
      for (const el of els) {
        el.classList.toggle('said', status === 'said' || status === 'dismissed');
        el.classList.toggle('missed', status === 'missed');
      }
    }
  }

  scrollMarkIntoView(markId) {
    const els = this.markEls.get(markId);
    if (!els || !els.length) return;
    const el = els[0];
    this.follow = false;
    this.animating = false;
    const target = Math.max(0, el.offsetTop - this.scroller.clientHeight * this.readLine);
    this.scroller.scrollTop = target;
    this.expectedScroll = target;
  }

  currentChapterIndex() {
    if (!this.script) return -1;
    let idx = -1;
    this.script.chapters.forEach((c, i) => { if (c.tokenStart <= this.position) idx = i; });
    return idx;
  }
}
