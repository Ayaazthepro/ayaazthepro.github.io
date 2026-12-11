/* Tests saved on this device (IndexedDB): until Firebase is connected, a test the teacher publishes is kept here,
   so it can be test-run on the same laptop. Firebase upload replaces this step later. */
const DB = 'theta-cbt', ST = 'tests';
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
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
