/* Theta CBT — NTA-style JEE Main test player.
   A test is a "paper pack": pack.json (questions as images cut from the teacher's PDF, sections, marking, rules, key)
   + one image per question. Everything is downloaded into this device's cache before the test, so the test runs with
   airplane mode on. Responses are kept on the device every second (a crash or reload resumes the test). */
import { unlock } from './paperlock.js?v=ca5d0e49';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const QS = new URLSearchParams(location.search);
const SUBN = { p: 'Physics', c: 'Chemistry', m: 'Mathematics' };
const APP = $('#app');
let PACK, BASE, ATT, IMG = {}, DRAFT = null, CUR = 0, TICK = null, SHOWN_AT = 0;
const LSK = id => 'cbt.att.' + id;
const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const showCode = c => { c = normCode(c); return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c; };
const isPhone = () => matchMedia('(max-width:900px)').matches;

/* ---------- storage ---------- */
const save = () => { try { if (ATT) ATT.ts = Date.now(); localStorage.setItem(LSK(PACK.id), JSON.stringify(ATT)); } catch (e) { } };
const loadAtt = () => { try { return JSON.parse(localStorage.getItem(LSK(PACK.id)) || 'null'); } catch (e) { return null; } };
const log = (type, detail, bad = false, extra) => { if (ATT.log.length < 3000) ATT.log.push(Object.assign({ t: Date.now(), type, detail, bad }, extra || {})); save(); };   // extra: secs (time away), counted (chance used), net ('on'/'off'), q (question number)

/* ---------- loading the pack into the device cache ---------- */
let LOCALIMG = null, CLOUD = null;
const meCache = () => { try { return JSON.parse(localStorage.getItem('fb.me') || 'null'); } catch (e) { return null; } };
async function cloudPack(id) {
  const FB = await import('../fb/fb.js?v=e8848167');
  const store = await import('./store.js?v=ca5d0e49');
  const u = await FB.ready();
  if (!u) throw new Error('Sign in to the app first, then open this test from Mock test.');
  let meta = null;
  if (navigator.onLine) { try { meta = await FB.testMeta(id); } catch (e) { if (e.code === 'permission-denied') throw new Error('This test is not for your batch, or you were removed from the batch. Ask your teacher.'); } }
  const cached = await store.getCloud(id).catch(() => null);
  if (meta) await store.putCloud({ id, meta, cipher: cached && cached.meta && cached.meta.iv === meta.iv ? cached.cipher : null, code: cached && cached.meta && cached.meta.iv === meta.iv ? cached.code || null : null }).catch(() => { });
  else if (cached) meta = cached.meta;
  if (!meta) throw new Error(navigator.onLine ? 'This test is not available.' : 'You are offline. Connect to the internet once to open this test.');
  const preview = !!QS.get('preview');
  PACK = { id: preview ? 'prev-' + id : id, title: meta.title, subtitle: meta.subtitle, duration: meta.duration, maxMarks: meta.maxMarks, startAt: new Date(meta.startAt).toISOString(),
    lateMin: meta.lateMin, keyRelease: meta.keyRelease, marking: meta.marking, rules: meta.rules, questions: meta.questions, cloud: true,
    mode: meta.mode || 'fixed', closeAt: meta.closeAt || null, startCode: true, autoCode: false };   // every test opens only with the start code
  const same = cached && cached.meta && cached.meta.iv === meta.iv;
  CLOUD = { FB, store, id, meta, uid: u.uid, cipher: same ? cached.cipher : null, code: same ? cached.code || null : null };
  if (preview) { PACK.preview = true; PACK.demo = true; try { const k = await FB.teacherKey(id); PACK.key = k.key; PACK.previewCode = k.startCode; } catch (e) { } }
  else { try { const k = JSON.parse(localStorage.getItem('cbt.key.' + id) || 'null'); if (k) PACK.key = k; } catch (e) { } }
}
async function unlockPaper(code) {
  const r = await unlock(CLOUD.cipher, CLOUD.meta.salt, CLOUD.meta.iv, code);
  if (!r) return false;
  PACK.questions = r.pack.questions;
  for (const q of PACK.questions) IMG[q.n] = URL.createObjectURL(r.images[q.n]);
  return true;
}
async function getPack() {
  if (QS.get('t')) return cloudPack(QS.get('t'));
  if (QS.get('local')) {   // a test the teacher published on this device (before Firebase)
    const { getTest } = await import('./store.js?v=ca5d0e49');
    const rec = await getTest(QS.get('local'));
    if (!rec) throw new Error('This test is not saved on this device.');
    PACK = rec.pack; LOCALIMG = rec.images;
    if (QS.get('preview')) { PACK.preview = true; PACK.demo = true; }
    return;
  }
  throw new Error('Open your test from Mock test in the app.');
}
async function getImages(onp) {
  if (CLOUD) {
    const n = CLOUD.meta.chunks || 1;
    if (!CLOUD.cipher) {
      if (!PACK.preview && Date.now() < CLOUD.meta.openAt) throw Object.assign(new Error('wait'), { wait: CLOUD.meta.openAt });
      if (!navigator.onLine) throw new Error('You are offline. Connect to the internet to download the paper');
      CLOUD.cipher = await CLOUD.FB.paper(CLOUD.id, n, onp);
      await CLOUD.store.putCloud({ id: CLOUD.id, meta: CLOUD.meta, cipher: CLOUD.cipher, code: CLOUD.code }).catch(() => { });
    } else {
      onp && onp(n, n);
    }
    if (ATT && ATT.code && !Object.keys(IMG).length && !(await unlockPaper(ATT.code))) throw new Error('could not unlock the paper');
    return;
  }
  if (LOCALIMG) { let d = 0; for (const q of PACK.questions) { IMG[q.n] = URL.createObjectURL(LOCALIMG[q.n]); onp && onp(++d, PACK.questions.length); } return; }
  const cache = 'caches' in window ? await caches.open('cbt-pack') : null;
  let done = 0;
  await Promise.all(PACK.questions.map(async q => {
    const u = new URL(q.img, BASE).href;
    let r = cache && await cache.match(u);
    if (!r) { r = await fetch(u); if (!r.ok) throw new Error('Image ' + q.n + ' missing'); if (cache) await cache.put(u, r.clone()); }
    IMG[q.n] = URL.createObjectURL(await r.blob());
    onp && onp(++done, PACK.questions.length);
  }));
}

