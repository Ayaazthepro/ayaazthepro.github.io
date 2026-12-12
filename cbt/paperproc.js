/* Paper processor: a typed JEE paper PDF (+ optional solutions PDF) -> 75 clean question images + answer key.
   Runs in the teacher's browser with pdf.js. No server needed for the processing itself.
   Each question = its own crop of the PDF (exactly as printed, maths and figures untouched), with ink / pen marks
   (PDF annotations) left out; a question that runs on into the next column or page is stitched into one image. */
import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

const SUBJ = [['p', /PHYSICS/i], ['c', /CHEMISTRY/i], ['m', /MATHEMATICS|MATHS/i]];

async function pageText(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    const s = it.str; if (!s || !s.trim()) continue;
    const fs = Math.hypot(it.transform[2], it.transform[3]) || 10;
    items.push({ s, x: it.transform[4], y: vp.height - it.transform[5], w: it.width, fs });
  }
  return { vp, items };
}

/* text lines (items sharing a baseline) */
function lines(items) {
  const L = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = L.find(l => Math.abs(l.y - it.y) < 2.2);
    if (l) l.items.push(it); else L.push({ y: it.y, items: [it] });
  }
  for (const l of L) { l.items.sort((a, b) => a.x - b.x); l.text = l.items.map(i => i.s).join(' '); }
  return L;
}

export async function loadPdf(bytes) { return pdfjs.getDocument({ data: bytes }).promise; }

/* ---- layout: question labels, columns, header/footer, section banners ---- */
export async function analyse(doc) {
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p); const { vp, items } = await pageText(page);
    pages.push({ p, page, vp, items, lines: lines(items) });
  }
  // question labels: "Q12." / "12." / "Q.12" at the start of a line
  const LAB = /^Q\.?\s*(\d{1,3})[.):](?:\s|$)/i;
  const labs = [];
  for (const P of pages) for (const it of P.items) {
    const m = it.s.trimStart().match(LAB);
    if (m) labs.push({ n: +m[1], p: P.p, x: it.x, y: it.y, fs: it.fs });
  }
  // keep the longest increasing run 1..N (drops stray "Q3." mentions inside text)
  labs.sort((a, b) => a.p - b.p || a.x - b.x || a.y - b.y);
  // reading order: page, then column (x cluster), then y
  const xs = [...new Set(labs.map(l => Math.round(l.x / 20)))].sort((a, b) => a - b);
  const colX = []; for (const k of xs) { const v = labs.filter(l => Math.round(l.x / 20) === k); if (v.length >= 3) colX.push(Math.min(...v.map(l => l.x))); }
  colX.sort((a, b) => a - b);
  const colOf = x => { let c = 0; for (let i = 0; i < colX.length; i++) if (x >= colX[i] - 12) c = i; return c; };
  for (const l of labs) l.c = colOf(l.x);
  labs.sort((a, b) => a.p - b.p || a.c - b.c || a.y - b.y);
  const seq = []; let want = 1;
  for (const l of labs) if (l.n === want && Math.abs(l.x - colX[l.c]) < 6) { seq.push(l); want++; }
  // header / footer: text in the top / bottom band that repeats on most pages
  const W = pages[0].vp.width, H = pages[0].vp.height;
  // (same text, with digits as #, at the same height on most pages)
  const sig = l => l.text.replace(/\d+/g, '#') + '@' + Math.round(l.y / 3);
  const rep = (sel) => { const cnt = {}; for (const P of pages) for (const t of new Set(P.lines.filter(sel).map(sig))) cnt[t] = (cnt[t] || 0) + 1; return new Set(Object.keys(cnt).filter(k => cnt[k] >= Math.max(2, pages.length * 0.5))); };
  const headT = rep(l => l.y < H * 0.08), footT = rep(l => l.y > H * 0.9);
  for (const P of pages) {
    const hl = P.lines.filter(l => l.y < H * 0.08 && headT.has(sig(l)));
    const fl = P.lines.filter(l => l.y > H * 0.9 && footT.has(sig(l)));
    P.top = hl.length ? Math.max(...hl.map(l => l.y)) + 6 : 24;
    P.bot = fl.length ? Math.min(...fl.map(l => l.y - Math.max(...l.items.map(i => i.fs)))) - 6 : H - 24;
    // section banners ("PHYSICS – SECTION A") are hard stops; they also tell the subject/section
    P.stops = [];
    for (const l of P.lines) {
      if (!/SECTION/i.test(l.text) || l.y <= P.top || l.y >= P.bot) continue;
      // a page line can join text from both columns at the same height: read each column's part on its own
      for (let c = 0; c < Math.max(1, colX.length); c++) {
        const its = colX.length > 1 ? l.items.filter(i => colOf(i.x) === c) : l.items;
        const t = its.map(i => i.s).join(' ');
        if (!its.length || !/SECTION\s*[-–—]?\s*[AB]\b/i.test(t)) continue;
        const sub = (SUBJ.find(([, re]) => re.test(t)) || [null])[0];
        const sec = /SECTION\s*[-–—]?\s*B/i.test(t) ? 'B' : 'A';
        P.stops.push({ c: colOf(its[0].x), y: l.y - Math.max(...its.map(i => i.fs)) - 4, base: l.y, sub, sec, x: its[0].x });
      }
    }
  }
  const colL = colX.map(x => x - 8);
  // full-width blocks (title, instructions) above the two columns: columns start below them
  if (colX.length > 1) {
    const gut = colX[1] - 12;
    for (const P of pages) {
      const cross = P.items.filter(it => it.y > P.top + 2 && it.y < P.bot && it.x < gut && it.x + it.w > gut + 4);
      const above = cross.filter(it => it.y < H * 0.45), below = cross.filter(it => it.y >= H * 0.45);
      P.colTop = above.length ? Math.max(...above.map(it => it.y)) + 12 : P.top;
      // full-width text lower on the page (e.g. "All the Best") ends both columns there
      for (const it of below) for (let c = 0; c < colX.length; c++) P.stops.push({ c, y: it.y - it.fs - 10, base: it.y, x: colX[c], end: true });
    }
  } else for (const P of pages) P.colTop = P.top;
  const colR = colX.map((x, i) => i + 1 < colX.length ? colX[i + 1] - 10 : W - 14);
  return { pages, seq, colX, colL, colR, W, H };
}

