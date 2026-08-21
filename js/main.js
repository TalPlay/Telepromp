// Verdrahtung: Bibliothek, Editor, Prompter, Spracherkennung.

import { parseScript, estimateDuration } from './parser.js';
import { Aligner } from './matcher.js';
import { MarkTracker } from './reminders.js';
import { Prompter } from './prompter.js';
import { SpeechEngine } from './asr.js';
import { MODELS, isModelCached, formatBytes, storageStatus, requestPersistentStorage } from './models.js';
import * as store from './storage.js';
import { languageMismatch } from './language.js';
import { appendDictation, commandHints, commandList, closeOpenMarkers } from './dictation.js';
import { DEMO_SCRIPT } from './demo.js';

const $ = (id) => document.getElementById(id);

// Bei jedem Deploy hochzählen: So ist in der App ablesbar, welcher Stand
// tatsächlich läuft - sonst rätselt man bei Rückmeldungen über alte Fassungen.
export const APP_VERSION = '2026-08-19.5';

const app = {
  settings: store.loadSettings(),
  scripts: [],
  current: null,      // gespeicherter Datensatz
  parsed: null,
  aligner: null,
  marks: null,
  prompter: null,
  engine: null,
  ticking: null,
  timer: { running: false, startedAt: 0, elapsed: 0, spokenAtStart: 0 },
  wpmSamples: [],
};

/* ---------------- Bibliothek ---------------- */

async function refreshScriptList() {
  app.scripts = await store.listScripts();
  const list = $('script-list');
  list.replaceChildren();
  if (!app.scripts.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Noch kein Skript – lege eines an.';
    list.appendChild(li);
    return;
  }
  for (const s of app.scripts) {
    const li = document.createElement('li');
    li.dataset.id = s.id;
    if (app.current && s.id === app.current.id) li.classList.add('active');
    const words = countWords(s.source, s.lang);
    const mins = Math.round(estimateDuration(words, app.settings.wpm) / 60);
    li.innerHTML = `<div class="s-title"></div><div class="s-meta"></div>`;
    li.querySelector('.s-title').textContent = s.title;
    li.querySelector('.s-meta').textContent =
      `${words} Wörter · ca. ${mins} min · ${s.lang.toUpperCase()} · ${new Date(s.updatedAt).toLocaleDateString('de-DE')}`;
    li.addEventListener('click', () => openScript(s.id));
    list.appendChild(li);
  }
}

function countWords(source, lang) {
  if (!source) return 0;
  return parseScript(source, lang || 'de').tokens.length;
}

async function openScript(id) {
  const rec = await store.getScript(id);
  if (!rec) return;
  app.current = rec;
  $('script-title').value = rec.title;
  $('script-lang').value = rec.lang;
  $('script-source').value = rec.source;
  app.settings.lastScriptId = id;
  store.saveSettings(app.settings);
  updateEditorStats();
  refreshScriptList();
}

function newScript() {
  app.current = null;
  $('script-title').value = '';
  $('script-source').value = '';
  $('script-title').focus();
  updateEditorStats();
  refreshScriptList();
}

async function saveCurrent({ silent = false } = {}) {
  const title = $('script-title').value.trim() || 'Ohne Titel';
  const source = $('script-source').value;
  const lang = $('script-lang').value;
  if (!source.trim() && !app.current) return null;
  const rec = await store.saveScript({ ...(app.current || {}), title, source, lang });
  app.current = rec;
  app.settings.lastScriptId = rec.id;
  store.saveSettings(app.settings);
  await refreshScriptList();
  if (!silent) toast('Gespeichert');
  return rec;
}

const LANG_LABEL = { de: 'Deutsch', en: 'English' };

// Prüft, ob die eingestellte Sprache zum eingefügten Text passt. Ein deutsches
// Modell macht aus englischer Rede Kauderwelsch - der Prompter bliebe stehen.
function checkLanguage() {
  const hint = $('lang-hint');
  const source = $('script-source').value;
  const configured = $('script-lang').value;
  const other = languageMismatch(source, configured);

  if (!other || app.langDismissed === source.length) {
    hint.hidden = true;
    return;
  }
  $('lang-hint-text').textContent =
    `Der Text sieht nach ${LANG_LABEL[other]} aus, eingestellt ist ${LANG_LABEL[configured]}. `
    + 'Mit der falschen Sprache erkennt der Prompter kein Wort.';
  $('lang-hint-fix').textContent = `Auf ${LANG_LABEL[other]} umstellen`;
  $('lang-hint-fix').onclick = () => {
    $('script-lang').value = other;
    hint.hidden = true;
    updateEditorStats();
    saveCurrent({ silent: true });
    toast(`Sprache: ${LANG_LABEL[other]}`);
  };
  $('lang-hint-dismiss').onclick = () => {
    app.langDismissed = source.length;
    hint.hidden = true;
  };
  hint.hidden = false;
}

