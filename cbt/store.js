/* This device's IndexedDB: teacher test runs saved locally (tests) and downloaded coaching mocks (cloud). */
const DB = 'theta-cbt', ST = 'tests', CL = 'cloud';
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains(ST)) d.createObjectStore(ST, { keyPath: 'id' }); if (!d.objectStoreNames.contains(CL)) d.createObjectStore(CL, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(ST, mode); const s = t.objectStore(ST); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
export const putTest = rec => tx('readwrite', s => s.put(rec));
export const getTest = async id => { const db = await open(); return new Promise((res, rej) => { const r = db.transaction(ST).objectStore(ST).get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); };
export const allTests = async () => { const db = await open(); return new Promise((res, rej) => { const r = db.transaction(ST).objectStore(ST).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }); };
export const delTest = id => tx('readwrite', s => s.delete(id));
/* small index the main app reads to list these tests on its CBT card */
export function syncIndex(list) {
  try { localStorage.setItem('cbt.local', JSON.stringify(list.map(t => ({ id: t.id, title: t.pack.title, sub: t.pack.subtitle, startAt: t.pack.startAt })))); } catch (e) { }
}
/* coaching mocks from the cloud: settings + the locked paper, kept so the test runs with airplane mode on */
export const putCloud = async rec => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(CL, 'readwrite'); t.objectStore(CL).put(rec); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); };
export const getCloud = async id => { const db = await open(); return new Promise((res, rej) => { const r = db.transaction(CL).objectStore(CL).get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); }); };
