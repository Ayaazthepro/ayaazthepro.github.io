/* Teacher Desk: upload a paper (+ solutions) PDF -> questions + answer key -> check -> schedule -> publish.
   Until Firebase is connected, publishing saves the test on this device (IndexedDB) for a test run. */
import * as P from './paperproc.js?v=3860a0eb';
import { putTest, allTests, delTest, getTest, syncIndex } from './store.js?v=3860a0eb';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SUBN = { p: 'Physics', c: 'Chemistry', m: 'Mathematics' };
const APP = $('#app');
let TAB = 'tests', W = null;

function shell(body) {
  APP.innerHTML = `<div class="dk-top"><div class="logo"><b>THETA ACADEMY</b><span>Teacher Desk · CBT mocks</span></div>
    <div class="who"><span>Firebase sign-in not connected yet</span><span class="pill warn">Saving tests on this laptop</span></div></div>
    <div class="dk-nav">${[['tests', 'Tests'], ['new', '+ New test'], ['results', 'Results'], ['students', 'Students']].map(([k, l]) => `<button data-t="${k}" class="${TAB === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="dk">${body}</div>`;
  $$('.dk-nav [data-t]').forEach(b => b.onclick = () => { TAB = b.dataset.t; if (TAB === 'new' && !W) W = { step: 1 }; render(); });
}
async function render() {
  if (TAB === 'tests') return testsTab();
  if (TAB === 'new') return newTab();
  if (TAB === 'results') return resultsTab();
  if (TAB === 'students') return studentsTab();
}

/* ---------------- Tests ---------------- */
async function testsTab() {
  const list = (await allTests()).sort((a, b) => (a.pack.startAt || '').localeCompare(b.pack.startAt || ''));
  syncIndex(list);
  const rel = id => { try { return localStorage.getItem('cbt.rel.' + id) === '1'; } catch (e) { return false; } };
  shell(`<div class="card"><h2>Your tests</h2>
    ${list.length ? `<table class="tl"><tr><th>Test</th><th>Date &amp; time</th><th>Questions</th><th>Start code</th><th>Answer key</th><th></th></tr>
    ${list.map(t => { const p = t.pack; const d = p.startAt ? new Date(p.startAt) : null; const r = p.keyRelease === 'instant' || rel(t.id);
      return `<tr><td><b>${esc(p.title)}</b><div class="note">${esc(p.subtitle || '')}</div></td>
      <td>${d ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + '<br>' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}<div class="note">${p.duration} min</div></td>
      <td>${p.questions.length}</td><td><b style="font:800 16px ui-monospace,monospace;letter-spacing:2px;color:var(--blue)">${esc(p.startCode)}</b></td>
      <td>${r ? '<span class="pill ok">Released</span>' : '<span class="pill">Hidden</span>'}<div class="note">${p.keyRelease === 'instant' ? 'shown right after submitting' : p.keyRelease === 'end' ? 'shown after the test window ends' : 'you release it'}</div></td>
      <td>${p.keyRelease !== 'instant' ? `<button class="btn ${r ? '' : 'g'}" data-rel="${t.id}">${r ? 'Hide key' : 'Release key'}</button>` : ''}
        <button class="btn b" data-run="${t.id}">Test run</button><button class="btn" data-del="${t.id}">Delete</button></td></tr>`; }).join('')}</table>`
      : `<div class="empty">No tests yet. Press <b>+ New test</b> to upload a paper.</div>`}
    <div class="info">Students will see published tests in their app once Firebase is connected. For now a published test is kept on this laptop, so you can test-run it here.</div></div>`);
  $$('[data-rel]').forEach(b => b.onclick = () => { const k = 'cbt.rel.' + b.dataset.rel; try { localStorage.setItem(k, localStorage.getItem(k) === '1' ? '0' : '1'); } catch (e) { } render(); });
  $$('[data-run]').forEach(b => b.onclick = () => { location.href = `./?local=${encodeURIComponent(b.dataset.run)}&preview=1`; });
  $$('[data-del]').forEach(b => b.onclick = async () => { await delTest(b.dataset.del); render(); });
}