function updateEditorStats() {
  const source = $('script-source').value;
  const lang = $('script-lang').value;
  const parsed = parseScript(source, lang);
  const secs = estimateDuration(parsed.tokens.length, app.settings.wpm);
  const mins = Math.floor(secs / 60);
  checkLanguage();
  $('editor-stats').textContent = parsed.tokens.length
    ? `${parsed.tokens.length} Wörter · ${parsed.marks.length} wichtige Stellen · ${parsed.chapters.length} Kapitel · ca. ${mins}:${String(Math.round(secs % 60)).padStart(2, '0')} min`
    : 'Noch kein Text.';
}

// Auswahl im Editor mit Zeichen umschließen bzw. Zeile mit Präfix versehen.
function wrapSelection(before, after) {
  const ta = $('script-source');
  const { selectionStart: s, selectionEnd: e, value } = ta;
  const sel = value.slice(s, e) || 'Text';
  ta.value = value.slice(0, s) + before + sel + after + value.slice(e);
  ta.focus();
  ta.setSelectionRange(s + before.length, s + before.length + sel.length);
  updateEditorStats();
  scheduleAutosave();
}

function prefixLine(prefix) {
  const ta = $('script-source');
  const { selectionStart: s, value } = ta;
  const lineStart = value.lastIndexOf('\n', s - 1) + 1;
  ta.value = value.slice(0, lineStart) + prefix + value.slice(lineStart);
  ta.focus();
  ta.setSelectionRange(s + prefix.length, s + prefix.length);
  updateEditorStats();
  scheduleAutosave();
}

let autosaveTimer = null;
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => saveCurrent({ silent: true }), 1200);
}

/* ---------------- Diktat ---------------- */

// Das Skript lässt sich auch einsprechen. Das ist nicht nur bequem: Man hört
// beim Formulieren, wie der Text später klingt.
async function toggleDictation() {
  if (app.dictating) {
    stopDictation();
    return;
  }
  const lang = $('script-lang').value;
  try {
    ensureEngine();
    if (!app.engine.ready || app.engine.modelLang !== lang) {
      showOverlay(`Sprachmodell ${MODELS[lang].label} wird geladen`,
        'Einmalig ca. ' + formatBytes(MODELS[lang].size) + ' – danach offline verfügbar.');
      await app.engine.loadModel(lang, ({ loaded, total, fromCache }) => {
        setOverlayProgress(total ? loaded / total : 0, fromCache);
      });
      setOverlayText('Modell wird entpackt …');
    }
    app.dictating = true;
    await app.engine.start(app.settings.micDeviceId || null);
    // Ohne Sprechpause würde Vosk die Äußerung nie abschließen; nach rund
    // zwanzig Wörtern wird deshalb ein Zwischenstand übernommen.
    app.engine.autoFlushWords = 20;
    await keepScreenAwake();
    hideOverlay();
    $('btn-dictate').textContent = '■ Diktat beenden';
    $('btn-dictate').classList.add('btn-primary');
    $('dictate-status').textContent = 'Befehle: ' + commandHints(lang).join(', ');
    $('dictate-status').title = commandList(lang).join('\n');
    $('dictate-preview').textContent = '';
    $('dictate-bar').hidden = false;
  } catch (err) {
    app.dictating = false;
    hideOverlay();
    console.error(err);
    const msg = String((err && err.message) || err);
    toast(/Permission|NotAllowed/i.test(msg) ? 'Mikrofonzugriff wurde abgelehnt' : 'Diktat nicht möglich: ' + msg);
  }
}

async function stopDictation() {
  releaseScreenLock();
  // Erst den angefangenen Satz sichern, dann abschalten.
  if (app.engine && app.engine.running) {
    await app.engine.flushFinal();
    app.engine.autoFlushWords = 0;
    app.engine.stop();
  }
  app.dictating = false;

  // Eine vergessene Markierung würde den Rest des Skripts einfärben.
  const ta = $('script-source');
  const closed = closeOpenMarkers(ta.value);
  if (closed !== ta.value) {
    ta.value = closed;
    updateEditorStats();
    toast('Offene Markierung wurde geschlossen');
  }

  $('btn-dictate').textContent = '🎙 Diktieren';
  $('btn-dictate').classList.remove('btn-primary');
  $('dictate-bar').hidden = true;
  saveCurrent({ silent: true });
}

function handleDictation(kind, rawText) {
  if (kind === 'partial') {
    $('dictate-preview').textContent = rawText || '';
    return;
  }
  if (!rawText || !rawText.trim()) return;
  const ta = $('script-source');
  const bereinigt = rawText.replace(/\[unk\]/g, '').replace(/\s+/g, ' ').trim();
  if (!bereinigt) return;
  ta.value = appendDictation(ta.value, bereinigt, $('script-lang').value);
  ta.scrollTop = ta.scrollHeight;
  $('dictate-preview').textContent = '';
  updateEditorStats();
  scheduleAutosave();
}

