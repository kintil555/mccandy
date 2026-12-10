/** Project persistence: autosave slot in IndexedDB + reading/writing .mccandy files. */

const DB = 'mccandy', STORE = 'kv';
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}).catch((e) => { dbp = null; throw e; }));

async function tx(mode, run) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), req = run(t.objectStore(STORE));
    t.oncomplete = () => res(req.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
export const idbGet = (key) => tx('readonly', (s) => s.get(key));
export const idbSet = (key, val) => tx('readwrite', (s) => s.put(val, key));

export const EXT = '.mccandy';
const TYPES = [{ description: 'mccandy project', accept: { 'application/json': [EXT] } }];
export const baseName = (n) => n.replace(/\.(mccandy|json)$/i, '');

/**
 * Write a project to disk.
 * With the File System Access API (Chrome, Edge) the same file is overwritten on every save; elsewhere
 * (Firefox, Safari, Brave by default) the browser downloads the file.
 * @returns {Promise<{name:string, handle:FileSystemFileHandle|null}|null>} null when the user cancels
 */
export async function writeProject(text, { name, handle = null, saveAs = false }) {
  if (window.showSaveFilePicker) {
    try {
      if (!handle || saveAs) handle = await window.showSaveFilePicker({ suggestedName: name + EXT, types: TYPES });
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      return { name: baseName(handle.name), handle };
    } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
  }
  if (saveAs || name === 'untitled') {
    const n = window.prompt('Project name', name);
    if (n === null) return null;
    name = baseName(n.trim().replace(/[\\/:*?"<>|]+/g, '_')) || 'untitled';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name + EXT;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return { name, handle: null };
}

/** Ask for a project file. Resolves to {file, handle} or null. */
export async function pickProject(input) {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: TYPES });
      return { file: await handle.getFile(), handle };
    } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
  }
  return new Promise((res) => {
    input.onchange = () => { const file = input.files[0]; input.value = ''; res(file ? { file, handle: null } : null); };
    input.click();
  });
}