/* ---- segments: each question as a list of [page, x0, y0, x1, y1] boxes in PDF points ---- */
/* text typed onto the paper afterwards with a PDF editor (e.g. a student's answers): an office font such as Arial on a
   paper whose own text is set in a different family; these are painted out before the questions are cut */
export async function findAdded(A) {
  const fam = {}, per = [];
  for (const P of A.pages) {
    await P.page.getOperatorList();   // loads the page's fonts so their real names are known
    const tc = await P.page.getTextContent();
    for (const it of tc.items) {
      if (!it.str.trim()) continue;
      let name = ''; try { name = P.page.commonObjs.get(it.fontName)?.name || ''; } catch (e) { }
      const f = name.replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0];
      fam[f] = (fam[f] || 0) + it.str.length;
      per.push({ P, f, it });
    }
  }
  const main = Object.entries(fam).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const OFFICE = /^(Arial|Helvetica|Calibri|Segoe|Verdana|Tahoma|ArialMT)/i;
  let n = 0;
  for (const { P, f, it } of per) {
    if (!OFFICE.test(f) || OFFICE.test(main)) continue;
    const fs = Math.hypot(it.transform[2], it.transform[3]) || 10;
    (P.added = P.added || []).push({ x: it.transform[4], y: P.vp.height - it.transform[5], w: it.width, fs }); n++;
  }
  return { main, added: n };
}

export function regions(A) {
  const { pages, seq, colL, colR } = A;
  const nc = colL.length;
  const markers = (p, c) => [
    ...seq.filter(l => l.p === p && l.c === c).map(l => ({ y: l.y - l.fs - 3, lab: l })),
    ...pages[p - 1].stops.filter(s => s.c === c || (s.x < colL[c] + 5 && c === 0)).map(s => ({ y: s.y, stop: s })),
  ].sort((a, b) => a.y - b.y);
  // subject / section by reading order of banners
  const order = []; for (const P of pages) for (let c = 0; c < nc; c++) for (const m of markers(P.p, c)) order.push({ p: P.p, c, ...m });
  let sub = null, sec = 'A';
  const out = [];
  for (const m of order) {
    if (m.stop) { if (m.stop.end) continue; if (m.stop.sub) sub = m.stop.sub; sec = m.stop.sec; continue; }
    const l = m.lab, segs = [];
    let p = l.p, c = l.c, y0 = m.y;
    const above = pages[p - 1].stops.filter(s => !s.end && (s.c === c) && s.base < l.y && l.y - s.base < 30);
    if (above.length) y0 = Math.max(y0, Math.max(...above.map(s => s.base)) + 4);   // just below a section banner
    for (let guard = 0; guard < 6; guard++) {
      const P = pages[p - 1];
      const nxt = markers(p, c).find(k => k.y > y0 + 2);
      if (nxt) { segs.push([p, colL[c], y0, colR[c], nxt.y]); break; }
      segs.push([p, colL[c], y0, colR[c], P.bot]);
      c++; if (c >= nc) { c = 0; p++; } if (p > pages.length) break;
      y0 = pages[p - 1].colTop;
      const first = markers(p, c)[0];
      if (first && first.y <= y0 + 4) break;   // next column starts with a new question / banner
    }
    out.push({ n: l.n, sub, sec, segs });
  }
  return out;
}