/* ---------------- Vortrag ---------------- */

async function startPresentation() {
  if (app.dictating) await stopDictation();
  const rec = await saveCurrent({ silent: true });
  const source = rec ? rec.source : $('script-source').value;
  const lang = rec ? rec.lang : $('script-lang').value;
  if (!source.trim()) { toast('Kein Text im Skript'); return; }

  app.parsed = parseScript(source, lang);
  app.aligner = new Aligner(app.parsed);
  app.marks = new MarkTracker(app.parsed);
  app.prompter.render(app.parsed);
  app.prompter.setFollow(true);
  updateFollowButton();
  renderChapters();
  renderReminders({ missed: [], resolved: [] });
  setProgress(0);
  app.timer = { running: false, startedAt: 0, elapsed: 0, spokenAtStart: 0 };
  app.wpmSamples = [];
  updateTimerLabel();

  document.body.dataset.view = 'prompter';
  updateLangButton();
  const other = languageMismatch(source, lang);
  if (other) toast(`Achtung: Text wirkt ${LANG_LABEL[other]}, Sprache steht auf ${LANG_LABEL[lang]}`);
  setPill('bereit');
  await refreshMicList();
  $('engine-info').textContent = `Erkennung: Vosk (${MODELS[lang].label}), läuft lokal auf diesem Gerät.`;

  if (!app.ticking) app.ticking = setInterval(tick, 220);
}

// Zeigt, was tatsächlich läuft: geladenes Modell, Mikrofon und Abtastrate.
function showEngineInfo() {
  const lang = app.parsed?.lang || 'de';
  const engine = app.engine;
  const d = (engine && engine.diagnostics) || null;
  const parts = [`Version ${APP_VERSION}`];
  parts.push(`Skriptsprache: ${LANG_LABEL[lang]}`);
  if (engine && engine.modelLang) {
    parts.push(`geladenes Modell: ${LANG_LABEL[engine.modelLang]}`
      + (engine.modelLang !== lang ? ' ⚠ passt nicht zum Skript' : ''));
  }
  if (d) {
    parts.push(d.vocabulary ? 'Wortschatz: nur Skriptwörter' : 'Wortschatz: frei');
    parts.push(`Mikrofon: ${d.device}`);
    parts.push(`Aufnahme: ${d.inputRate ? Math.round(d.inputRate / 1000) + ' kHz' : 'unbekannt'}`
      + ` → Erkennung: ${Math.round(d.contextRate / 1000)} kHz`);
  }
  $('engine-info').textContent = parts.join(' · ');

  if (d && d.narrowband && !app.narrowbandWarned) {
    app.narrowbandWarned = true;
    toast('Mikrofon liefert Telefonqualität – Bluetooth-Kopfhörer als Mikro vermeiden');
  }
  if (engine && engine.modelLang && engine.modelLang !== lang) {
    toast(`Achtung: Modell ${LANG_LABEL[engine.modelLang]}, Skript ${LANG_LABEL[lang]}`);
  }
}

function updateLangButton() {
  const lang = app.parsed?.lang || 'de';
  $('btn-lang').textContent = lang.toUpperCase();
  $('btn-lang').title = `Sprache: ${LANG_LABEL[lang]} – zum Umschalten tippen`;
}

// Sprachwechsel mitten im Vortrag: Skript neu einlesen (die Normalisierung von
// Zahlen und Wörtern ist sprachabhängig) und das passende Modell laden.
async function switchLanguage() {
  if (!app.parsed) return;
  const next = app.parsed.lang === 'de' ? 'en' : 'de';
  const source = app.current ? app.current.source : $('script-source').value;
  const wasListening = Boolean(app.engine && app.engine.running);
  const ratio = app.parsed.tokens.length ? app.aligner.position / app.parsed.tokens.length : 0;

  if (wasListening) app.engine.stop();

  app.parsed = parseScript(source, next);
  app.aligner = new Aligner(app.parsed);
  app.marks = new MarkTracker(app.parsed);
  app.prompter.render(app.parsed);
  app.prompter.setFollow(true);
  app.aligner.setPosition(Math.round(ratio * app.parsed.tokens.length));
  app.prompter.updatePosition(app.aligner.position, { instant: true });
  renderChapters();
  renderReminders({ missed: [], resolved: [] });
  updateLangButton();
  $('script-lang').value = next;
  await saveCurrent({ silent: true });
  showEngineInfo();

  if (wasListening) {
    await toggleListening();
  } else {
    toast(`Sprache: ${LANG_LABEL[next]}`);
  }
}

function backToLibrary() {
  stopListening();
  clearInterval(app.ticking);
  app.ticking = null;
  document.body.dataset.view = 'library';
  refreshScriptList();
}

