/* Locks a paper with its start code (AES-256-GCM, key from PBKDF2-SHA256), so a student's device holds
   only scrambled bytes until the teacher reads the code out at the start time.
   Plain layout: [4-byte JSON length][JSON: pack + image table][image bytes …] */
const enc = new TextEncoder(), dec = new TextDecoder();
const ITER = 250000;
const b64 = u => btoa(String.fromCharCode(...u));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFor(code, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(String(code).trim()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lock(pack, images, code) {
  const table = [], bufs = []; let off = 0;
  for (const q of pack.questions) { const b = new Uint8Array(await images[q.n].arrayBuffer()); table.push([q.n, off, b.length, images[q.n].type || 'image/webp']); bufs.push(b); off += b.length; }
  const head = enc.encode(JSON.stringify({ pack, table }));
  const plain = new Uint8Array(4 + head.length + off);
  new DataView(plain.buffer).setUint32(0, head.length); plain.set(head, 4);
  let o = 4 + head.length; for (const b of bufs) { plain.set(b, o); o += b.length; }
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(code, salt), plain));
  return { salt: b64(salt), iv: b64(iv), cipher };
}
/* returns null when the code is wrong */
export async function unlock(cipher, salt, iv, code) {
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await keyFor(code, unb64(salt)), cipher)); }
  catch (e) { return null; }
  const n = new DataView(plain.buffer).getUint32(0);
  const { pack, table } = JSON.parse(dec.decode(plain.subarray(4, 4 + n)));
  const images = {}; const base = 4 + n;
  for (const [qn, off, len, type] of table) images[qn] = new Blob([plain.subarray(base + off, base + off + len)], { type });
  return { pack, images };
}