/* ---- render: crop, trim blank rows, stitch segments; annotations (pen marks) left out ---- */
export async function renderQuestions(A, R, { scale = 3, onProgress } = {}) {
  const cache = new Map();
  const pageCanvas = async p => {
    if (cache.has(p)) return cache.get(p);
    const P = A.pages[p - 1]; const vp = P.page.getViewport({ scale });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await P.page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
    for (const it of P.added || []) { ctx.fillStyle = '#fff'; ctx.fillRect((it.x - 1) * scale, (it.y - it.fs * 0.9) * scale, (it.w + 2) * scale, it.fs * 1.15 * scale); }
    cache.set(p, cv); if (cache.size > 3) cache.delete(cache.keys().next().value);
    return cv;
  };
  // a row is empty if it is all white, or decoration: a solid fill / full-width rule / box edge (no text in it)
  const blank = (d, w, row) => {
    let dark = 0, sum = 0, sq = 0, mn = 255, runs = 0, prev = false;
    for (let x = 0; x < w; x++) {
      const i = (row * w + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      const k = v < 235; if (k) dark++; if (k && !prev) runs++; prev = k;
      sum += v; sq += v * v; if (v < mn) mn = v;
    }
    if (!dark || (dark <= 6 && mn > 190)) return true;   // white, or only the faint side edges of a box
    if (dark > 0.6 * w && runs <= 2) return true;       // a solid bar or rule (banner edge, box border)
    const mean = sum / w, sd = Math.sqrt(Math.max(0, sq / w - mean * mean));
    return dark > 0.85 * w || (sd < 6 && dark > 0.3 * w);
  };
  const adj = new Map();   // "p|x0|y" of a label's start -> y moved up to the white gap above it
  for (const q of R) {
    const [p, x0, y0, x1] = q.segs[0]; const cv = await pageCanvas(p);
    const sx = Math.floor(x0 * scale), sw = Math.ceil((x1 - x0) * scale);
    let y = Math.floor(y0 * scale); const lim = y - Math.round(28 * scale);
    const rowBlank = yy => { const d = cv.getContext('2d').getImageData(sx, yy, sw, 1).data; return blank(d, sw, 0); };
    if (!rowBlank(y)) { while (y > lim && !rowBlank(y)) y--; adj.set(`${p}|${x0}|${y0}`, y / scale); }
  }
  const fixY = (p, x0, y) => adj.get(`${p}|${x0}|${y}`) ?? y;
  for (const q of R) q.segs = q.segs.map(([p, x0, y0, x1, y1], i) => [p, x0, i === 0 ? fixY(p, x0, y0) : y0, x1, fixY(p, x0, y1)]);
  const results = [];
  for (const [qi, q] of R.entries()) {
    const parts = [];
    for (const [p, x0, y0, x1, y1] of q.segs) {
      const cv = await pageCanvas(p);
      const sx = Math.max(0, Math.floor(x0 * scale)), sy = Math.max(0, Math.floor(y0 * scale));
      const sw = Math.min(cv.width - sx, Math.ceil((x1 - x0) * scale)), sh = Math.min(cv.height - sy, Math.ceil((y1 - y0) * scale));
      if (sw < 4 || sh < 4) continue;
      const d = cv.getContext('2d').getImageData(sx, sy, sw, sh).data;
      let t = 0, b = sh - 1; while (t < sh && blank(d, sw, t)) t++; while (b > t && blank(d, sw, b)) b--;
      if (b - t < 3) continue;
      let r = 0;   // right-most inked pixel (whitespace on the right is cut so every question is set at the same size)
      for (let y = t; y <= b; y += 2) for (let x = sw - 1; x > r; x--) { const i = (y * sw + x) * 4; if (d[i] < 225 || d[i + 1] < 225 || d[i + 2] < 225) { r = x; break; } }
      parts.push({ cv, sx, sy: sy + t, sw: Math.min(sw, r + 3), sh: b - t + 1 });
    }
    const gap = Math.round(6 * scale), pad = Math.round(4 * scale);
    const w = Math.max(...parts.map(s => s.sw)) + 2 * pad, h = parts.reduce((a, s) => a + s.sh, 0) + gap * (parts.length - 1) + 2 * pad;
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const o = out.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, w, h);
    let y = pad; for (const s of parts) { o.drawImage(s.cv, s.sx, s.sy, s.sw, s.sh, pad, y, s.sw, s.sh); y += s.sh + gap; }
    const blob = await new Promise(r => out.toBlob(r, 'image/webp', 0.92));
    results.push({ n: q.n, sub: q.sub, sec: q.sec, type: q.sec === 'B' ? 'num' : 'mcq', w, h, scale, blob, url: URL.createObjectURL(blob) });
    onProgress && onProgress(qi + 1, R.length);
  }
  return results;
}

