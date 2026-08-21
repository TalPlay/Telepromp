// Spracherkennung: Mikrofon -> Vosk (WebAssembly, laeuft vollstaendig im Browser).
// Es wird zu keinem Zeitpunkt Audio uebertragen; die Erkennung passiert im
// Worker auf diesem Geraet.

import { fetchModel } from './models.js';
import { tokenizeWords } from './normalize.js';

// Platzhalter, den der Erkenner für alles ausgibt, was nicht im Wortschatz
// steht. Für den Abgleich ist er wertlos und würde die Güte verwässern.
const UNKNOWN = 'unk';

// Abtastrate, auf die die Vosk-Modelle trainiert sind.
const TARGET_SAMPLE_RATE = 16000;

export class SpeechEngine {
  constructor({ onWords, onStatus, onLevel, onError } = {}) {
    this.onWords = onWords || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onLevel = onLevel || (() => {});
    this.onError = onError || (() => {});
    this.model = null;
    this.modelLang = null;
    this.recognizer = null;
    this.audioContext = null;
    this.stream = null;
    this.node = null;
    this.source = null;
    this.running = false;
    this.partialWordCount = 0;   // Woerter der laufenden Aeusserung
    this.lang = 'de';
    // Beim Diktat wird ein Zwischenstand nach genug Woertern abgeschlossen,
    // damit auch ohne Sprechpause Text im Editor ankommt.
    this.autoFlushWords = 0;
    this._flushDone = null;
    // Nur für Messungen überschreibbar; im Betrieb bleibt es bei 16 kHz.
    this.targetSampleRate = TARGET_SAMPLE_RATE;
  }

  get ready() {
    return Boolean(this.model);
  }

  async loadModel(lang, onProgress = () => {}) {
    if (this.model && this.modelLang === lang) return;
    this.onStatus('loading-model');
    const blob = await fetchModel(lang, onProgress);

    if (this.model) {
      try { this.model.terminate(); } catch { /* egal */ }
      this.model = null;
    }

    const Vosk = globalThis.Vosk;
    if (!Vosk || typeof Vosk.createModel !== 'function') {
      throw new Error('Vosk-Laufzeit nicht geladen');
    }

    // Bevorzugt aus dem lokalen Blob laden - so wird kein zweiter Download
    // ausgeloest und es funktioniert auch komplett offline.
    const blobUrl = URL.createObjectURL(blob);
    try {
      this.model = await Vosk.createModel(blobUrl);
    } catch (err) {
      URL.revokeObjectURL(blobUrl);
      const { MODELS } = await import('./models.js');
      this.model = await Vosk.createModel(MODELS[lang].url);
      this.modelLang = lang;
      this.lang = lang;
      this.onStatus('model-ready');
      return;
    }
    URL.revokeObjectURL(blobUrl);
    this.modelLang = lang;
    this.lang = lang;
    this.onStatus('model-ready');
  }

  // `vocabulary` beschränkt die Erkennung auf die Wörter des Skripts. Das
  // hebt die Trefferquote deutlich, weil der Erkenner nicht mehr aus dem
  // gesamten Wortschatz raten muss. "[unk]" lässt Raum für alles, was nicht
  // im Skript steht - sonst würde freies Sprechen zu Skriptwörtern verbogen.
  async start(deviceId = null, vocabulary = null) {
    if (this.running) return;
    if (!this.model) throw new Error('Kein Sprachmodell geladen');

    this.onStatus('starting');
    const constraints = {
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    };
    this.stream = await navigator.mediaDevices.getUserMedia(constraints);

    // Die Vosk-Modelle sind auf 16 kHz trainiert. Läuft der Graph mit der
    // Geräterate (meist 48 kHz), erkennt das kompakte Modell deutlich
    // schlechter. Der Browser rechnet sauber herunter, wenn man die Rate
    // vorgibt; ignoriert er den Wunsch (ältere Safari-Versionen), wird eben
    // mit der tatsächlichen Rate weitergearbeitet.
    const Ctx = window.AudioContext || window.webkitAudioContext;
    try {
      this.audioContext = new Ctx({ sampleRate: this.targetSampleRate });
    } catch {
      this.audioContext = new Ctx();
    }
    if (this.audioContext.state === 'suspended') await this.audioContext.resume();

    const sampleRate = this.audioContext.sampleRate;
    this.diagnostics = this._collectDiagnostics(sampleRate);

    this.usingVocabulary = false;
    if (vocabulary && vocabulary.length) {
      try {
        const grammar = JSON.stringify([...vocabulary, '[unk]']);
        this.recognizer = new this.model.KaldiRecognizer(sampleRate, grammar);
        this.usingVocabulary = true;
      } catch (err) {
        console.warn('Skriptwortschatz nicht nutzbar, erkenne frei', err);
      }
    }
    if (!this.recognizer) {
      this.recognizer = new this.model.KaldiRecognizer(sampleRate);
    }
    this.recognizer.setWords(false);

    this.recognizer.on('partialresult', (message) => {
      const text = message?.result?.partial || '';
      const words = tokenizeWords(text, this.lang).filter((w) => w !== UNKNOWN);
      const replace = this.partialWordCount;
      this.partialWordCount = words.length;
      this.onWords(words, replace, 'partial', text);
      if (this.autoFlushWords && words.length >= this.autoFlushWords) this.flushFinal();
    });

    this.recognizer.on('result', (message) => {
      const text = message?.result?.text || '';
      const words = tokenizeWords(text, this.lang).filter((w) => w !== UNKNOWN);
      const replace = this.partialWordCount;
      this.partialWordCount = 0;
      this.onWords(words, replace, 'final', text);
      if (this._flushDone) {
        const done = this._flushDone;
        this._flushDone = null;
        done();
      }
    });

    this.recognizer.on('error', (message) => {
      const text = String(message?.error || 'Erkennungsfehler');
      // Lehnt das Modell den Wortschatz ab, lieber frei erkennen als gar nicht.
      if (this.usingVocabulary && /grammar|vocab/i.test(text)) {
        this.onError(new Error('Skriptwortschatz abgelehnt – erkenne frei weiter'));
        this.usingVocabulary = false;
        try {
          this.recognizer.remove();
          this.recognizer = new this.model.KaldiRecognizer(this.audioContext.sampleRate);
          this.recognizer.setWords(false);
        } catch { /* dann bleibt es beim bisherigen Erkenner */ }
        return;
      }
      this.onError(new Error(text));
    });

    this.source = this.audioContext.createMediaStreamSource(this.stream);
    await this._attachProcessor();
    this.running = true;
    this.onStatus('listening');
  }