/* ---------- status & helpers ---------- */
const Q = () => PACK.questions[CUR];
const statusOf = n => {
  if (!ATT.vis[n]) return 'nv';
  const has = ATT.ans[n] != null && ATT.ans[n] !== '';
  return ATT.mark[n] ? (has ? 'amr' : 'mr') : (has ? 'a' : 'na');
};
const subjects = () => [...new Set(PACK.questions.map(q => q.sub))];
const fmt = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`; };
const mmss = s => { s = Math.round(s); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's'; };
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const FS_OK = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
const reqFS = () => { const e = document.documentElement; try { const p = (e.requestFullscreen || e.webkitRequestFullscreen).call(e); return p && p.catch ? p.catch(() => { }) : p; } catch (er) { } };
const exitFS = () => { try { if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { } };
const rules = () => {
  const R = Object.assign({ requireOffline: true, maxLeaves: 5, grace: 30 }, PACK.rules || {});
  if (!R.v && (R.maxLeaves == null || R.maxLeaves === 3)) R.maxLeaves = 5;   // papers published before chances existed used the old default of 3
  R.grace = R.grace || 30; R.netGrace = R.grace; return R;
};
const chancesLeft = () => Math.max(0, rules().maxLeaves - ATT.leaves);
/* one chance used (absence of 30 s or more, internet left on 30 s, or the page reopened after a long gap); true when the test was submitted */
function useChance(kind, what, extra) {
  ATT.leaves++; log(kind, `${what} — chance ${ATT.leaves} of ${rules().maxLeaves} used`, true, Object.assign({ counted: true }, extra || {})); save();
  if (ATT.leaves > rules().maxLeaves) { submit(kind === 'internet' ? 'internet' : 'left'); return true; }
  return false;
}
const marking = t => (PACK.marking || {})[t] || [4, -1];

/* test window: the start time the teacher set, and how late a student may still start */
const whenS = ms => new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function window_() {
  if (!PACK.startAt || PACK.preview) return { open: true };
  if (PACK.mode === 'window') {
    const st = new Date(PACK.startAt).getTime(), now = Date.now();
    if (now < st) return { open: false, msg: `This test opens on ${whenS(st)} — in ${fmt((st - now) / 1000)}.` };
    if (now >= PACK.closeAt) return { open: false, msg: `This test closed on ${whenS(PACK.closeAt)}. Ask your teacher.` };
    return { open: true };
  }
  const st = new Date(PACK.startAt).getTime(), now = Date.now(), late = (PACK.lateMin || 0) * 60000;
  if (now < st) return { open: false, msg: `The test opens at ${new Date(st).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} — in ${fmt((st - now) / 1000)}. You can download the paper now.` };
  if (now > st + late) return { open: false, msg: 'The time to start this test is over. Ask your teacher.' };
  return { open: true };
}
function keyAvail() {
  if (!PACK.key) return false;
  if (PACK.cloud) return true;
  if (PACK.preview || !PACK.keyRelease || PACK.keyRelease === 'instant') return true;
  try { if (localStorage.getItem('cbt.rel.' + PACK.id) === '1') return true; } catch (e) { }
  if (PACK.keyRelease === 'end' && PACK.mode === 'window') return Date.now() > PACK.closeAt;
  if (PACK.keyRelease === 'end' && PACK.startAt) return Date.now() > new Date(PACK.startAt).getTime() + ((PACK.lateMin || 0) + PACK.duration) * 60000;
  return false;
}

/* ================= screens ================= */
async function boot() {
  try { await getPack(); }
  catch (e) { APP.innerHTML = header() + `<div class="page"><div class="card"><h2>Test not available</h2><p>${esc(e.message)}</p><p><a class="btn b" href="../#/mock">← Back to the app</a></p></div></div>`; return; }
  document.title = PACK.title + ' · Theta CBT';
  ATT = loadAtt();
  if (ATT && ATT.submitted) { await getImages().catch(() => { }); return showResult(); }
  if (ATT && ATT.started && !ATT.submitted) return resumeScreen();
  introScreen();
}

function header(extra = '', back = true) {
  return `<div class="hd"><div class="logo"><b>THETA ACADEMY</b><span>Computer Based Test · JEE (Main)</span></div>${extra}${back ? `<a class="btn back2app" href="${PACK && PACK.preview ? 'teacher.html' : '../#/mock'}">← Back to ${PACK && PACK.preview ? 'Teacher Desk' : 'app'}</a>` : ''}</div>`;
}

function introScreen() {
  const R = rules();
  const n = PACK.questions.length, subs = subjects();
  const me = PACK.cloud ? meCache() : null;
  const name = me ? me.name : (() => { try { return localStorage.getItem('cbt.name') || ''; } catch (e) { return ''; } })();
  APP.innerHTML = header() + `<div class="page">
  <div class="card"><h2>${esc(PACK.title)}</h2><div class="note">${esc(PACK.subtitle || '')}</div>
    <div class="score" style="margin-top:12px">
      <div class="k"><small>Questions</small><b>${n}</b></div>
      <div class="k"><small>Duration</small><b>${PACK.duration} min</b></div>
      <div class="k"><small>Maximum marks</small><b>${PACK.maxMarks || n * 4}</b></div>
      <div class="k"><small>Subjects</small><b style="font-size:16px">${subs.map(s => SUBN[s]).join(' · ')}</b></div>
    </div>
    <div class="field" style="margin-top:14px"><label class="note">Candidate name</label><input id="nm" value="${esc(name)}" placeholder="Your full name" maxlength="40" ${me ? 'readonly' : ''}>${me ? `<span class="note">${me.roll ? 'Roll ' + esc(me.roll) + ' · ' : ''}${me.batch ? 'Batch ' + esc(me.batch) + ' · ' : ''}${esc(me.email)}</span>` : ''}</div>
  </div>
  <div class="card ins"><h2>General Instructions</h2>
    <ol>
      <li>The clock is set on the server-side timer at the top right of your screen. When it reaches zero, the test ends by itself; you do not need to submit it.</li>
      <li>The <b>Question Palette</b> on the right shows the status of each question:
        <div class="row"><span class="st nv">1</span> You have not visited the question yet.</div>
        <div class="row"><span class="st na">2</span> You have not answered the question.</div>
        <div class="row"><span class="st a">3</span> You have answered the question.</div>
        <div class="row"><span class="st mr">4</span> You have NOT answered the question, but have marked it for review.</div>
        <div class="row"><span class="st amr">5</span> You have answered the question and marked it for review — <b>it will be evaluated</b>.</div></li>
      <li>An answer is saved only when you press <b>SAVE &amp; NEXT</b> or <b>SAVE &amp; MARK FOR REVIEW</b>. Moving to another question without saving discards the selection.</li>
      <li>Section A of each subject: multiple-choice questions, one correct option, +${marking('mcq')[0]} / ${marking('mcq')[1]}. Section B: numerical answers typed with the on-screen keypad, +${marking('num')[0]} / ${marking('num')[1]}.</li>
    </ol>
    <h3>Rules of this test</h3>
    <ol>
      ${PACK.mode === 'window' && !PACK.preview ? `<li><b>This test is open until ${whenS(PACK.closeAt)}.</b> Start it any time before then. It must be finished by the closing time${PACK.closeAt - Date.now() < PACK.duration * 60000 ? ` — <b style="color:var(--red)">if you start now you get only ${Math.max(0, Math.floor((PACK.closeAt - Date.now()) / 60000))} minutes</b>` : ''}. You get one attempt.</li>` : ''}
      <li><b>You need the start code from your teacher to open the paper.</b>${PACK.mode === 'window' && !PACK.preview ? ' Your teacher shares it in class or on the batch group.' : ' It is given out at the start time.'}</li>
      ${R.requireOffline ? `<li><b>Airplane mode (or Wi-Fi off) must stay on for the whole test.</b> If the internet comes back, switch it off again within ${R.grace} seconds.</li>` : ''}
      <li>The test runs in full screen. <b>You have ${R.maxLeaves} chances.</b> Leaving the test screen (another app, a phone call, minimising, locking the screen)${R.requireOffline ? ' or turning the internet on' : ''} for <b>under ${R.grace} seconds</b> only gives a warning. ${R.grace} seconds or more uses one chance. Once all ${R.maxLeaves} are used, the next one <b>submits the test automatically</b>. The clock never stops, and every exit is recorded for your teacher.</li>
      <li>Copying, right-click, printing and screenshots are disabled. Do not refresh or close this page; if the device restarts, open the test again and it resumes where you stopped (the clock keeps running).</li>
    </ol>
    <label class="chk"><input type="checkbox" id="agree"> I have read and understood the instructions. All computer hardware allotted to me is in proper working condition. I agree that I am not carrying any prohibited gadget, and I will follow the rules of this test.</label>
    <div class="acts" style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn b big" id="go" disabled>Proceed</button></div>
  </div></div>`;
  $('#agree').onchange = e => { $('#go').disabled = !e.target.checked; };
  $('#go').onclick = () => {
    const nm = $('#nm').value.trim();
    if (!nm) { $('#nm').focus(); $('#nm').style.borderColor = 'var(--red)'; return; }
    try { localStorage.setItem('cbt.name', nm); } catch (e) { }
    readyScreen(nm);
  };
}

async function readyScreen(name) {
  const R = rules();
  APP.innerHTML = header() + `<div class="page"><div class="card"><h2>Before you start</h2>
    <div class="ready">
      <div id="r-dl"><span class="no">…</span> Downloading the question paper <span class="note" id="dlc"></span></div>
      <div id="r-net"><span>…</span> <span id="nett"></span></div>
      <div id="r-fs"><span class="${FS_OK ? 'ok' : 'note'}">${FS_OK ? '✓' : '–'}</span> ${FS_OK ? 'The test opens in full screen when you start.' : 'This device cannot lock full screen; leaving the test page is still detected.'}</div>
    </div>
    <div class="prog"><i id="pbar"></i></div>
    ${PACK.startCode ? `<div class="field"><label class="note">Start code — your teacher gives it to you${PACK.mode === 'window' ? ' (in class or on the batch group)' : ' at the start time'}</label><input id="code" class="codein" maxlength="12" placeholder="e.g. K7MQ-2XRA" autocomplete="off" autocapitalize="characters" spellcheck="false">${PACK.preview ? `<span class="note">Teacher test run: the code is <b>${esc(showCode(PACK.previewCode))}</b></span>` : ''}</div>` : ''}
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:10px">
      <button class="btn g big" id="start" disabled>Start the test</button>
      ${PACK.preview && R.requireOffline ? `<button class="link" id="skipnet">Teacher test run: start without airplane mode</button>` : ''}
    </div>
    <p class="note" id="why" style="margin-top:8px"></p></div></div>`;
  let dl = false, skipNet = false, codeMsg = '', unlocking = false;
  const upd = () => {
    if (!$('#r-net')) return;
    const off = !navigator.onLine;
    const need = R.requireOffline && !skipNet;
    $('#r-net').innerHTML = need
      ? (off ? `<span class="ok">✓</span> Airplane mode is on (no internet).` : `<span class="no">✗</span> Internet is on. <b>Turn on airplane mode</b> (phone) or <b>switch off Wi-Fi</b> (laptop) after the paper finishes downloading.`)
      : `<span class="note">–</span> Internet check skipped (teacher test run).`;
    const W = window_();
    const ok = dl && (!need || off) && W.open;
    if (unlocking) return;
    $('#start').disabled = !ok;
    $('#why').textContent = !W.open ? W.msg : !dl ? 'Wait for the paper to finish downloading.' : (need && !off) ? 'The Start button turns on when the internet is off.' : codeMsg;
  };
  window.addEventListener('online', upd); window.addEventListener('offline', upd);
  const poll = setInterval(upd, 1000);
  const stopUpd = () => { clearInterval(poll); window.removeEventListener('online', upd); window.removeEventListener('offline', upd); };
  upd();
  const fetchPaper = async () => {
    try {
      await getImages((d, n) => { if (!$('#dlc')) return; $('#dlc').textContent = `${d} / ${n}`; $('#pbar').style.width = (100 * d / n) + '%'; });
      dl = true; $('#r-dl').innerHTML = `<span class="ok">✓</span> Question paper downloaded: ${PACK.questions.length} questions saved on this device${!PACK.cloud ? '' : ', locked until you type the start code'}.`;
    } catch (e) {
      if (!$('#r-dl')) return;
      if (e.wait) { $('#r-dl').innerHTML = `<span class="no">…</span> The paper downloads ${PACK.mode === 'window' ? 'when the test opens, on' : 'at'} <b>${PACK.mode === 'window' ? whenS(e.wait) : new Date(e.wait).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b>${PACK.mode === 'window' ? '' : ' (60 minutes before the start)'}. Keep this page open with the internet on — it downloads by itself.`; setTimeout(fetchPaper, Math.min(Math.max(1000, e.wait - Date.now() + 1500), 2 ** 31 - 1)); }
      else { $('#r-dl').innerHTML = `<span class="no">✗</span> Download failed: ${esc(e.message)}. ${PACK.cloud ? 'Turn the internet on to download it.' : 'Check the internet and reload.'}`; if (PACK.cloud) window.addEventListener('online', fetchPaper, { once: true }); }
    }
    upd();
  };
  await fetchPaper();
  if ($('#skipnet')) $('#skipnet').onclick = () => { skipNet = true; upd(); };
  $('#start').onclick = async () => {
    let code = null;
    if (PACK.cloud) {
      code = normCode($('#code').value);
      unlocking = true; $('#start').disabled = true; $('#why').textContent = 'Unlocking the paper…';
      let ok = false; try { ok = !!code && await unlockPaper(code); } catch (e) { console.error(e); }
      unlocking = false;
      if (!ok) { codeMsg = code ? 'Wrong start code. Check it with your teacher.' : 'Type the start code your teacher gave you.'; $('#why').textContent = codeMsg; if ($('#code')) $('#code').style.borderColor = 'var(--red)'; upd(); return; }
    } else if (PACK.startCode) {
      const c = normCode($('#code').value);
      if (c !== normCode(PACK.startCode)) { $('#why').textContent = 'Wrong start code.'; $('#code').style.borderColor = 'var(--red)'; return; }
    }
    stopUpd();
    await reqFS();
    const now = Date.now();
    const hardEnd = PACK.preview || !PACK.startAt ? Infinity : PACK.mode === 'window' ? PACK.closeAt : new Date(PACK.startAt).getTime() + ((PACK.lateMin || 0) + PACK.duration) * 60000;
    ATT = { id: PACK.id, name, started: now, endAt: Math.min(now + PACK.duration * 60000, hardEnd), ans: {}, mark: {}, vis: {}, time: {}, log: [], leaves: 0, netGuard: R.requireOffline && !skipNet, cur: 0, submitted: false, device: navigator.userAgent, code, cloud: !!PACK.cloud && !PACK.preview, title: PACK.title };
    log('start', `Test started${ATT.netGuard ? ' with airplane mode on' : ' (internet check skipped)'}`);
    examScreen();
  };
}

function resumeScreen() {
  APP.innerHTML = header() + `<div class="page"><div class="card"><h2>Resume your test</h2>
    <p>Your test was interrupted (the page was closed or the device restarted). The clock kept running: <b>${fmt((ATT.endAt - Date.now()) / 1000)}</b> left.</p>
    <p class="note">This is recorded as a warning for your teacher.</p>
    <div class="prog"><i id="pbar"></i></div><p class="note" id="st"></p>
    <button class="btn g big" id="res" disabled>Resume the test</button></div></div>`;
  getImages((d, n) => { $('#pbar').style.width = (100 * d / n) + '%'; }).then(() => { $('#res').disabled = false; })
    .catch(e => { $('#st').textContent = 'The paper is not saved on this device any more: ' + e.message; });
  $('#res').onclick = async () => {
    await reqFS();
    if (Date.now() >= ATT.endAt) return submit('time');
    const gap = ATT.ts ? (Date.now() - ATT.ts) / 1000 : 1e9;
    if (gap < rules().grace) log('resume', `Test page was closed or reloaded and reopened after ${mmss(gap)} — under ${rules().grace} s, no chance used`, true, { secs: Math.round(gap), counted: false });
    else if (useChance('resume', `Test page was closed or reloaded and reopened after ${mmss(Math.min(gap, 359999))}`, { secs: Math.round(Math.min(gap, 359999)) })) return;
    examScreen();
  };
}

/* ================= the exam ================= */
function examScreen() {
  document.body.classList.add('exam');
  CUR = ATT.cur || 0;
  const subs = subjects();
  APP.innerHTML = `<div class="exam-wrap">
    ${header(`<div class="cand"><div class="avatar">${esc((ATT.name || '?')[0].toUpperCase())}</div>
      <div class="meta">Candidate : <b>${esc(ATT.name)}</b><br>Exam : <b>JEE (Main)</b> · ${esc(PACK.title)}</div>
      <div class="timer" id="tm"><small>Time Left</small><b id="tmv">--:--:--</b></div></div>`, false)}
    <div class="tabs" id="tabs">${subs.map(s => `<button data-s="${s}">${SUBN[s]}</button>`).join('')}<span class="sp"></span>
      <button class="tool" id="zmo">A−</button><button class="tool" id="zmi">A+</button><button class="tool paltoggle" id="palbtn">☰ Questions</button></div>
    <div class="main">
      <div class="qpane"><div class="qhead" id="qh"></div><div class="qbody" id="qb"></div>
        <div class="bar">
          <button class="btn g" id="b-sn">Save &amp; Next</button>
          <button class="btn" id="b-cl">Clear</button>
          <button class="btn o" id="b-sm">Save &amp; Mark for Review</button>
          <button class="btn b" id="b-mn">Mark for Review &amp; Next</button>
          <span class="gap"></span>
          <button class="btn" id="b-bk">&lt;&lt; Back</button>
          <button class="btn" id="b-nx">Next &gt;&gt;</button>
          <button class="btn sub" id="b-sub">Submit</button>
        </div></div>
      <div class="pal" id="pal"><div class="legend" id="leg"></div><div class="palsec" id="pgrid"></div>
        <div class="palfoot"><button class="btn sub" id="b-sub2">Submit</button></div></div>
    </div></div>`;
  $$('#tabs [data-s]').forEach(b => b.onclick = () => go(PACK.questions.findIndex(q => q.sub === b.dataset.s)));
  $('#b-sn').onclick = () => act('saveNext'); $('#b-cl').onclick = () => act('clear');
  $('#b-sm').onclick = () => act('saveMark'); $('#b-mn').onclick = () => act('markNext');
  $('#b-bk').onclick = () => go(CUR - 1); $('#b-nx').onclick = () => go(CUR + 1);
  $('#b-sub').onclick = $('#b-sub2').onclick = confirmSubmit;
  $('#palbtn').onclick = () => $('#pal').classList.toggle('open');
  $("#zmo").onclick = () => zoom(-0.15); $("#zmi").onclick = () => zoom(0.15);
  arm();
  show(CUR, true);
  TICK = setInterval(tick, 500); tick();
}

let Z = null;
function zoomVal() { if (Z == null) { try { Z = parseFloat(localStorage.getItem('cbt.zoom')) || 0; } catch (e) { Z = 0; } } return Z; }
function zoom(d) { Z = Math.max(-0.6, Math.min(1.2, zoomVal() + d)); try { localStorage.setItem('cbt.zoom', Z); } catch (e) { } renderQ(); }

function show(i, first) {
  if (!first) leaveCurrent();
  CUR = Math.max(0, Math.min(PACK.questions.length - 1, i));
  const q = Q(); ATT.vis[q.n] = true; ATT.cur = CUR; save();
  DRAFT = ATT.ans[q.n] ?? null;
  SHOWN_AT = Date.now();
  renderQ(); renderPal();
  $('#pal').classList.remove('open');
}
function leaveCurrent() { const q = Q(); ATT.time[q.n] = (ATT.time[q.n] || 0) + (Date.now() - SHOWN_AT) / 1000; SHOWN_AT = Date.now(); }
function go(i) { if (i < 0 || i >= PACK.questions.length) return; show(i); }

function renderQ() {
  const q = Q();
  const secQs = PACK.questions.filter(x => x.sub === q.sub);
  $$('#tabs [data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === q.sub));
  const mk = marking(q.type);
  $('#qh').innerHTML = `Question ${q.n} <span class="tag">${SUBN[q.sub]} · Section ${q.sec} · ${q.type === 'num' ? 'Numerical value' : 'Single correct option'}</span>
    <span class="marks">Marks: <i>+${mk[0]}</i> <u>${mk[1]}</u></span>`;
  const base = isPhone() ? Math.min(1.25, (innerWidth - 26) / (q.w / q.scale)) : 1.85;
  const w = Math.round(q.w / q.scale * base * (1 + zoomVal()));
  const saved = ATT.ans[q.n];
  let inp;
  if (q.type === 'num') {
    inp = `<div class="numbox"><label>Type your answer (numerical value)</label>
      <input id="num" value="${esc(DRAFT ?? '')}" readonly inputmode="none" autocomplete="off">
      <div class="keypad">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', '-'].map(k => `<button data-k="${k}">${k}</button>`).join('')}
      <button data-k="bs">⌫</button><button data-k="lt">←</button><button data-k="rt">→</button><button class="w" data-k="clr">Clear All</button></div></div>`;
  } else {
    inp = `<div class="opts">${[1, 2, 3, 4].map(o => `<button class="opt${String(DRAFT) === String(o) ? ' sel' : ''}" data-o="${o}"><span class="rd"></span>Option (${o})</button>`).join('')}</div>`;
  }
  $('#qb').innerHTML = `<img class="qimg" src="${IMG[q.n]}" style="width:${w}px" alt="Question ${q.n}" draggable="false">${inp}<div class="unsaved" id="uns"></div>`;
  $('#qb').scrollTop = 0;
  if (q.type === 'num') {
    const box = $('#num');
    $$('.keypad [data-k]').forEach(b => b.onclick = () => {
      let v = DRAFT ?? ''; const k = b.dataset.k;
      if (k === 'bs') v = v.slice(0, -1); else if (k === 'clr') v = '';
      else if (k === 'lt' || k === 'rt') return;
      else if (k === '-') v = v.startsWith('-') ? v.slice(1) : '-' + v;
      else if (k === '.') { if (!v.includes('.')) v = (v === '' || v === '-' ? v + '0' : v) + '.'; }
      else if (v.replace(/[-.]/g, '').length < 10) v += k;
      DRAFT = v === '' ? null : v; box.value = v; unsavedNote();
    });
  } else {
    $$('.opt').forEach(b => b.onclick = () => {
      const o = b.dataset.o; DRAFT = String(DRAFT) === o ? null : o;   // clicking the chosen option again deselects it
      $$('.opt').forEach(x => x.classList.toggle('sel', x.dataset.o === String(DRAFT))); unsavedNote();
    });
  }
  unsavedNote();
  $('#b-bk').disabled = CUR === 0; $('#b-nx').disabled = CUR === PACK.questions.length - 1;
}
function unsavedNote() {
  const q = Q(), saved = ATT.ans[q.n] ?? null;
  const diff = String(DRAFT ?? '') !== String(saved ?? '');
  $('#uns').textContent = diff ? 'Not saved yet — press SAVE & NEXT to save this answer.' : (saved != null ? `Saved answer: ${q.type === 'num' ? saved : 'Option (' + saved + ')'}` : '');
}

function renderPal() {
  const q = Q(); const cnt = { nv: 0, na: 0, a: 0, mr: 0, amr: 0 };
  const inSub = PACK.questions.filter(x => x.sub === q.sub);
  inSub.forEach(x => cnt[statusOf(x.n)]++);
  $('#leg').innerHTML = `<div><span class="st a">${cnt.a}</span> Answered</div><div><span class="st na">${cnt.na}</span> Not Answered</div>
    <div><span class="st nv">${cnt.nv}</span> Not Visited</div><div><span class="st mr">${cnt.mr}</span> Marked for Review</div>
    <div class="full"><span class="st amr">${cnt.amr}</span> Answered &amp; Marked for Review (will be considered for evaluation)</div>`;
  const secs = [...new Set(inSub.map(x => x.sec))];
  $('#pgrid').innerHTML = secs.map(s => `<h4>${SUBN[q.sub]} — Section ${s} ${s === 'B' ? '(Numerical)' : '(MCQ)'}</h4><div class="grid">${inSub.filter(x => x.sec === s).map(x => {
    const i = PACK.questions.indexOf(x); return `<button class="st ${statusOf(x.n)}${i === CUR ? ' cur' : ''}" data-i="${i}">${x.n}</button>`;
  }).join('')}</div>`).join('');
  $$('#pgrid [data-i]').forEach(b => b.onclick = () => go(+b.dataset.i));
}

const aLab = (q, a) => q.type === 'num' ? String(a) : `option (${a})`;
function qlog(q, prevA, prevM) {   // what changed on this question: answered / changed / cleared / marked for review / unmarked
  const has = v => v != null && v !== '', a = ATT.ans[q.n], m = !!ATT.mark[q.n], n = q.n, out = [];
  if (!has(prevA) && has(a)) out.push(`answered ${aLab(q, a)}`);
  else if (has(prevA) && has(a) && String(prevA) !== String(a)) out.push(`changed ${aLab(q, prevA)} → ${aLab(q, a)}`);
  else if (has(prevA) && !has(a)) out.push(`response cleared (was ${aLab(q, prevA)})`);
  if (!prevM && m) out.push('marked for review'); else if (prevM && !m) out.push('review mark removed');
  if (out.length) log('q', `Q${n} — ${out.join(', ')}`, false, { q: n, a: has(a) ? a : null, m });
}
function act(kind) {
  const q = Q(), prevA = ATT.ans[q.n], prevM = !!ATT.mark[q.n];
  if (kind === 'clear') { DRAFT = null; delete ATT.ans[q.n]; qlog(q, prevA, prevM); save(); renderQ(); renderPal(); return; }
  if (q.type === 'num' && DRAFT != null && (kind === 'saveNext' || kind === 'saveMark')) {
    if (!/^-?\d+(\.\d+)?$/.test(DRAFT)) { $('#uns').textContent = 'Enter a valid number before saving.'; return; }
  }
  if (kind === 'saveNext' || kind === 'saveMark') {
    if (DRAFT == null || DRAFT === '') delete ATT.ans[q.n]; else ATT.ans[q.n] = DRAFT;
    ATT.mark[q.n] = kind === 'saveMark';
  } else if (kind === 'markNext') ATT.mark[q.n] = true;
  qlog(q, prevA, prevM); save();
  if (CUR < PACK.questions.length - 1) go(CUR + 1); else { renderQ(); renderPal(); }
}

function tick() {
  const left = (ATT.endAt - Date.now()) / 1000;
  const el = $('#tmv'); if (el) el.textContent = fmt(left);
  const tm = $('#tm'); if (tm) tm.classList.toggle('low', left < 300);
  if (left <= 0) submit('time');
  if (Date.now() - (ATT._lastSave || 0) > 4000) { leaveCurrent(); ATT._lastSave = Date.now(); save(); }
}

/* ================= exam security ================= */
let AWAY = null, BLUR_T = null, NET = null, ARMED = false;
function arm() {
  if (ARMED) return; ARMED = true;
  document.addEventListener('visibilitychange', () => { if (document.hidden) away('Left the test screen (switched app or tab, or screen locked)'); else back(); });
  window.addEventListener('blur', () => { clearTimeout(BLUR_T); BLUR_T = setTimeout(() => { if (!document.hasFocus()) away('Switched to another window'); }, 900); });
  window.addEventListener('focus', () => { clearTimeout(BLUR_T); back(); });
  const onFs = () => { if (FS_OK && !fsEl() && !ATT.submitted) { away('Exited full screen'); back(); } };
  document.addEventListener('fullscreenchange', onFs); document.addEventListener('webkitfullscreenchange', onFs);
  window.addEventListener('online', netOn); window.addEventListener('offline', netOff);
  setInterval(() => { if (navigator.onLine) netOn(); }, 2000);
  window.addEventListener('beforeunload', e => { if (!ATT.submitted) { e.preventDefault(); e.returnValue = ''; } });
  ['contextmenu', 'copy', 'cut', 'paste', 'selectstart', 'dragstart'].forEach(ev => document.addEventListener(ev, e => { if (!e.target.closest || !e.target.closest('input#nm')) e.preventDefault(); }));
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'f12' || k === 'f5' || (e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'a', 'p', 's', 'r', 'u', 'f', 'i', 'j'].includes(k) || (e.ctrlKey && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); }
    const q = PACK.questions[CUR];   // the keyboard can type a numerical answer too
    if (q && q.type === 'num' && !$('.ov') && /^[0-9.\-]$|^backspace$/.test(k)) { const b = $(`.keypad [data-k="${k === 'backspace' ? 'bs' : e.key}"]`); if (b) { b.click(); e.preventDefault(); } }
  }, true);
  document.addEventListener('keyup', e => { if (e.key === 'PrintScreen') { try { navigator.clipboard.writeText(''); } catch (er) { } log('screenshot', 'Print Screen key pressed', true); } });
}
function away(why) {
  if (ATT.submitted || AWAY) return;
  AWAY = { t: Date.now(), why };
}
function back() {
  if (!AWAY || ATT.submitted) return;
  const secs = (Date.now() - AWAY.t) / 1000, why = AWAY.why; AWAY = null;
  if (secs < 0.4 && why !== 'Exited full screen') return;
  const R = rules(); let head, body;
  if (secs < R.grace) {
    log('leave', `${why} — ${mmss(secs)} (under ${R.grace} s, no chance used)`, true, { secs: Math.round(secs * 10) / 10, counted: false }); save();
    head = 'Warning — no chance used';
    body = `<p><b>${esc(why)}</b>${secs >= 1 ? ` for ${mmss(secs)}` : ''}. This has been recorded.</p><p>Under ${R.grace} seconds does not use a chance. <b>${chancesLeft()} of ${R.maxLeaves} chances left.</b></p>`;
  } else {
    if (useChance('leave', `${why} — away ${mmss(secs)}`, { secs: Math.round(secs) })) return;
    head = `Chance ${ATT.leaves} of ${R.maxLeaves} used`;
    body = `<p><b>${esc(why)}</b> for ${mmss(secs)}. This has been recorded.</p><p>${chancesLeft() ? `<b>${chancesLeft()} chance${chancesLeft() === 1 ? '' : 's'} left.</b> Being away ${R.grace} seconds or more uses a chance.` : '<b>No chances left.</b> Leaving the test screen for ' + R.grace + ' seconds or more once more submits your test automatically.'}</p>`;
  }
  overlay(`<div class="dlg warn"><h2>${head}</h2>${body}
    <div class="acts"><button class="btn g big" id="ret">Return to the test</button></div></div>`);
  $('#ret').onclick = async () => { await reqFS(); closeOverlay(); };
}
function netOn() {
  if (!ATT || ATT.submitted || !ATT.netGuard || NET || !navigator.onLine) return;
  const R = rules(); let left = R.grace, used = 0; const t0 = Date.now();
  log('internet', 'Internet came on', true, { net: 'on' });
  const msg = () => used ? `<p><b>Chance ${ATT.leaves} of ${R.maxLeaves} used.</b> ${chancesLeft() ? `Every further ${R.grace} seconds online uses another chance (${chancesLeft()} left).` : 'No chances left: if the internet is still on when this reaches 0, <b>your test is submitted automatically</b>.'}</p>`
    : `<p>Switch it off within ${R.grace} seconds and no chance is used. <b>${chancesLeft()} of ${R.maxLeaves} chances left.</b></p>`;
  const draw = () => overlay(`<div class="dlg warn"><h2>Internet detected</h2><p>Turn <b>airplane mode back on</b> (or switch off mobile data / Wi-Fi) now.</p>
    <div class="count" id="ncount">${left}</div>${msg()}</div>`, 'net');
  draw();
  NET = setInterval(() => {
    if (!navigator.onLine) { clearInterval(NET); NET = null; closeOverlay('net'); const t = (Date.now() - t0) / 1000; log('internet', `Internet switched off again after ${mmss(t)}${used ? '' : ` (under ${R.grace} s, no chance used)`}`, true, { net: 'off', secs: Math.round(t), counted: used > 0 }); save(); return; }
    left--; const c = $('#ncount'); if (c) c.textContent = Math.max(0, left);
    if (left <= 0) { used++; if (useChance('internet', `Internet on for ${mmss((Date.now() - t0) / 1000)}`, { net: 'still on', secs: Math.round((Date.now() - t0) / 1000) })) { clearInterval(NET); NET = null; return; } left = R.grace; draw(); }
  }, 1000);
}
function netOff() { /* handled by the countdown */ }

function overlay(html, tag = 'gen') { closeOverlay(tag); const d = document.createElement('div'); d.className = 'ov'; d.dataset.tag = tag; d.innerHTML = html; document.body.appendChild(d); }
function closeOverlay(tag) { $$('.ov').forEach(o => { if (!tag || o.dataset.tag === tag) o.remove(); }); }

/* ================= submit ================= */
function summaryTable() {
  const subs = subjects();
  const row = s => { const c = { nv: 0, na: 0, a: 0, mr: 0, amr: 0 }; PACK.questions.filter(q => q.sub === s).forEach(q => c[statusOf(q.n)]++); return c; };
  return `<table class="sum"><tr><th>Subject</th><th>Questions</th><th>Answered</th><th>Not Answered</th><th>Marked for Review</th><th>Answered &amp; Marked</th><th>Not Visited</th></tr>
    ${subs.map(s => { const c = row(s); return `<tr><td>${SUBN[s]}</td><td>${PACK.questions.filter(q => q.sub === s).length}</td><td>${c.a}</td><td>${c.na}</td><td>${c.mr}</td><td>${c.amr}</td><td>${c.nv}</td></tr>`; }).join('')}</table>`;
}
function confirmSubmit() {
  overlay(`<div class="dlg"><h2>Submit the test?</h2>${summaryTable()}
    <p class="note">Questions that are "Answered &amp; Marked for Review" will be evaluated. You will not be able to change any answer after submitting.</p>
    <div class="acts"><button class="btn" id="no">No, go back</button><button class="btn sub big" id="yes">Yes, submit</button></div></div>`);
  $('#no').onclick = () => closeOverlay(); $('#yes').onclick = () => submit('candidate');
}
const REASON = { candidate: 'Submitted by you', time: 'Time over — submitted automatically', internet: 'Submitted automatically: the internet was turned on during the test', left: 'Submitted automatically: the test screen was left too many times' };
function submit(reason) {
  if (ATT.submitted) return;
  try { leaveCurrent(); } catch (e) { }
  clearInterval(TICK); if (NET) clearInterval(NET);
  ATT.submitted = Date.now(); ATT.reason = reason; ATT.used = Math.min(PACK.duration * 60, (ATT.submitted - ATT.started) / 1000);
  log('submit', REASON[reason] || reason, reason === 'internet' || reason === 'left');
  ATT.result = keyAvail() ? evaluate() : null;
  if (ATT.cloud) { const me = meCache() || {}; ATT.outbox = { name: me.name || ATT.name, email: me.email || '', roll: me.roll || '', batch: me.batch || '', ans: ATT.ans, mark: ATT.mark, time: ATT.time, log: ATT.log, leaves: ATT.leaves, reason: ATT.reason, started: ATT.started, submitted: ATT.submitted, used: ATT.used, device: ATT.device }; }
  save(); keepResult();
  document.body.classList.remove('exam'); closeOverlay(); exitFS();
  showResult(true);
}

/* ================= evaluation & analysis ================= */
function correct(q, a) {
  const k = PACK.key && PACK.key[q.n]; if (k == null) return null;
  const ks = String(k).toUpperCase();
  if (ks === 'BONUS' || ks === 'DROP') return 'bonus';
  if (a == null || a === '') return null;
  const alts = ks.split(/\s*(?:\||,|\bOR\b)\s*/);
  if (q.type === 'num') return alts.some(x => { const r = x.split(/\s*(?:TO|\.\.)\s*/); return r.length === 2 ? +a >= +r[0] - 1e-9 && +a <= +r[1] + 1e-9 : Math.abs(+a - +x) < 1e-9; });
  return alts.includes(String(a));
}
function evaluate() {
  if (!PACK.key) return null;
  const per = {}; let total = 0;
  for (const q of PACK.questions) {
    const a = ATT.ans[q.n]; const c = correct(q, a); const mk = marking(q.type);
    let res, m;
    if (c === 'bonus') { res = 'c'; m = mk[0]; } else if (a == null || a === '') { res = 'u'; m = 0; } else if (c) { res = 'c'; m = mk[0]; } else { res = 'w'; m = mk[1]; }
    per[q.n] = { res, m }; total += m;
  }
  return { total, per };
}
function keepResult() {
  try {
    const L = JSON.parse(localStorage.getItem('cbt.results') || '[]').filter(x => x.id !== PACK.id);
    const R = ATT.result;
    const bySub = {}; for (const s of subjects()) { const qs = PACK.questions.filter(q => q.sub === s); bySub[s] = R ? { marks: qs.reduce((a, q) => a + R.per[q.n].m, 0), c: qs.filter(q => R.per[q.n].res === 'c').length, w: qs.filter(q => R.per[q.n].res === 'w').length, u: qs.filter(q => R.per[q.n].res === 'u').length } : null; }
    L.push({ id: PACK.id, title: PACK.title, name: ATT.name, date: new Date(ATT.started).toISOString(), score: R ? R.total : null, max: PACK.maxMarks || PACK.questions.length * 4, attempted: Object.keys(ATT.ans).length, used: ATT.used, reason: ATT.reason, leaves: ATT.leaves, bySub });
    localStorage.setItem('cbt.results', JSON.stringify(L));
  } catch (e) { }
}

async function sendNow() {
  if (!ATT.cloud || ATT.sent || !ATT.outbox || !navigator.onLine) return false;
  try { const r = await CLOUD.FB.submitResult(CLOUD.id, ATT.outbox); ATT.sent = Date.now(); ATT.sentHow = r; save(); return true; } catch (e) { console.warn(e); return false; }
}
let RANKS = null, CLOUD_TRIED = false;
async function cloudExtras(fresh) {
  if (CLOUD_TRIED || !CLOUD || PACK.preview) return; CLOUD_TRIED = true;
  let again = false;
  if (await sendNow()) again = true;
  if (!PACK.key && navigator.onLine) { const k = await CLOUD.FB.answerKey(CLOUD.id).catch(() => null); if (k) { PACK.key = k; try { localStorage.setItem('cbt.key.' + CLOUD.id, JSON.stringify(k)); } catch (e) { } again = true; } }
  if (PACK.key && navigator.onLine) { RANKS = await CLOUD.FB.ranks(CLOUD.id).catch(() => null); if (RANKS) again = true; }
  if (again) showResult(fresh);
}
window.addEventListener('online', () => { if (ATT && ATT.submitted && CLOUD) { CLOUD_TRIED = false; cloudExtras(false); } });
function sendLine() {
  if (!ATT.cloud) return '';
  return ATT.sent ? `<p class="sent ok">✓ Your answers were sent to your teacher.</p>` : `<p class="sent no">Your answers are saved on this device. <b>Turn airplane mode off</b> (or Wi-Fi on) to send them to your teacher — they go automatically.</p>`;
}
function rankCard() {
  if (!RANKS || !RANKS.list) return '';
  const L = RANKS.list, i = L.findIndex(r => r.uid === CLOUD.uid);
  return `<div class="card"><h2>Rank list</h2>${i >= 0 ? `<p style="font-size:18px">Your rank: <b>${L[i].total === (L[i - 1] || {}).total ? L.findIndex(r => r.total === L[i].total) + 1 : i + 1}</b> of ${L.length}</p>` : ''}
    <table class="sum"><tr><th>Rank</th><th>Name</th><th>Batch</th><th>Score</th><th>Physics</th><th>Chemistry</th><th>Maths</th></tr>${L.slice(0, 20).map((r, j) => `<tr style="${r.uid === CLOUD.uid ? 'background:#e8f1ff;font-weight:700' : ''}"><td>${L.findIndex(x => x.total === r.total) + 1}</td><td>${esc(r.name)}</td><td>${esc(r.batch)}</td><td><b>${r.total}</b></td><td>${r.p ?? '—'}</td><td>${r.c ?? '—'}</td><td>${r.m ?? '—'}</td></tr>`).join('')}</table>
    ${L.length > 20 ? `<p class="note">Top 20 of ${L.length} shown.</p>` : ''}</div>`;
}
function showResult(fresh) {
  document.body.classList.remove('exam');
  cloudExtras(fresh);
  if (!ATT.result && keyAvail()) { ATT.result = evaluate(); save(); keepResult(); }
  const R = ATT.result, n = PACK.questions.length, subs = subjects();
  const attempted = Object.keys(ATT.ans).filter(k => ATT.ans[k] != null && ATT.ans[k] !== '').length;
  const bad = ATT.reason === 'internet' || ATT.reason === 'left';
  let html = header() + `<div class="page">
    <div class="card"><h2>${fresh ? 'Test submitted' : 'Your result'} — ${esc(PACK.title)}</h2>
      <p class="${bad ? '' : 'note'}" style="${bad ? 'color:var(--red);font-weight:700' : ''}">${esc(REASON[ATT.reason] || '')} · ${new Date(ATT.submitted).toLocaleString()}</p>
      <div class="score">
        ${R ? `<div class="k main"><small>Score</small><b>${R.total}</b><small>out of ${PACK.maxMarks || n * 4}</small></div>` : ''}
        <div class="k"><small>Attempted</small><b>${attempted}</b><small>of ${n}</small></div>
        ${R ? `<div class="k"><small>Correct</small><b style="color:var(--green)">${Object.values(R.per).filter(x => x.res === 'c').length}</b></div>
        <div class="k"><small>Wrong</small><b style="color:var(--red)">${Object.values(R.per).filter(x => x.res === 'w').length}</b></div>
        <div class="k"><small>Accuracy</small><b>${attempted ? Math.round(100 * Object.values(R.per).filter(x => x.res === 'c').length / attempted) : 0}%</b></div>` : ''}
        <div class="k"><small>Time used</small><b style="font-size:20px">${fmt(ATT.used)}</b></div>
      </div>
      ${R ? '' : `<p style="margin-top:14px"><b>The answer key has not been released yet.</b> Your teacher releases it; your score and full analysis appear here then${PACK.cloud ? ' (open this test again from the app when you are online)' : ''}.</p>`}
      ${sendLine()}
    </div>${rankCard()}`;
  if (R) {
    const subRow = s => { const qs = PACK.questions.filter(q => q.sub === s); const g = r => qs.filter(q => R.per[q.n].res === r).length; const at = qs.filter(q => R.per[q.n].res !== 'u').length;
      return `<tr><td>${SUBN[s]}</td><td><b>${qs.reduce((a, q) => a + R.per[q.n].m, 0)}</b> / ${qs.length * 4}</td><td>${at}</td><td>${g('c')}</td><td>${g('w')}</td><td>${g('u')}</td><td>${at ? Math.round(100 * g('c') / at) : 0}%</td><td>${mmss(qs.reduce((a, q) => a + (ATT.time[q.n] || 0), 0))}</td></tr>`; };
    const secRow = (s, sec) => { const qs = PACK.questions.filter(q => q.sub === s && q.sec === sec); if (!qs.length) return ''; const g = r => qs.filter(q => R.per[q.n].res === r).length;
      return `<tr><td>${SUBN[s]} · Section ${sec}</td><td>${qs.reduce((a, q) => a + R.per[q.n].m, 0)}</td><td>${g('c')}</td><td>${g('w')}</td><td>${g('u')}</td></tr>`; };
    const maxT = Math.max(30, ...PACK.questions.map(q => ATT.time[q.n] || 0));
    html += `<div class="card"><h2>Subject-wise</h2>
      <table class="sum"><tr><th>Subject</th><th>Marks</th><th>Attempted</th><th>Correct</th><th>Wrong</th><th>Not attempted</th><th>Accuracy</th><th>Time spent</th></tr>${subs.map(subRow).join('')}</table>
      <h3>Section-wise</h3>
      <table class="sum"><tr><th>Section</th><th>Marks</th><th>Correct</th><th>Wrong</th><th>Not attempted</th></tr>${subs.map(s => secRow(s, 'A') + secRow(s, 'B')).join('')}</table></div>
    <div class="card"><h2>Time per question</h2><div class="bars">${PACK.questions.map(q => { const r = R.per[q.n].res; return `<i title="Q${q.n}: ${mmss(ATT.time[q.n] || 0)}" style="height:${Math.max(2, 100 * (ATT.time[q.n] || 0) / maxT)}%;background:${r === 'c' ? 'var(--green)' : r === 'w' ? 'var(--red)' : '#9aa3b2'}"></i>`; }).join('')}</div>
      <div class="legend2"><span style="--c:var(--green)">Correct</span><span style="--c:var(--red)">Wrong</span><span style="--c:#9aa3b2">Not attempted</span><span>Bar height = time spent (longest ${mmss(maxT)})</span></div></div>
    <div class="card"><h2>Answer key &amp; your responses</h2><p class="note">Tap a question to see it with your answer and the correct answer.</p>
      ${subs.map(s => `<h3>${SUBN[s]}</h3><div class="chips">${PACK.questions.filter(q => q.sub === s).map(q => `<button class="chip ${R.per[q.n].res}" data-n="${q.n}">${q.n}</button>`).join('')}</div>`).join('')}
      <div class="rev" id="rev"><p class="note">Select a question above.</p></div></div>`;
  }
  html += `<div class="card"><h2>Test log</h2><ul class="vlog">${ATT.log.map(l => `<li class="${l.bad ? 'bad' : ''}">${new Date(l.t).toLocaleTimeString()} — ${esc(l.detail)}</li>`).join('')}</ul>
    <p class="note">Chances used: ${ATT.leaves} of ${rules().maxLeaves}. This log goes to your teacher with your responses.</p></div>
    <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap"><a class="btn b big" href="../#/home" style="text-decoration:none">Back to the app</a>
    ${PACK.preview ? `<button class="btn big" id="again">Test-run again</button>` : ''}${PACK.preview ? `<a class="btn big" href="teacher.html" style="text-decoration:none">Back to Teacher Desk</a>` : ''}</div></div>`;
  APP.innerHTML = html;
  if (R) $$('.chip[data-n]').forEach(b => b.onclick = () => review(+b.dataset.n));
  if ($('#again')) $('#again').onclick = () => { localStorage.removeItem(LSK(PACK.id)); location.reload(); };
}
function review(n) {
  $$('.chip').forEach(c => c.classList.toggle('on', +c.dataset.n === n));
  const q = PACK.questions.find(x => x.n === n), r = ATT.result.per[n], a = ATT.ans[n];
  const show = v => v == null || v === '' ? '—' : q.type === 'num' ? v : `Option (${v})`;
  const w = Math.round(q.w / q.scale * (isPhone() ? Math.min(1, (innerWidth - 60) / (q.w / q.scale)) : 1.5));
  $('#rev').innerHTML = `<h3>Question ${n} · ${SUBN[q.sub]} · Section ${q.sec}</h3>
    <div class="ans"><span class="${r.res === 'c' ? 'good' : r.res === 'w' ? 'bad' : ''}">Your answer: <b>${show(a)}</b></span>
      <span class="good">Correct answer: <b>${show(PACK.key[n])}</b></span><span>Marks: <b>${r.m > 0 ? '+' : ''}${r.m}</b></span>
      <span>Time spent: <b>${mmss(ATT.time[n] || 0)}</b></span>${ATT.mark[n] ? '<span>Marked for review</span>' : ''}</div>
    ${IMG[n] ? `<img class="qimg" src="${IMG[n]}" style="width:${w}px" alt="">` : ''}`;
  $('#rev').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

boot();