/* ---------------- New test ---------------- */
function steps(n) {
  const S = ['1 · Upload PDFs', '2 · Read the paper', '3 · Check questions & key', '4 · Schedule & publish'];
  return `<div class="steps">${S.map((s, i) => `<span class="${i + 1 === n ? 'on' : i + 1 < n ? 'done' : ''}">${s}</span>`).join('')}</div>`;
}
function newTab() {
  if (!W) W = { step: 1 };
  if (W.step === 1) return upload();
  if (W.step === 3) return check();
  if (W.step === 4) return schedule();
  if (W.step === 5) return published();
}
function upload() {
  shell(`${steps(1)}<div class="card"><h2>Upload the paper</h2>
    <p class="note">Use the PDFs exactly as your Claude makes them. Pen marks or typed answers on the PDF are removed automatically.</p>
    <div class="drops">
      <div class="drop ${W.paper ? 'got' : ''}" id="dp"><div class="ic">📄</div><b>Question paper PDF</b><span class="note">Click or drop the file here</span><div class="fn">${W.paper ? '✓ ' + esc(W.paper.name) : ''}</div><input type="file" id="fp" accept="application/pdf" hidden></div>
      <div class="drop ${W.sol ? 'got' : ''}" id="ds"><div class="ic">✅</div><b>Solutions / answer key PDF</b><span class="note">Optional: you can type the key instead</span><div class="fn">${W.sol ? '✓ ' + esc(W.sol.name) : ''}</div><input type="file" id="fs" accept="application/pdf" hidden></div>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:16px"><button class="btn b big" id="go" ${W.paper ? '' : 'disabled'}>Read the paper →</button></div></div>`);
  const wire = (dz, inp, key) => {
    $(dz).onclick = () => $(inp).click();
    $(inp).onchange = e => { if (e.target.files[0]) { W[key] = e.target.files[0]; upload(); } };
    $(dz).ondragover = e => { e.preventDefault(); $(dz).classList.add('over'); };
    $(dz).ondragleave = () => $(dz).classList.remove('over');
    $(dz).ondrop = e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { W[key] = f; upload(); } };
  };
  wire('#dp', '#fp', 'paper'); wire('#ds', '#fs', 'sol');
  $('#go').onclick = processPaper;
}
async function processPaper() {
  W.step = 2;
  shell(`${steps(2)}<div class="card"><h2>Reading the paper…</h2><div class="plog" id="lg"></div><div class="prog"><i id="pb"></i></div></div>`);
  const lg = t => { $('#lg').insertAdjacentHTML('beforeend', `<div>${t}</div>`); };
  try {
    const doc = await P.loadPdf(new Uint8Array(await W.paper.arrayBuffer()));
    lg(`<span class="ok">✓</span> Opened <b>${esc(W.paper.name)}</b> — ${doc.numPages} pages`);
    const A = await P.analyse(doc);
    const AD = await P.findAdded(A);
    const R = P.regions(A);
    const cnt = s => R.filter(r => r.sub === s).length;
    lg(`<span class="ok">✓</span> Found <b>${R.length} questions</b> — Physics ${cnt('p')}, Chemistry ${cnt('c')}, Mathematics ${cnt('m')} (Section B numericals: ${R.filter(r => r.sec === 'B').length})`);
    if (AD.added) lg(`<span class="ok">✓</span> Removed ${AD.added} answers typed onto the PDF, and all pen marks`);
    lg(`Cutting out each question exactly as printed… <span id="cq">0</span> / ${R.length}`);
    const Q = await P.renderQuestions(A, R, { scale: 3, onProgress: (d, n) => { $('#cq').textContent = d; $('#pb').style.width = (100 * d / n) + '%'; } });
    lg(`<span class="ok">✓</span> All ${Q.length} questions ready`);
    let key = {};
    if (W.sol) {
      const sdoc = await P.loadPdf(new Uint8Array(await W.sol.arrayBuffer()));
      const K = await P.answerKey(sdoc);
      key = K.key;
      const agree = Object.keys(key).length && K.perSol.length === Object.keys(key).length ? K.perSol.every((v, i) => String(key[i + 1]) === String(v)) : null;
      lg(`<span class="ok">✓</span> Answer key read: <b>${Object.keys(key).length} / ${Q.length}</b>${agree ? ' — matches every "Ans:" line in the solutions' : ''}`);
    } else lg('No solutions PDF: type the key in the next step.');
    W.qs = Q; W.key = key; W.title = W.paper.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\bPaper\b/i, '').trim();
    setTimeout(() => { W.step = 3; render(); }, 900);
  } catch (e) { lg(`<span style="color:var(--red);font-weight:700">Could not read this PDF: ${esc(e.message)}</span>`); }
}
const keyBad = (q, k) => k == null || k === '' ? 'missing' : q.type === 'mcq' && !/^[1-4](\s*[|,]\s*[1-4])*$|^BONUS$/i.test(String(k)) ? 'MCQ key must be 1–4' : q.type === 'num' && !/^-?\d+(\.\d+)?(\s*(\||,|TO)\s*-?\d+(\.\d+)?)*$|^BONUS$/i.test(String(k)) ? 'not a number' : '';
function check() {
  const qs = W.qs, k = W.key;
  const bad = qs.filter(q => keyBad(q, k[q.n]));
  shell(`${steps(3)}<div class="card"><h2>Check the questions and key</h2>
    <div class="sumrow"><div><b>${qs.length}</b>questions</div>${['p', 'c', 'm'].map(s => `<div><b>${qs.filter(q => q.sub === s).length}</b>${SUBN[s]}</div>`).join('')}
      <div><b>${qs.filter(q => q.type === 'num').length}</b>numericals</div><div><b style="color:${bad.length ? 'var(--orange)' : 'var(--green)'}">${qs.length - bad.length} / ${qs.length}</b>answer keys OK</div></div>
    <p class="note">Tap a question to see it full size. Fix a subject, section or key here; type <b>BONUS</b> to give everyone the marks.</p>
    <div class="qgrid">${qs.map((q, i) => `<div class="qc ${keyBad(q, k[q.n]) ? 'flag' : ''}"><div class="th" data-z="${i}"><img src="${q.url}" alt=""></div>
      <div class="meta"><b>Q${q.n}</b><select data-f="sub" data-i="${i}">${['p', 'c', 'm'].map(s => `<option value="${s}" ${q.sub === s ? 'selected' : ''}>${SUBN[s]}</option>`).join('')}</select>
      <select data-f="sec" data-i="${i}"><option value="A" ${q.sec === 'A' ? 'selected' : ''}>MCQ</option><option value="B" ${q.sec === 'B' ? 'selected' : ''}>Numerical</option></select>
      <input data-k="${q.n}" value="${esc(k[q.n] ?? '')}" placeholder="key" title="${esc(keyBad(q, k[q.n]))}"></div></div>`).join('')}</div>
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px"><button class="btn" id="back">← Upload again</button><button class="btn b big" id="next">Next: schedule →</button></div></div>`);
  $$('[data-z]').forEach(d => d.onclick = () => zoom(qs[+d.dataset.z]));
  $$('select[data-f]').forEach(s => s.onchange = () => { const q = qs[+s.dataset.i]; q[s.dataset.f] = s.value; q.type = q.sec === 'B' ? 'num' : 'mcq'; check(); });
  $$('input[data-k]').forEach(inp => inp.onchange = () => { const v = inp.value.trim(); if (v) W.key[inp.dataset.k] = v.toUpperCase() === 'BONUS' ? 'BONUS' : v; else delete W.key[inp.dataset.k]; check(); });
  $('#back').onclick = () => { W = { step: 1 }; render(); };
  $('#next').onclick = () => {
    const b = W.qs.filter(q => keyBad(q, W.key[q.n]));
    if (b.length && !confirm(`${b.length} question(s) have no valid key (e.g. Q${b[0].n}). Continue anyway?`)) return;
    W.step = 4; try { localStorage.setItem('cbt.teacher', '1'); } catch (e) { }
render();
  };
}
function zoom(q) {
  const d = document.createElement('div'); d.className = 'ov zoomov';
  d.innerHTML = `<div class="dlg" style="max-width:760px"><h2>Question ${q.n} · ${SUBN[q.sub]} · ${q.type === 'num' ? 'Numerical' : 'MCQ'}</h2><img src="${q.url}" alt=""><div class="acts"><button class="btn b">Close</button></div></div>`;
  d.onclick = e => { if (e.target === d || e.target.tagName === 'BUTTON') d.remove(); };
  document.body.appendChild(d);
}
const code6 = () => String(Math.floor(100000 + Math.random() * 900000));
function schedule() {
  if (!W.code) W.code = code6();
  const t = new Date(Date.now() + 86400000); t.setHours(9, 0, 0, 0);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  shell(`${steps(4)}<div class="card"><h2>Schedule and publish</h2>
    <div class="form">
      <label>Test name<input id="ti" value="${esc(W.title || 'Full Syllabus Test')}"></label>
      <label>Batch<input id="ba" value="B3"></label>
      <label>Date<input id="dt" type="date" value="${iso(t)}"></label>
      <label>Start time<input id="tm" type="time" value="09:00"></label>
      <label>Duration (minutes)<input id="du" type="number" value="180" min="10" max="300"></label>
      <label>Late start allowed until (minutes after start)<input id="lt" type="number" value="15" min="0" max="120"></label>
      <label>Leave-screen warnings before auto-submit<input id="lv" type="number" value="3" min="0" max="10"></label>
      <label>Airplane mode<select id="ap"><option value="1">Required for the whole test</option><option value="0">Not required</option></select></label>
    </div>
    <h3 style="margin-top:18px">When do students see the answer key and their score?</h3>
    <div class="radio">
      <label><input type="radio" name="kr" value="manual" checked> When I press <b>Release key</b> (recommended)</label>
      <label><input type="radio" name="kr" value="end"> Automatically when the test window ends</label>
      <label><input type="radio" name="kr" value="instant"> Immediately after each student submits</label>
    </div>
    <h3 style="margin-top:18px">Start code</h3>
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><span class="code" id="cd">${W.code}</span><button class="btn" id="rg">New code</button>
      <span class="note">Read it out in class at the start time. The paper stays locked on students' phones and laptops until they type it.</span></div>
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px"><button class="btn" id="back">← Back to check</button><button class="btn g big" id="pub">Publish test</button></div></div>`);
  $('#rg').onclick = () => { W.code = code6(); $('#cd').textContent = W.code; };
  $('#back').onclick = () => { W.step = 3; render(); };
  $('#pub').onclick = async () => {
    const start = new Date(`${$('#dt').value}T${$('#tm').value}`);
    const id = 'local-' + Date.now().toString(36);
    const images = {}; for (const q of W.qs) images[q.n] = q.blob;
    const pack = { id, title: $('#ti').value.trim() || 'Test', subtitle: `Theta Academy · Batch ${$('#ba').value.trim()} · ${start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`,
      duration: +$('#du').value || 180, maxMarks: W.qs.length * 4, startAt: start.toISOString(), lateMin: +$('#lt').value || 0, startCode: W.code,
      keyRelease: $$('[name=kr]').find(r => r.checked).value, marking: { mcq: [4, -1], num: [4, -1] },
      rules: { requireOffline: $('#ap').value === '1', maxLeaves: +$('#lv').value || 0, netGrace: 10 },
      key: Object.fromEntries(W.qs.map(q => [q.n, W.key[q.n] ?? null])),
      questions: W.qs.map(q => ({ n: q.n, sub: q.sub, sec: q.sec, type: q.type, img: 'q' + q.n, w: q.w, h: q.h, scale: q.scale })) };
    await putTest({ id, pack, images, created: Date.now() });
    syncIndex(await allTests());
    W.step = 5; W.pubId = id; W.pack = pack; try { localStorage.setItem('cbt.teacher', '1'); } catch (e) { }
render();
  };
}
function published() {
  const p = W.pack, d = new Date(p.startAt);
  shell(`${steps(5)}<div class="card" style="text-align:center"><div style="font-size:46px">✅</div><h2>Published: ${esc(p.title)}</h2>
    <p>${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${p.duration} min · ${p.questions.length} questions</p>
    <p class="note">Start code to read out in class</p><span class="code">${esc(p.startCode)}</span>
    <div style="display:flex;gap:10px;justify-content:center;margin-top:20px;flex-wrap:wrap"><button class="btn b big" id="run">Test run this paper</button><button class="btn big" id="all">Go to Tests</button><button class="btn big" id="another">Upload another</button></div>
    <div class="info" style="text-align:left">Saved on this laptop. Once Firebase is connected, Publish uploads the locked paper so every approved student sees it in their app and calendar.</div></div>`);
  $('#run').onclick = () => { location.href = `./?local=${encodeURIComponent(W.pubId)}&preview=1`; };
  $('#all').onclick = () => { W = null; TAB = 'tests'; render(); };
  $('#another').onclick = () => { W = { step: 1 }; render(); };
}