// Wortschatz des Skripts für die Erkennung. Mehr als ein paar tausend Wörter
// bringen nichts und können das Modell überfordern.
function buildVocabulary() {
  if (app.settings.restrictVocabulary === false || !app.parsed) return null;
  const seen = new Set();
  for (const token of app.parsed.tokens) {
    if (token.w && token.w.length > 1) seen.add(token.w);
    if (seen.size >= 2000) break;
  }
  return seen.size >= 10 ? [...seen] : null;
}

function ensureEngine() {
  if (app.engine) return app.engine;
  app.engine = new SpeechEngine({
    onWords: handleWords,
    onStatus: handleEngineStatus,
    onLevel: (peak) => {
      $('level-fill').style.height = `${Math.min(100, peak * 220)}%`;
      // Pegel heißt: Es wird gesprochen - auch wenn die Erkennung nichts
      // damit anfangen kann. Genau dann soll die Ansicht weiterlaufen.
      if (peak > 0.03) app.lastLoudAt = Date.now();
    },
    onError: (err) => { console.error(err); if (!app.dictating) setPill('Fehler', 'error'); },
  });
  return app.engine;
}

async function toggleListening() {
  if (app.engine && app.engine.running) {
    stopListening();
    return;
  }
  const lang = app.parsed?.lang || 'de';
  try {
    ensureEngine();
    if (!app.engine.ready || app.engine.modelLang !== lang) {
      showOverlay(`Sprachmodell ${MODELS[lang].label} wird geladen`, 'Einmalig ca. ' + formatBytes(MODELS[lang].size) + ' – danach offline verfügbar.');
      await app.engine.loadModel(lang, ({ loaded, total, fromCache }) => {
        setOverlayProgress(total ? loaded / total : 0, fromCache);
      });
      setOverlayText('Modell wird entpackt …');
    }
    await app.engine.start(app.settings.micDeviceId || null, buildVocabulary());
    await keepScreenAwake();
    showEngineInfo();
    app.aligner.begin();
    app.silentWarned = false;
    hideOverlay();
    $('btn-listen').textContent = 'Zuhören stoppen';
    if (!app.timer.running) startTimer();
    await refreshMicList();
  } catch (err) {
    console.error(err);
    hideOverlay();
    const msg = String(err && err.message || err);
    if (/Permission|NotAllowed/i.test(msg)) {
      toast('Mikrofonzugriff wurde abgelehnt');
    } else if (/secure|getUserMedia/i.test(msg)) {
      toast('Mikrofon braucht HTTPS oder localhost');
    } else {
      toast('Start fehlgeschlagen: ' + msg);
    }
    setPill('Fehler', 'error');
  }
}

function stopListening() {
  releaseScreenLock();
  if (app.engine && app.engine.running) app.engine.stop();
  $('btn-listen').textContent = 'Zuhören starten';
  $('level-fill').style.height = '0%';
  $('heard').textContent = '';
  setPill('pausiert');
}

function handleEngineStatus(status) {
  if (app.dictating) return;
  if (status === 'listening') setPill('hört zu', 'listening');
  if (status === 'stopped') setPill('pausiert');
  if (status === 'loading-model') setPill('Modell lädt …');
}

function handleWords(words, replaceTail, kind, rawText) {
  if (app.dictating) {
    handleDictation(kind, rawText);
    return;
  }
  if (!app.aligner) return;
  app.aligner.pushHeard(words, replaceTail);
  showHeard();
  if (!words.length) return;
  applyAlignment(app.aligner.update());
}

// Die zuletzt erkannten Wörter sichtbar machen: daran erkennt man sofort, ob
// das Mikrofon überhaupt etwas liefert.
function showHeard() {
  const heard = app.aligner.heard;
  $('heard').textContent = heard.length ? heard.slice(-7).join(' ') : '';
}

// Laeuft auch ohne neue Woerter, damit Stille und freies Sprechen auffallen.
function tick() {
  if (!app.aligner) return;
  if (app.engine && app.engine.running) {
    applyAlignment(app.aligner.update());
    maybeDrift();
  }
  updateTimerLabel();
}

// Wenn die Erkennung eine Weile nichts findet, läuft die Ansicht mit dem
// geschätzten Sprechtempo weiter, damit der Folgetext sichtbar bleibt.
function maybeDrift() {
  if (app.settings.driftScroll === false || !app.prompter.follow) return;

  const jetzt = Date.now();
  const ohneTrefferSeit = jetzt - (app.aligner.lastMatchAt || app.aligner.startedAt || 0);
  // Nur weiterlaufen, solange tatsächlich gesprochen wird. Bei echter Stille
  // - Denkpause, Zwischenfrage von weit weg - bleibt das Bild stehen.
  const wirdGesprochen = jetzt - (app.lastLoudAt || 0) < 2500;

  if (ohneTrefferSeit > 3000 && wirdGesprochen) {
    app.prompter.startDrift(currentWpm());
  } else if (ohneTrefferSeit < 1500 || !wirdGesprochen) {
    app.prompter.stopDrift();
  }
}