  // Was tatsächlich am Mikrofon anliegt - entscheidend für die Fehlersuche:
  // Bluetooth-Kopfhörer schalten im Mikrofonbetrieb oft auf Telefonqualität
  // (8 kHz), damit erkennt kein Modell mehr zuverlässig.
  _collectDiagnostics(contextRate) {
    const track = this.stream && this.stream.getAudioTracks ? this.stream.getAudioTracks()[0] : null;
    const settings = track && track.getSettings ? track.getSettings() : {};
    return {
      device: (track && track.label) || 'unbekannt',
      inputRate: settings.sampleRate || null,
      contextRate,
      channels: settings.channelCount || null,
      vocabulary: this.usingVocabulary,
      narrowband: Boolean(settings.sampleRate && settings.sampleRate < 16000),
    };
  }

  async _attachProcessor() {
    const ctx = this.audioContext;
    const bufferSize = 4096;

    // AudioWorklet ist der moderne Weg; ScriptProcessor bleibt als Rueckfall
    // fuer aeltere Browser (u.a. aeltere iPad-Versionen).
    if (ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule('js/audio-worklet.js');
        this.node = new AudioWorkletNode(ctx, 'telepromp-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        this.node.port.onmessage = (event) => this._handleAudio(event.data);
        this.source.connect(this.node);
        // Stiller Ausgang, damit der Graph in allen Browsern laeuft.
        const silence = ctx.createGain();
        silence.gain.value = 0;
        this.node.connect(silence).connect(ctx.destination);
        return;
      } catch (err) {
        console.warn('AudioWorklet nicht verfügbar, nutze ScriptProcessor', err);
      }
    }

    this.node = ctx.createScriptProcessor(bufferSize, 1, 1);
    this.node.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      this._handleAudio({ samples: new Float32Array(input) });
    };
    const silence = ctx.createGain();
    silence.gain.value = 0;
    this.source.connect(this.node);
    this.node.connect(silence).connect(ctx.destination);
  }

  _handleAudio(data) {
    if (!this.recognizer || !data || !data.samples) return;
    const samples = data.samples;
    try {
      this.recognizer.acceptWaveformFloat(samples, this.audioContext.sampleRate);
    } catch (err) {
      this.onError(err);
    }
    let peak = 0;
    for (let i = 0; i < samples.length; i += 16) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
    }
    this.onLevel(peak);
  }

  // Schließt die laufende Äußerung ab, damit ihr Text nicht verloren geht -
  // etwa wenn das Diktat ohne Sprechpause beendet wird.
  flushFinal(timeoutMs = 900) {
    if (!this.recognizer) return Promise.resolve();
    if (this._flushDone) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => { if (!settled) { settled = true; this._flushDone = null; resolve(); } };
      this._flushDone = finish;
      try {
        this.recognizer.retrieveFinalResult();
      } catch {
        finish();
        return;
      }
      setTimeout(finish, timeoutMs);
    });
  }

  stop() {
    this.running = false;
    try { if (this.node) { this.node.disconnect(); this.node.onaudioprocess = null; } } catch { /* egal */ }
    try { if (this.source) this.source.disconnect(); } catch { /* egal */ }
    try { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); } catch { /* egal */ }
    try { if (this.recognizer) this.recognizer.remove(); } catch { /* egal */ }
    try { if (this.audioContext) this.audioContext.close(); } catch { /* egal */ }
    this.node = null;
    this.source = null;
    this.stream = null;
    this.recognizer = null;
    this.audioContext = null;
    this.partialWordCount = 0;
    this.diagnostics = null;
    this.onStatus('stopped');
  }

  async listMicrophones() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === 'audioinput');
    } catch {
      return [];
    }
  }
}