/* ---------------- Results / Students ---------------- */
async function resultsTab() {
  const tests = await allTests(); const ids = new Set(tests.map(t => t.id));
  let rows = []; try { rows = JSON.parse(localStorage.getItem('cbt.results') || '[]').filter(r => ids.has(r.id)); } catch (e) { }
  shell(`<div class="card"><h2>Results</h2><p class="note">Test runs taken on this laptop. Students' results appear here, ranked, once Firebase is connected.</p>
    ${rows.length ? `<table class="tl"><tr><th>Test</th><th>Candidate</th><th>Score</th><th>Physics</th><th>Chemistry</th><th>Maths</th><th>Attempted</th><th>Time</th><th>Warnings</th></tr>
    ${rows.map(r => `<tr><td>${esc(r.title)}<div class="note">${new Date(r.date).toLocaleString()}</div></td><td>${esc(r.name || '—')}</td><td><b>${r.score ?? '—'}</b> / ${r.max}</td>
      ${['p', 'c', 'm'].map(s => `<td>${r.bySub && r.bySub[s] ? r.bySub[s].marks : '—'}</td>`).join('')}<td>${r.attempted}</td><td>${Math.round(r.used / 60)} min</td>
      <td>${r.leaves ? `<span class="pill bad">${r.leaves}</span>` : '0'}${r.reason === 'internet' || r.reason === 'left' ? '<div class="note" style="color:var(--red)">auto-submitted</div>' : ''}</td></tr>`).join('')}</table>`
      : `<div class="empty">No results yet. Test-run a paper from the Tests tab.</div>`}</div>`);
}
function studentsTab() {
  shell(`<div class="card"><h2>Students</h2>
    <p>Students sign in with their Google account in the app. Each new sign-in shows up here as <span class="pill warn">Waiting</span>; press <b>Approve</b> once, and they can see your tests from then on.</p>
    <table class="tl"><tr><th>Name</th><th>Email</th><th>Batch</th><th>Status</th><th>Mocks taken</th><th></th></tr><tr><td colspan="6" class="empty">Appears once Firebase sign-in is connected.</td></tr></table></div>`);
}

try { localStorage.setItem('cbt.teacher', '1'); } catch (e) { }
render();