function updatePill(state) {
  if (!app.engine || !app.engine.running) return;
  if (state === 'silent') {
    setPill('kein Ton', 'silent');
    if (!app.silentWarned) {
      app.silentWarned = true;
      toast('Es kommt kein Ton an – Mikrofon unter ☰ prüfen');
    }
    return;
  }
  app.silentWarned = false;
  if (state === 'freewheel') {
    setPill('freies Sprechen', 'free');
    return;
  }
  setPill('hört zu', 'listening');
}

function applyAlignment(state) {
  app.prompter.updatePosition(state.position);
  setProgress(state.progress);
  highlightChapter();

  updatePill(state.state);

  const result = app.marks.update(state.position, app.aligner.heard);
  app.prompter.setMarkStatuses(result.statuses);
  renderReminders(result);

  if (state.moved) trackSpeed(state.position);
}

/* ---------------- Erinnerungen ---------------- */

function renderReminders(result) {
  const list = $('reminder-list');
  const box = $('reminders');
  const missed = result.missed || [];
  list.replaceChildren();

  for (const mark of missed) {
    const li = document.createElement('li');
    const text = document.createElement('div');
    text.textContent = mark.text;
    li.appendChild(text);

    const actions = document.createElement('div');
    actions.className = 'r-actions';
    const show = document.createElement('button');
    show.className = 'btn btn-ghost btn-sm';
    show.textContent = 'Zeigen';
    show.addEventListener('click', () => {
      app.prompter.scrollMarkIntoView(mark.id);
      app.prompter.setFollow(false);
      updateFollowButton();
    });
    const done = document.createElement('button');
    done.className = 'btn btn-ghost btn-sm';
    done.textContent = 'Erledigt';
    done.addEventListener('click', () => {
      app.marks.dismiss(mark.id);
      const r = app.marks.update(app.aligner.position, app.aligner.heard);
      app.prompter.setMarkStatuses(r.statuses);
      renderReminders(r);
    });
    actions.append(show, done);
    li.appendChild(actions);
    list.appendChild(li);
  }

  box.classList.toggle('show', missed.length > 0);
  if (result.newlyMissed && result.newlyMissed.length) toast('Wichtige Stelle ausgelassen');
  if (result.resolved && result.resolved.length) toast('Nachgeholt ✓');
}

/* ---------------- Kapitel, Fortschritt, Timer ---------------- */

function renderChapters() {
  const list = $('chapter-list');
  list.replaceChildren();
  if (!app.parsed.chapters.length) {
    const li = document.createElement('li');
    li.textContent = 'Keine Kapitel – mit "# Titel" anlegen.';
    li.style.color = 'var(--text-dim)';
    list.appendChild(li);
    return;
  }
  app.parsed.chapters.forEach((chapter, i) => {
    const li = document.createElement('li');
    li.textContent = chapter.title;
    li.dataset.index = String(i);
    const block = app.parsed.blocks[chapter.blockIndex];
    if (block && block.level >= 2) li.classList.add('lvl2');
    li.addEventListener('click', () => {
      app.aligner.setPosition(chapter.tokenStart);
      app.prompter.setFollow(true);
      app.prompter.updatePosition(chapter.tokenStart);
      updateFollowButton();
      closePanels();
    });
    list.appendChild(li);
  });
}

function highlightChapter() {
  const idx = app.prompter.currentChapterIndex();
  for (const li of $('chapter-list').children) {
    li.classList.toggle('current', Number(li.dataset.index) === idx);
  }
}

function setProgress(ratio) {
  $('progress-fill').style.width = `${Math.min(100, ratio * 100).toFixed(1)}%`;
}

function startTimer() {
  app.timer.running = true;
  app.timer.startedAt = Date.now();
}

function toggleTimer() {
  if (app.timer.running) {
    app.timer.elapsed += Date.now() - app.timer.startedAt;
    app.timer.running = false;
  } else {
    startTimer();
  }
  updateTimerLabel();
}

function elapsedMs() {
  return app.timer.elapsed + (app.timer.running ? Date.now() - app.timer.startedAt : 0);
}

function trackSpeed(position) {
  const ms = elapsedMs();
  if (ms < 8000) return;
  const wpm = position / (ms / 60000);
  if (wpm > 40 && wpm < 260) {
    app.wpmSamples.push(wpm);
    if (app.wpmSamples.length > 20) app.wpmSamples.shift();
  }
}

function currentWpm() {
  if (!app.wpmSamples.length) return app.settings.wpm;
  const sum = app.wpmSamples.reduce((a, b) => a + b, 0);
  return sum / app.wpmSamples.length;
}

