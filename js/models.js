// Verwaltung der Sprachmodelle. Die Archive liegen neben der App und werden
// beim ersten Gebrauch in den lokalen Cache geholt. Danach laeuft die
// Erkennung ohne jede Netzwerkverbindung.

export const MODELS = {
  de: {
    id: 'de',
    label: 'Deutsch',
    url: 'models/vosk-model-small-de-0.15.tar.gz',
    size: 46476437,
  },
  en: {
    id: 'en',
    label: 'English',
    url: 'models/vosk-model-small-en-us-0.15.tar.gz',
    size: 41184862,
  },
};

// Muss mit MODEL_CACHE in sw.js übereinstimmen: Beide greifen auf denselben
// Speicher zu, und der Service Worker räumt beim Aktivieren alles auf, was
// nicht mehr zu den aktuellen Namen passt.
const CACHE_NAME = 'telepromp-models-v1';

// Ohne diese Zusage räumt der Browser den Speicher bei Platzmangel weg - und
// Safari löscht Website-Daten schon nach etwa einer Woche ohne Besuch. Genau
// dann fehlt vor dem Vortrag das Modell, womöglich ohne offenes Netz.
export async function requestPersistentStorage() {
  if (!navigator.storage || !navigator.storage.persist) return null;
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function storageStatus() {
  const status = { persisted: null, usage: 0, quota: 0 };
  if (!navigator.storage) return status;
  try {
    if (navigator.storage.persisted) status.persisted = await navigator.storage.persisted();
    if (navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      status.usage = est.usage || 0;
      status.quota = est.quota || 0;
    }
  } catch { /* Browser ohne Auskunft - nicht weiter schlimm */ }
  return status;
}

export async function isModelCached(lang) {
  const model = MODELS[lang];
  if (!model || !('caches' in window)) return false;
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(model.url);
    return Boolean(hit);
  } catch {
    return false;
  }
}

// Laedt das Archiv mit Fortschrittsanzeige und legt es im Cache ab.
// Liefert einen Blob, den die Erkennung direkt verwenden kann.
export async function fetchModel(lang, onProgress = () => {}) {
  const model = MODELS[lang];
  if (!model) throw new Error(`Unbekannte Sprache: ${lang}`);

  if ('caches' in window) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(model.url);
      if (hit) {
        onProgress({ loaded: model.size, total: model.size, fromCache: true });
        return await hit.blob();
      }
    } catch { /* Cache nicht verfuegbar - dann eben frisch laden */ }
  }

  // Vor dem Herunterladen um dauerhaften Speicher bitten: In diesem Moment
  // gehört die Anfrage zu einer sichtbaren Nutzerabsicht, und Browser gewähren
  // sie dann eher.
  await requestPersistentStorage();

  const response = await fetch(model.url);
  if (!response.ok) throw new Error(`Modell nicht ladbar (${response.status})`);

  const total = Number(response.headers.get('content-length')) || model.size;
  let blob;

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress({ loaded, total, fromCache: false });
    }
    blob = new Blob(chunks, { type: 'application/gzip' });
  } else {
    blob = await response.blob();
    onProgress({ loaded: total, total, fromCache: false });
  }

  if ('caches' in window) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(model.url, new Response(blob, { headers: { 'Content-Type': 'application/gzip' } }));
    } catch { /* z.B. Speicherplatz knapp - App funktioniert trotzdem, nur nicht offline */ }
  }

  return blob;
}

export async function removeModel(lang) {
  const model = MODELS[lang];
  if (!model || !('caches' in window)) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(model.url);
}

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${bytes} B`;
}