/* ---- answer key: the "Q / Ans" table (any PDF), cross-checked with "Ans: (n)" lines under each solution ---- */
export async function answerKey(doc) {
  const key = {}, perSol = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p); const { items } = await pageText(page);
    const L = lines(items);
    for (let i = 0; i < L.length; i++) {
      const head = L[i].items[0].s.trim();
      if (head === 'Q') {
        const qs = L[i].items.slice(1).flatMap(it => it.s.trim().split(/\s+/).map((s, k, arr) => ({ s, x: it.x + (it.w * k) / arr.length }))).filter(o => /^\d+$/.test(o.s));
        const a = L.slice(i + 1, i + 3).find(l => l.items[0].s.trim() === 'Ans');
        if (!a) continue;
        const vs = a.items.slice(1).flatMap(it => it.s.trim().split(/\s+/).map((s, k, arr) => ({ s, x: it.x + (it.w * k) / arr.length + it.w / arr.length / 2 })));
        for (const v of vs) {   // nearest question number by x centre
          let best = null; for (const q of qs) { const d = Math.abs(q.x - v.x); if (!best || d < best.d) best = { d, q }; }
          if (best) key[+best.q.s] = v.s;
        }
      }
      for (const it of L[i].items) { const m = it.s.match(/Ans:\s*\(?\s*([-\d.]+)\s*\)?/); if (m) perSol.push(m[1]); }
    }
  }
  return { key, perSol };
}

/* Short "key idea" of each question's solution, read from the detailed-solutions PDF (for the result emails).
   The text after "Solution" up to the next "Qn." label; the first sentence or two, joined the way it is printed. */
function joinItems(items) {
  let s = '', prev = null;
  for (const it of items) {
    if (prev) { const gap = it.x - (prev.x + prev.w); s += gap > 0.18 * Math.min(prev.fs, it.fs) ? ' ' : ''; }
    s += it.s; prev = it;
  }
  return s;
}
export async function solutionNotes(doc) {
  const LAB = /^Q\.?\s*(\d{1,3})[.):](?:\s|$)/;
  const all = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p); const { vp, items } = await pageText(page);
    const L = lines(items).filter(l => l.y > vp.height * 0.06 && l.y < vp.height * 0.93);   // drop running header / footer
    for (const l of L) all.push(joinItems(l.items).replace(/\s+/g, ' ').trim());
  }
  const notes = {}; let q = null, inSol = false, buf = [];
  const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
  const tidy = t => t.replace(/\s*−+−*→/g, ' →').replace(/\s*––\s*/g, '=').replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(')
    .replace(/(^|[\s(–\-=/])((?:[A-Z][a-z]?\d*|\(|\)\d*)+)(?=[\s,.;:)=–\-/]|$)/g, (m0, pre, tok) => /[A-Z][a-z]?\d|\)\d/.test(tok) ? pre + tok.replace(/([A-Za-z)])(\d+)/g, (x, a, d) => a + [...d].map(c => SUB[c]).join('')) : m0)
    .replace(/^[^A-Za-z0-9(]+/, '').trim();
  const words = l => (l.match(/[a-z]{3,}/g) || []).length;
  const flush = () => {
    if (q == null || !buf.length) return;
    let t = tidy(buf.filter(l => words(l) >= 2).join(' '));
    const sents = t.match(/(?:[^.!?]|[.!?](?!\s|$))+(?:[.!?]+|$)/g) || [t];   // a '.' inside a number (pKa 3.9) or 'e.g.' does not end the sentence
    let out = ''; for (const x of sents) { out += x; if (out.trim().length >= 60) break; }
    out = out.trim(); if (out.length > 240) out = out.slice(0, 237).replace(/\s+\S*$/, '') + '…';
    if (out) notes[q] = out;
  };
  for (const s of all) {
    const m = s.match(LAB);
    if (m) { flush(); q = +m[1]; inSol = false; buf = []; continue; }
    if (q == null) continue;
    if (/^Solution\b/.test(s)) { inSol = true; const rest = s.replace(/^Solution\b/, '').replace(/Ans:\s*\(?[^)\s]*\)?/, '').trim(); if (rest) buf.push(rest); continue; }
    if (inSol) { if (/^(CHEMISTRY|PHYSICS|MATHEMATICS)\b.*SOLUTIONS/i.test(s)) continue; buf.push(s.replace(/Ans:\s*\(?[^)\s]*\)?/, '').trim()); }
  }
  flush();
  return notes;
}