function fmtTime(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function updateTimerLabel() {
  const el = $('timer');
  if (!app.parsed || !app.aligner) { el.textContent = fmtTime(elapsedMs()); return; }
  const remainingWords = Math.max(0, app.parsed.tokens.length - app.aligner.position);
  const restMs = (remainingWords / currentWpm()) * 60000;
  el.textContent = `${fmtTime(elapsedMs())} · noch ${fmtTime(restMs)}`;
}

/* ---------------- Bildschirm wachhalten ---------------- */

// Auf einem Tablet fasst man den Prompter während des Vortrags nicht an - ohne
// diese Sperre dunkelt das Display nach ein bis zwei Minuten ab.
async function keepScreenAwake() {
  if (app.wakeLock) return;
  if ('wakeLock' in navigator) {
    try {
      app.wakeLock = await navigator.wakeLock.request('screen');
      app.wakeLock.addEventListener('release', () => { app.wakeLock = null; });
      return;
    } catch {
      // Vom Browser abgelehnt, etwa bei niedrigem Akkustand.
    }
  }
  // Ohne Sperre würde das Display mitten im Vortrag dunkel werden - einmal
  // darauf hinweisen, damit die automatische Sperre abgeschaltet werden kann.
  if (!app.wakeWarned) {
    app.wakeWarned = true;
    toast('Bildschirmsperre des Geräts bitte auf „Nie" stellen');
  }
}

function releaseScreenLock() {
  if (!app.wakeLock) return;
  try { app.wakeLock.release(); } catch { /* schon freigegeben */ }
  app.wakeLock = null;
}

// Nach einem Wechsel in eine andere App ist die Sperre weg und muss neu geholt
// werden, sobald der Prompter wieder sichtbar ist.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && app.engine && app.engine.running) {
    keepScreenAwake();
  }
});

/* ---------------- Einstellungen & Oberfläche ---------------- */

function applySettings() {
  const s = app.settings;
  document.documentElement.style.setProperty('--font-size', `${s.fontSize}px`);
  document.documentElement.style.setProperty('--line-height', String(s.lineHeight));
  document.body.dataset.theme = s.theme;
  document.body.dataset.mirror = String(Boolean(s.mirror));
  document.body.dataset.notes = String(s.showNotes !== false);
  if (app.prompter) app.prompter.setReadLine(s.readLine);
  $('set-font').value = s.fontSize;
  $('out-font').textContent = `${s.fontSize}px`;
  $('set-line').value = s.lineHeight;
  $('out-line').textContent = s.lineHeight.toFixed(2);
  $('set-readline').value = s.readLine;
  $('out-readline').textContent = `${Math.round(s.readLine * 100)}%`;
  $('set-theme').checked = s.theme === 'light';
  $('set-mirror').checked = Boolean(s.mirror);
  $('set-notes').checked = s.showNotes !== false;
  $('set-vocab').checked = s.restrictVocabulary !== false;
  $('set-drift').checked = s.driftScroll !== false;
  store.saveSettings(s);
}

async function refreshMicList() {
  if (!app.engine) return;
  const mics = await app.engine.listMicrophones();
  const select = $('set-mic');
  select.replaceChildren();
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = 'Standard';
  select.appendChild(auto);
  mics.forEach((m, i) => {
    const opt = document.createElement('option');
    opt.value = m.deviceId;
    opt.textContent = m.label || `Mikrofon ${i + 1}`;
    select.appendChild(opt);
  });
  select.value = app.settings.micDeviceId || '';
}

async function refreshModelStatus() {
  const box = $('model-status');
  box.replaceChildren();
  const storage = await storageStatus();
  for (const model of Object.values(MODELS)) {
    const cached = await isModelCached(model.id);
    const row = document.createElement('div');
    row.className = 'model-row' + (cached ? ' cached' : '');
    row.innerHTML = '<span class="dot"></span><span class="name"></span>';
    row.querySelector('.name').textContent = `${model.label} · ${formatBytes(model.size)}`;
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost btn-sm';
    btn.textContent = cached ? 'offline bereit' : 'jetzt laden';
    btn.disabled = cached;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      showOverlay(`${model.label} wird geladen`, 'Danach funktioniert alles ohne Netz.');
      try {
        const { fetchModel } = await import('./models.js');
        await fetchModel(model.id, ({ loaded, total }) => setOverlayProgress(total ? loaded / total : 0));
        toast(`${model.label} ist offline verfügbar`);
      } catch (err) {
        toast('Laden fehlgeschlagen: ' + err.message);
      }
      hideOverlay();
      refreshModelStatus();
    });
    row.appendChild(btn);
    box.appendChild(row);
  }

  // Sichtbar machen, ob die Modelle sicher liegen oder vom System weggeräumt
  // werden können.
  const note = document.createElement('p');
  note.className = 'hint';
  if (storage.persisted === true) {
    note.textContent = storage.usage
      ? `Dauerhaft gespeichert · ${formatBytes(storage.usage)} belegt`
      : 'Dauerhaft gespeichert';
  } else if (storage.persisted === false) {
    note.textContent = 'Der Browser darf diesen Speicher bei Platzmangel leeren. '
      + 'Als App auf dem Startbildschirm bleibt er zuverlässiger erhalten.';
    const ask = document.createElement('button');
    ask.className = 'btn btn-ghost btn-sm';
    ask.textContent = 'Dauerhaft speichern';
    ask.addEventListener('click', async () => {
      const granted = await requestPersistentStorage();
      toast(granted ? 'Speicher ist jetzt dauerhaft' : 'Der Browser hat das abgelehnt');
      refreshModelStatus();
    });
    note.appendChild(document.createElement('br'));
    note.appendChild(ask);
  }
  if (note.textContent) box.appendChild(note);
}

