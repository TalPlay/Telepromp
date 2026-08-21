// Lokale Ablage: Skripte in IndexedDB, Einstellungen in localStorage.
// Nichts davon verlaesst jemals das Geraet.

const DB_NAME = 'telepromp';
const DB_VERSION = 1;
const STORE = 'scripts';
const SETTINGS_KEY = 'telepromp.settings';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    try { result = fn(store); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export function newId() {
  return 'scr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

export async function listScripts() {
  const items = await tx('readonly', (store) => {
    const req = store.getAll();
    return { __req: req };
  });
  return (items || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getScript(id) {
  return tx('readonly', (store) => ({ __req: store.get(id) }));
}

export async function saveScript(script) {
  const record = {
    id: script.id || newId(),
    title: script.title || 'Ohne Titel',
    lang: script.lang || 'de',
    source: script.source || '',
    createdAt: script.createdAt || Date.now(),
    updatedAt: Date.now(),
    wpm: script.wpm || null,
    lastPosition: script.lastPosition || 0,
  };
  await tx('readwrite', (store) => store.put(record));
  return record;
}

export async function deleteScript(id) {
  await tx('readwrite', (store) => store.delete(id));
}

export const DEFAULT_SETTINGS = {
  fontSize: 34,
  lineHeight: 1.65,
  theme: 'dark',
  readLine: 0.38,        // Hoehe der Lesezeile (Anteil der Fensterhoehe)
  mirror: false,
  showNotes: true,
  wpm: 130,
  autoScroll: true,
  restrictVocabulary: true,   // Erkennung auf die Wörter des Skripts beschränken
  driftScroll: true,          // ohne Erkennung im Sprechtempo weiterscrollen
  lastScriptId: null,
  micDeviceId: null,
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch { /* Speicher voll oder gesperrt - Einstellungen bleiben fluechtig */ }
}

// Export/Import als Datei, damit Skripte ohne Cloud aufs Tablet kommen.
export function exportBundle(scripts) {
  return JSON.stringify({
    format: 'telepromp/scripts',
    version: 1,
    exportedAt: new Date().toISOString(),
    scripts: scripts.map((s) => ({
      title: s.title, lang: s.lang, source: s.source,
      createdAt: s.createdAt, updatedAt: s.updatedAt, wpm: s.wpm,
    })),
  }, null, 2);
}

export async function importBundle(text) {
  const data = JSON.parse(text);
  if (!data || data.format !== 'telepromp/scripts' || !Array.isArray(data.scripts)) {
    throw new Error('Unbekanntes Dateiformat');
  }
  const imported = [];
  for (const s of data.scripts) {
    imported.push(await saveScript({ ...s, id: newId() }));
  }
  return imported;
}