function setPill(text, cls = '') {
  const el = $('pill-state');
  el.textContent = text;
  el.className = 'pill' + (cls ? ' ' + cls : '');
}

// Nach eigenem Scrollen ist die sichtbare Stelle die richtige - der Prompter
// übernimmt sie, statt zur alten Position zurückzuspringen.
function resumeFollowing() {
  if (!app.prompter) return;
  if (app.prompter.follow) {
    app.prompter.setFollow(false);
    updateFollowButton();
    return;
  }
  const index = app.prompter.positionAtReadLine();
  app.prompter.resetDrift();
  app.aligner.setPosition(index);
  app.prompter.setFollow(true);
  app.prompter.updatePosition(index, { instant: true });
  updateFollowButton();
  toast('Weiter ab hier');
}

function updateFollowButton() {
  const on = app.prompter.follow;
  const btn = $('btn-follow');
  // Im gelösten Zustand beschreibt der Knopf, was ein Druck bewirkt.
  btn.textContent = on ? 'Folgen: an' : 'Hier weiterlesen';
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('btn-primary', !on);
}

let toastTimer = null;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function showOverlay(title, text) {
  $('overlay-title').textContent = title;
  $('overlay-text').textContent = text || '';
  $('overlay-fill').style.width = '0%';
  $('overlay').classList.add('show');
}
function setOverlayText(text) { $('overlay-text').textContent = text; }
function setOverlayProgress(ratio, fromCache) {
  $('overlay-fill').style.width = `${Math.round(ratio * 100)}%`;
  if (fromCache) setOverlayText('Aus dem lokalen Speicher …');
}
function hideOverlay() { $('overlay').classList.remove('show'); }

function closePanels() {
  $('panel-chapters').classList.remove('open');
  $('panel-settings').classList.remove('open');
}

/* ---------------- Ereignisse ---------------- */

function bindEvents() {
  $('btn-new').addEventListener('click', newScript);
  $('btn-save').addEventListener('click', () => saveCurrent());
  $('btn-start').addEventListener('click', startPresentation);
  $('btn-back').addEventListener('click', backToLibrary);
  $('btn-listen').addEventListener('click', toggleListening);

  $('btn-delete').addEventListener('click', async () => {
    if (!app.current) { newScript(); return; }
    if (!confirm(`"${app.current.title}" löschen?`)) return;
    await store.deleteScript(app.current.id);
    newScript();
  });

  $('btn-load-demo').addEventListener('click', () => {
    $('script-title').value = $('script-title').value || 'Beispielvortrag';
    $('script-source').value = DEMO_SCRIPT;
    updateEditorStats();
    saveCurrent({ silent: true });
  });

  $('btn-dictate').addEventListener('click', toggleDictation);
  $('btn-mark').addEventListener('click', () => wrapSelection('==', '=='));
  $('btn-bold').addEventListener('click', () => wrapSelection('**', '**'));
  $('btn-note').addEventListener('click', () => prefixLine('> '));
  $('btn-heading').addEventListener('click', () => prefixLine('# '));

  $('script-source').addEventListener('input', () => { updateEditorStats(); scheduleAutosave(); });
  $('script-title').addEventListener('input', scheduleAutosave);
  $('script-lang').addEventListener('change', () => {
    app.langDismissed = null;
    updateEditorStats();
    scheduleAutosave();
  });

  $('btn-export').addEventListener('click', async () => {
    const scripts = await store.listScripts();
    if (!scripts.length) { toast('Nichts zu exportieren'); return; }
    const blob = new Blob([store.exportBundle(scripts)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `telepromp-skripte-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('btn-import').addEventListener('click', () => $('file-import').click());
  $('file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const imported = await store.importBundle(await file.text());
      await refreshScriptList();
      toast(`${imported.length} Skript(e) importiert`);
    } catch (err) {
      toast('Import fehlgeschlagen: ' + err.message);
    }
    e.target.value = '';
  });

  $('btn-follow').addEventListener('click', resumeFollowing);

  $('btn-resync').addEventListener('click', () => {
    if (!app.aligner) return;
    const state = app.aligner.resync();
    if (state.confidence >= 0.5) {
      app.prompter.setFollow(true);
      applyAlignment({ ...state, moved: true });
      updateFollowButton();
      toast('Position gefunden');
    } else {
      toast('Keine passende Stelle gefunden – sprich einen Satz aus dem Skript');
    }
  });

  $('btn-lang').addEventListener('click', switchLanguage);
  $('btn-chapters').addEventListener('click', () => {
    $('panel-settings').classList.remove('open');
    $('panel-chapters').classList.toggle('open');
  });
  $('btn-settings').addEventListener('click', () => {
    $('panel-chapters').classList.remove('open');
    $('panel-settings').classList.toggle('open');
  });
  document.querySelectorAll('.panel-close').forEach((b) => b.addEventListener('click', closePanels));
  $('btn-timer').addEventListener('click', toggleTimer);
  $('overlay-close').addEventListener('click', hideOverlay);

  $('set-font').addEventListener('input', (e) => { app.settings.fontSize = Number(e.target.value); applySettings(); });
  $('set-line').addEventListener('input', (e) => { app.settings.lineHeight = Number(e.target.value); applySettings(); });
  $('set-readline').addEventListener('input', (e) => { app.settings.readLine = Number(e.target.value); applySettings(); });
  $('set-theme').addEventListener('change', (e) => { app.settings.theme = e.target.checked ? 'light' : 'dark'; applySettings(); });
  $('set-mirror').addEventListener('change', (e) => { app.settings.mirror = e.target.checked; applySettings(); });
  $('set-notes').addEventListener('change', (e) => { app.settings.showNotes = e.target.checked; applySettings(); });
  $('set-drift').addEventListener('change', (e) => {
    app.settings.driftScroll = e.target.checked;
    store.saveSettings(app.settings);
    if (!e.target.checked) app.prompter.stopDrift();
  });
  $('set-vocab').addEventListener('change', async (e) => {
    app.settings.restrictVocabulary = e.target.checked;
    store.saveSettings(app.settings);
    if (app.engine && app.engine.running) {
      app.engine.stop();
      await app.engine.start(app.settings.micDeviceId || null, buildVocabulary());
      showEngineInfo();
    }
    toast(e.target.checked ? 'Erkennung auf Skriptwörter beschränkt' : 'Freie Erkennung');
  });
  $('set-mic').addEventListener('change', async (e) => {
    app.settings.micDeviceId = e.target.value || null;
    store.saveSettings(app.settings);
    if (app.engine && app.engine.running) { app.engine.stop(); await app.engine.start(app.settings.micDeviceId); }
  });

  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.view !== 'prompter') return;
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'Escape') closePanels();
    if (e.key === ' ') { e.preventDefault(); toggleListening(); }
    if (e.key.toLowerCase() === 'f') resumeFollowing();
    if (e.key.toLowerCase() === 'r') $('btn-resync').click();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const delta = e.key === 'ArrowDown' ? 12 : -12;
      const next = Math.max(0, Math.min(app.parsed.tokens.length, app.aligner.position + delta));
      app.aligner.setPosition(next);
      app.prompter.setFollow(true);
      app.prompter.updatePosition(next);
      updateFollowButton();
      e.preventDefault();
    }
  });
}

/* ---------------- Start ---------------- */

async function init() {
  app.prompter = new Prompter($('scroller'), $('doc'), {
    onUserScroll: () => {
      updateFollowButton();
      if (!app.scrollHintShown) {
        app.scrollHintShown = true;
        toast('Mitscrollen pausiert – „Hier weiterlesen“ übernimmt deine Stelle');
      }
    },
    onSeek: (index) => {
      if (!app.aligner) return;
      app.aligner.setPosition(index);
      app.prompter.setFollow(true);
      app.prompter.updatePosition(index);
      updateFollowButton();
      toast('Position gesetzt');
    },
  });

  bindEvents();
  applySettings();
  await refreshScriptList();
  await refreshModelStatus();

  if (app.settings.lastScriptId) {
    await openScript(app.settings.lastScriptId);
  } else if (app.scripts.length) {
    await openScript(app.scripts[0].id);
  }
  updateEditorStats();

  if ('serviceWorker' in navigator) {
    try {
      const hadController = Boolean(navigator.serviceWorker.controller);
      await navigator.serviceWorker.register('sw.js');
      // Neue Fassung übernehmen - aber niemals mitten im Vortrag neu laden.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || app.reloading) return;
        if (app.engine && app.engine.running) {
          toast('Neue Version verfügbar – nach dem Vortrag neu laden');
          return;
        }
        app.reloading = true;
        location.reload();
      });
    } catch (err) {
      console.warn('SW', err);
    }
  }

  const version = document.createElement('p');
  version.className = 'hint';
  version.textContent = `Telepromp ${APP_VERSION}`;
  document.querySelector('.model-box').appendChild(version);

  if (!window.isSecureContext) {
    toast('Ohne HTTPS oder localhost gibt der Browser das Mikrofon nicht frei');
  }
}

// Für Diagnose in der Browserkonsole erreichbar. Über debug.feed lässt sich
// erkannte Sprache simulieren, ohne ins Mikrofon zu sprechen.
app.debug = { feed: handleWords, apply: applyAlignment };
window.telepromp = app;

init();
