/* Teacher Desk: sign in with a Theta teacher Google account → upload a paper (+ solutions) PDF → check →
   schedule for batches → publish (the paper is locked with the start code and uploaded) → results → release key.
   Students tab: batch join codes and every student's profile. */
import * as P from './paperproc.js?v=ca5d0e49';
import * as FB from '../fb/fb.js?v=fe936dcc';
import { lock } from './paperlock.js?v=ca5d0e49';
import { buildReport, mime, series } from './report.js?v=ca5d0e49';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SUBN = { p: 'Physics', c: 'Chemistry', m: 'Mathematics' };
const APP = $('#app');
let TAB = 'tests', W = null, ME = null, RES_T = null, ST_F = 'all';
const dt = ms => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const tm = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const busy = (t = 'Loading…') => `<div class="card"><p class="note">${t}</p></div>`;
const fail = e => `<div class="card"><h2>Something went wrong</h2><p>${esc(e.message || e)}</p><p class="note">${e.code === 'permission-denied' ? 'Firestore refused this. Check that the security rules from the setup step are published.' : navigator.onLine ? '' : 'You are offline.'}</p></div>`;

function shell(body) {
  APP.innerHTML = `<div class="dk-top"><div class="logo"><b>THETA ACADEMY</b><span>Teacher Desk · CBT mocks</span></div>
    <div class="who">${ME ? `<span>Signed in as <b>${esc(ME.email)}</b></span><button class="btn" id="so">Sign out</button>` : ''}<a class="btn" href="../#/home">Open the app</a></div></div>
    ${ME ? `<div class="dk-nav">${[['tests', 'Tests'], ['new', '+ New test'], ['results', 'Results'], ['students', 'Students & codes']].map(([k, l]) => `<button data-t="${k}" class="${TAB === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
    <div class="dk">${body}</div>`;
  $$('.dk-nav [data-t]').forEach(b => b.onclick = () => { TAB = b.dataset.t; if (TAB === 'new' && !W) W = { step: 1 }; render(); });
  if ($('#so')) $('#so').onclick = async () => { await FB.signOut(); ME = null; boot(); };
}
async function render() {
  if (TAB === 'tests') return testsTab();
  if (TAB === 'new') return newTab();
  if (TAB === 'results') return resultsTab();
  if (TAB === 'students') return studentsTab();
}

/* ---------------- sign-in ---------------- */
async function boot() {
  shell(busy('Checking sign-in…'));
  let u = await FB.redirectResult() || await FB.ready();
  if (!u) {
    shell(`<div class="card" style="max-width:520px;margin:40px auto;text-align:center"><h2>Teacher sign-in</h2>
      <p>Sign in with your Theta teacher Google account.</p><button class="btn b big" id="si">Sign in with Google</button><p class="note" id="sm"></p></div>`);
    $('#si').onclick = async () => { $('#sm').textContent = 'Opening Google sign-in…'; try { const v = await FB.signIn(); if (v) boot(); } catch (e) { $('#sm').textContent = 'Could not sign in: ' + (e.code === 'auth/popup-closed-by-user' ? 'the window was closed.' : e.message); } };
    return;
  }
  if (!FB.isTeacher(u)) {
    shell(`<div class="card" style="max-width:560px;margin:40px auto;text-align:center"><h2>Not a teacher account</h2>
      <p><b>${esc(u.email)}</b> is not on the Theta teacher list, so the Teacher Desk is closed for it.</p>
      <div style="display:flex;gap:10px;justify-content:center"><button class="btn b" id="sw">Use another account</button><a class="btn" href="../#/home">Back to the app</a></div></div>`);
    $('#sw').onclick = async () => { await FB.signOut(); boot(); };
    return;
  }
  ME = u; render();
}

/* ---------------- Tests ---------------- */
async function testsTab() {
  shell(busy('Loading your tests…'));
  let list; try { list = await FB.listTests(); } catch (e) { return shell(fail(e)); }
  const keys = await Promise.all(list.map(t => FB.teacherKey(t.id).catch(() => ({}))));
  const now = Date.now();
  shell(`<div class="card"><h2>Published tests</h2>
    ${list.length ? `<table class="tl"><tr><th>Test</th><th>Batches</th><th>Date &amp; time</th><th>Start code</th><th>Answer key</th><th></th></tr>
    ${list.map((t, i) => { const endAt = t.mode === 'window' ? t.closeAt : t.startAt + (t.lateMin + t.duration) * 60000; const live = now >= t.startAt && now <= endAt; const auto = t.keyRelease === 'instant' || (t.keyRelease === 'end' && now > endAt);
      return `<tr><td><b>${esc(t.title)}</b><div class="note">${t.questions.length} questions · ${t.duration} min${live ? ' · <b style="color:var(--green)">LIVE NOW</b>' : ''}</div></td>
      <td>${t.batches.map(b => `<span class="pill">${esc(b)}</span>`).join(' ')}</td>
      <td>${t.mode === 'window' ? `<b>Window</b><br>${dt(t.startAt)} ${tm(t.startAt)}<br>→ ${dt(t.closeAt)} ${tm(t.closeAt)}` : `${dt(t.startAt)}<br>${tm(t.startAt)}<div class="note">late start ${t.lateMin} min</div>`}</td>
      <td><b style="font:800 16px ui-monospace,monospace;letter-spacing:2px;color:var(--blue);white-space:nowrap">${esc(showCode(keys[i].startCode) || '—')}</b>${t.mode === 'window' ? '<div class="note">share it when the window opens</div>' : ''}</td>
      <td>${t.keyReleased || auto ? '<span class="pill ok">Released</span>' : '<span class="pill">Hidden</span>'}<div class="note">${t.keyRelease === 'instant' ? 'right after each student submits' : t.keyRelease === 'end' ? 'when the test window ends' : 'when you release it'}</div></td>
      <td style="white-space:nowrap"><button class="btn g" data-mail="${i}">Release results &amp; email</button>${t.keyRelease === 'manual' || t.keyReleased ? `<button class="btn" data-rel="${i}">${t.keyReleased ? 'Hide key' : 'Release key only'}</button>` : ''}
        <button class="btn" data-rs="${i}">Reschedule</button><button class="btn b" data-run="${t.id}">Test run</button><button class="btn" data-res="${t.id}">Results</button><button class="btn" data-del="${i}">Delete</button></td></tr>`; }).join('')}</table>`
      : `<div class="empty">No tests yet. Press <b>+ New test</b> to upload a paper.</div>`}
    <div class="info">Students of the chosen batches see each test in their app and calendar. The paper downloads to their device from 60 minutes before the start and stays locked until they type the start code — for every test, fixed time or window. For a window test, share the code in class or on the batch group.
    <b>Reschedule</b> moves a test (or turns it into a window): the new time shows in every student's calendar and Mock test list the next time their app is online. A test named after a planner test (FM-2, T5, Mock 3 …) also moves that test in their planner and Marks log.</div></div>`);
  $$('[data-rs]').forEach(b => b.onclick = () => { const i = +b.dataset.rs; rescheduleDlg(list[i], keys[i].startCode); });
  $$('[data-mail]').forEach(b => b.onclick = () => { const i = +b.dataset.mail; mailDlg(list[i], list); });
  $$('[data-rel]').forEach(b => b.onclick = async () => {
    const t = list[+b.dataset.rel]; b.disabled = true;
    try {
      if (t.keyReleased) await FB.setKeyReleased(t, false);
      else { b.textContent = 'Ranking…'; const rows = await scored(t); await FB.setKeyReleased(t, true, { updated: Date.now(), max: t.maxMarks, list: rows.map(r => ({ uid: r.uid, name: r.name, roll: r.roll || '', batch: r.batch || '', total: r.total, p: r.bySub.p ?? null, c: r.bySub.c ?? null, m: r.bySub.m ?? null })) }); }
      render();
    } catch (e) { alert('Could not change the key: ' + e.message); b.disabled = false; }
  });
  $$('[data-run]').forEach(b => b.onclick = () => { location.href = `./?t=${encodeURIComponent(b.dataset.run)}&preview=1`; });
  $$('[data-res]').forEach(b => b.onclick = () => { RES_T = b.dataset.res; TAB = 'results'; render(); });
  $$('[data-del]').forEach(b => b.onclick = async () => { const t = list[+b.dataset.del]; if (!confirm(`Delete "${t.title}"? Students stop seeing it. Results already sent are kept.`)) return; await FB.hideTest(t); render(); });
}

/* ---------------- release results + personal report emails ---------------- */
const rankDoc = (t, rows) => ({ updated: Date.now(), max: t.maxMarks, list: rows.map(r => ({ uid: r.uid, name: r.name, roll: r.roll || '', batch: r.batch || '', total: r.total, p: r.bySub.p ?? null, c: r.bySub.c ?? null, m: r.bySub.m ?? null })) });
const pdfName = n => String(n || 'Detailed_Solutions.pdf').replace(/[^\w.\-]+/g, '_');
async function mailDlg(t, list) {
  const d = document.createElement('div'); d.className = 'ov'; document.body.appendChild(d);
  d.innerHTML = `<div class="dlg" style="max-width:980px"><h2>Release results &amp; email: ${esc(t.title)}</h2><p class="note">Loading results…</p></div>`;
  let rows, kd, pdf = null;
  try { [rows, kd] = await Promise.all([scored(t), FB.teacherKey(t.id)]); } catch (e) { d.innerHTML = `<div class="dlg">${fail(e)}<div class="acts"><button class="btn" id="mx">Close</button></div></div>`; d.querySelector('#mx').onclick = () => d.remove(); return; }
  if (t.sol && t.sol.chunks) { try { pdf = { name: pdfName(t.sol.name), bytes: await FB.getSolutions(t.id, t.sol.chunks) }; } catch (e) { pdf = null; } }
  let notes = kd.notes || {};
  const cands = list.filter(x => x.id !== t.id && x.startAt < t.startAt && (x.batches || []).some(b => t.batches.includes(b))).sort((a, b) => b.startAt - a.startAt);
  const ser = series(t.title); let prevT = cands.find(x => ser && series(x.title) === ser) || cands[0] || null, prev = null;
  const loadPrev = async () => { prev = prevT ? { t: prevT, rows: await scored(prevT).catch(() => []) } : null; };
  await loadPrev();
  const mailed = () => t.mailed || {};
  let sel = 0, busy = false;
  const ctx = () => ({ key: kd.key || {}, notes, prev, hasPdf: !!pdf });
  const report = r => buildReport(Object.assign({}, t, { syllabus: (d.querySelector('#m-sy') || {}).value ?? t.syllabus }), rows, r, ctx());
  const draw = () => {
    const todo = rows.filter(r => r.email && !mailed()[r.uid]);
    const rp = rows[sel] ? report(rows[sel]) : null;
    d.innerHTML = `<div class="dlg" style="max-width:1000px;width:100%">
      <h2>Release results &amp; email: ${esc(t.title)}</h2>
      <p class="note">${rows.length} submissions · emails go from <b>${esc(FB.MAIL_FROM)}</b> to each student's sign-in address, with the detailed solutions PDF attached. The answer key, scores and rank list open in the app at the same time.</p>
      <div class="form" style="margin-top:10px">
        <label>Syllabus / chapters<input id="m-sy" value="${esc(t.syllabus || '')}" placeholder="e.g. Moving Charges & Magnetism | Binomial Theorem"></label>
        <label>Compare with the previous test<select id="m-pv"><option value="">None</option>${cands.map(x => `<option value="${x.id}" ${prevT && x.id === prevT.id ? 'selected' : ''}>${esc(x.title)} · ${dt(x.startAt)}</option>`).join('')}</select></label>
        <label>Detailed solutions PDF<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="note" style="overflow-wrap:anywhere">${pdf ? `✓ ${esc(pdf.name)} (${(pdf.bytes.length / 1048576).toFixed(1)} MB)` : '<b style="color:var(--orange)">not attached</b>'}</span><button class="btn" id="m-pf" type="button">${pdf ? 'Replace' : 'Attach PDF'}</button><input type="file" id="m-fi" accept="application/pdf" hidden></div></label>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:16px;margin-top:14px;align-items:start" class="mgrid">
        <div style="max-height:52vh;overflow:auto"><table class="tl"><tr><th>Rank</th><th>Student</th><th>Score</th><th>Email</th></tr>
          ${rows.map((r, i) => `<tr data-sel="${i}" style="cursor:pointer;${i === sel ? 'background:#e8f1ff' : ''}"><td><b>${r.rank}</b></td><td><b>${esc(r.name)}</b><div class="note">${esc(r.email || 'no email')}</div></td><td>${r.total}</td>
            <td>${mailed()[r.uid] ? `<span class="pill ok">sent ${new Date(mailed()[r.uid]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>` : r.email ? '<span class="pill">not sent</span>' : '<span class="pill bad">no email</span>'}</td></tr>`).join('')}</table></div>
        <div><div class="note" style="margin-bottom:6px">Preview for <b>${rp ? esc(rows[sel].name) : '—'}</b> · Subject: <b>${rp ? esc(rp.subject) : ''}</b>${pdf ? ` · 📎 ${esc(pdf.name)}` : ''}</div>
          <div style="border:1px solid var(--line);border-radius:8px;padding:12px 16px;background:#fff;max-height:46vh;overflow:auto">${rp ? rp.html : '<p class="note">No submissions yet.</p>'}</div></div>
      </div>
      <p class="note" id="m-msg" style="margin-top:12px"></p><div class="prog" id="m-pw" style="display:none"><i id="m-pb"></i></div>
      <div class="acts"><button class="btn" id="m-x">Close</button><button class="btn" id="m-me" ${rp ? '' : 'disabled'}>Send this one to me first (test copy)</button>
        <label class="note" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="m-again"> also re-send to students already emailed</label>
        <button class="btn g big" id="m-go" ${rows.length ? '' : 'disabled'}>Release results &amp; email ${todo.length} student${todo.length === 1 ? '' : 's'}</button></div></div>`;
    const msg = h => { d.querySelector('#m-msg').innerHTML = h; };
    d.querySelectorAll('[data-sel]').forEach(tr => tr.onclick = () => { if (!busy) { sel = +tr.dataset.sel; draw(); } });
    d.querySelector('#m-x').onclick = () => { if (!busy) { d.remove(); render(); } };
    d.querySelector('#m-sy').onchange = async e => { t.syllabus = e.target.value.trim(); try { await FB.setTestFields(t.id, { syllabus: t.syllabus }); } catch (er) { } draw(); };
    d.querySelector('#m-pv').onchange = async e => { prevT = cands.find(x => x.id === e.target.value) || null; msg('Loading the previous test…'); await loadPrev(); draw(); };
    d.querySelector('#m-pf').onclick = () => d.querySelector('#m-fi').click();
    d.querySelector('#m-fi').onchange = async e => {
      const f = e.target.files[0]; if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer());
      pdf = { name: pdfName(f.name), bytes }; msg('Reading the solutions for the per-question notes…');
      try { notes = await P.solutionNotes(await P.loadPdf(bytes.slice())); await FB.setNotes(t.id, notes); } catch (er) { console.warn(er); }
      try { await FB.putSolutions(t.id, bytes, f.name); t.sol = { name: f.name }; } catch (er) { console.warn('keep pdf', er); }
      draw();
    };
    const send = async (targets, toMe) => {
      busy = true; d.querySelectorAll('button').forEach(b => b.disabled = true); d.querySelector('#m-pw').style.display = '';
      try {
        msg(`Asking Google for permission to send from <b>${esc(FB.MAIL_FROM)}</b>… (a Google window opens: choose that account)`);
        const token = await FB.gmailToken();
        if (!toMe && !t.keyReleased) { msg('Releasing the answer key and rank list…'); await FB.setKeyReleased(t, true, rankDoc(t, rows)); t.keyReleased = true; }
        let ok = 0; const failed = [];
        for (let i = 0; i < targets.length; i++) {
          const r = targets[i]; const rp = report(r);
          msg(`Sending ${i + 1} / ${targets.length}${toMe ? '' : ` — ${esc(r.name)}`}…`); d.querySelector('#m-pb').style.width = (100 * i / targets.length) + '%';
          try {
            const m = toMe ? Object.assign({}, rp, { to: ME.email, name: ME.name || 'Teacher', subject: '[Test copy] ' + rp.subject }) : rp;
            await FB.sendMail(token, mime(m, FB.MAIL_FROM, pdf));
            ok++;
            if (!toMe) { const at = Date.now(); t.mailed = Object.assign({}, t.mailed, { [r.uid]: at }); await FB.markMailed(t.id, r.uid, at).catch(() => { }); }
          } catch (e) { failed.push(`${r.name}: ${e.message}`); if (e.status === 401 || e.status === 403) break; }
          await new Promise(res => setTimeout(res, 350));
        }
        d.querySelector('#m-pb').style.width = '100%'; busy = false; draw();
        msg(toMe ? (ok ? `✓ Test copy sent to <b>${esc(ME.email)}</b>. Check your inbox, then release.` : `<b style="color:var(--red)">Could not send: ${esc(failed[0] || '')}</b>`)
          : `<b style="color:var(--green)">✓ ${ok} email${ok === 1 ? '' : 's'} sent.</b>${failed.length ? ` <b style="color:var(--red)">${failed.length} failed:</b> ${failed.map(esc).join(' · ')} — press the button again to retry them.` : ''}`);
      } catch (e) {
        busy = false; draw();
        msg(`<b style="color:var(--red)">${e.code === 'auth/popup-closed-by-user' ? 'The Google window was closed before permission was given.' : e.code === 'mail/wrong-account' ? esc(e.message) : 'Could not send: ' + esc(e.message)}</b>${/has not been used|disabled/i.test(e.message || '') ? ' — the Gmail API is not switched on for the Firebase project yet (one-time setup).' : ''}`);
      }
    };
    d.querySelector('#m-me').onclick = () => rows[sel] && send([rows[sel]], true);
    d.querySelector('#m-go').onclick = () => {
      const again = d.querySelector('#m-again').checked;
      const targets = rows.filter(r => r.email && (again || !mailed()[r.uid]));
      if (!targets.length) return msg('Everyone has already been emailed. Tick "also re-send" to send again.');
      if (!confirm(`Release the answer key and results of "${t.title}" in the app, and email ${targets.length} student${targets.length === 1 ? '' : 's'} their report from ${FB.MAIL_FROM}${pdf ? ' with the solutions PDF attached' : ''}?`)) return;
      send(targets, false);
    };
  };
  draw();
}

/* ---------------- reschedule a published test ---------------- */
function rescheduleDlg(t, startCode) {
  const iso = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const w0 = t.mode === 'window', close0 = t.closeAt || t.startAt + 2 * 86400000;
  const d = document.createElement('div'); d.className = 'ov';
  d.innerHTML = `<div class="dlg"><h2>Reschedule: ${esc(t.title)}</h2>
    <p class="note">Now: ${w0 ? `window ${dt(t.startAt)} ${tm(t.startAt)} → ${dt(t.closeAt)} ${tm(t.closeAt)}` : `${dt(t.startAt)} ${tm(t.startAt)}, late start ${t.lateMin} min`} · ${t.duration} min · Batch ${t.batches.map(esc).join(', ')}</p>
    <div class="radio modes">
      <label><input type="radio" name="rmd" value="fixed" ${w0 ? '' : 'checked'}> <b>Fixed start</b> — you read out the start code <b>${esc(showCode(startCode) || '—')}</b></label>
      <label><input type="radio" name="rmd" value="window" ${w0 ? 'checked' : ''}> <b>Window</b> — any time between two times; students still type the start code <b>${esc(showCode(startCode) || '—')}</b></label></div>
    <div class="form" id="r-fixed" style="margin-top:10px">
      <label>Date<input id="r-dt" type="date" value="${iso(t.startAt)}"></label><label>Start time<input id="r-tm" type="time" value="${hm(t.startAt)}"></label>
      <label>Late start allowed (minutes)<input id="r-lt" type="number" min="0" max="120" value="${w0 ? 15 : t.lateMin}"></label></div>
    <div class="form" id="r-win" style="margin-top:10px">
      <label>Opens on<input id="r-od" type="date" value="${iso(t.startAt)}"></label><label>Opens at<input id="r-ot" type="time" value="${hm(t.startAt)}"></label>
      <label>Closes on<input id="r-cd" type="date" value="${iso(close0)}"></label><label>Closes at<input id="r-ct" type="time" value="${hm(close0)}"></label></div>
    <div class="form" style="margin-top:10px"><label>Duration (minutes)<input id="r-du" type="number" min="10" max="300" value="${t.duration}"></label></div>
    <p class="note" id="r-msg" style="margin-top:10px"></p>
    <div class="acts" style="display:flex;gap:10px;justify-content:flex-end;margin-top:10px"><button class="btn" id="r-no">Cancel</button><button class="btn g" id="r-ok">Save new time</button></div></div>`;
  document.body.appendChild(d);
  const mode = () => d.querySelector('[name=rmd]:checked').value;
  const sync = () => { const w = mode() === 'window'; d.querySelector('#r-fixed').style.display = w ? 'none' : ''; d.querySelector('#r-win').style.display = w ? '' : 'none'; };
  d.querySelectorAll('[name=rmd]').forEach(r => r.onchange = sync); sync();
  d.querySelector('#r-no').onclick = () => d.remove();
  d.querySelector('#r-ok').onclick = async () => {
    const msg = h => { d.querySelector('#r-msg').innerHTML = h; }; const v = id => d.querySelector(id).value;
    const M = mode(), du = +v('#r-du') || t.duration; let s;
    if (M === 'window') {
      const o = new Date(`${v('#r-od')}T${v('#r-ot')}`), c = new Date(`${v('#r-cd')}T${v('#r-ct')}`);
      if (isNaN(o) || isNaN(c)) return msg('<b style="color:var(--red)">Set when the window opens and closes.</b>');
      if (c <= o) return msg('<b style="color:var(--red)">The window must close after it opens.</b>');
      if (c.getTime() < Date.now()) return msg('<b style="color:var(--red)">That window has already closed.</b>');
      s = { mode: 'window', startAt: o.getTime(), closeAt: c.getTime(), lateMin: 0, duration: du };
    } else {
      const st = new Date(`${v('#r-dt')}T${v('#r-tm')}`); if (isNaN(st)) return msg('<b style="color:var(--red)">Set the date and start time.</b>');
      s = { mode: 'fixed', startAt: st.getTime(), closeAt: null, lateMin: +v('#r-lt') || 0, duration: du };
      if (st.getTime() + s.lateMin * 60000 < Date.now() && !confirm('This start time is already over. Save anyway?')) return;
    }
    s.subtitle = `Theta Academy · Batch ${t.batches.join(', ')} · ${M === 'window' ? 'open till ' + new Date(s.closeAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : new Date(s.startAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    if (!navigator.onLine) return msg('<b style="color:var(--red)">You are offline. Connect to the internet to save.</b>');
    d.querySelector('#r-ok').disabled = true; msg('Saving…');
    try { await FB.reschedule(t, s, startCode); d.remove(); render(); }
    catch (e) { d.querySelector('#r-ok').disabled = false; msg(`<b style="color:var(--red)">Could not save: ${esc(e.message)}</b>`); }
  };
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
      try { W.notes = await P.solutionNotes(sdoc); lg(`<span class="ok">✓</span> Solution notes read for <b>${Object.keys(W.notes).length}</b> questions (used in the result emails)`); } catch (e) { W.notes = {}; }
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
    W.step = 4;
render();
  };
}
function zoom(q) {
  const d = document.createElement('div'); d.className = 'ov zoomov';
  d.innerHTML = `<div class="dlg" style="max-width:760px"><h2>Question ${q.n} · ${SUBN[q.sub]} · ${q.type === 'num' ? 'Numerical' : 'MCQ'}</h2><img src="${q.url}" alt=""><div class="acts"><button class="btn b">Close</button></div></div>`;
  d.onclick = e => { if (e.target === d || e.target.tagName === 'BUTTON') d.remove(); };
  document.body.appendChild(d);
}
/* start codes: 8 letters and digits (no 0/O, 1/I/L look-alikes), shown as K7MQ-2XRA */
const CODE_A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code8 = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => CODE_A[x % CODE_A.length]).join('');
const showCode = c => { c = String(c || ''); return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c; };
async function schedule() {
  if (!W.code) W.code = code8();
  if (!W.batchList) { shell(busy('Loading batches…')); try { W.batchList = [...new Set((await FB.listCodes()).map(c => c.batch))].sort(); } catch (e) { W.batchList = []; } if (!W.batches) W.batches = W.batchList.slice(0, 1); }
  const t = new Date(Date.now() + 86400000); t.setHours(9, 0, 0, 0);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const now = new Date(), c2 = new Date(Date.now() + 2 * 86400000); c2.setHours(23, 0, 0, 0);
  shell(`${steps(4)}<div class="card"><h2>Schedule and publish</h2>
    <div class="form"><label style="grid-column:1/-1;max-width:520px">Test name<input id="ti" value="${esc(W.title || 'Full Syllabus Test')}"></label>
      <label style="grid-column:1/-1;max-width:520px">Syllabus / chapters (shown in the result emails)<input id="sy" value="${esc(W.syllabus || '')}" placeholder="e.g. Moving Charges & Magnetism | Binomial Theorem"></label></div>
    <h3 style="margin-top:16px">Timing</h3>
    <div class="radio modes">
      <label><input type="radio" name="md" value="fixed" checked> <b>Everyone together at a fixed time</b> — you read out a start code in class</label>
      <label><input type="radio" name="md" value="window"> <b>Any time within a window</b> — each student starts when they like before it closes (you share the start code in class or on the batch group)</label>
    </div>
    <div class="form" id="f-fixed" style="margin-top:10px">
      <label>Date<input id="dt" type="date" value="${iso(t)}"></label>
      <label>Start time<input id="tm" type="time" value="09:00"></label>
      <label>Late start allowed until (minutes after start)<input id="lt" type="number" value="15" min="0" max="120"></label>
    </div>
    <div id="f-win" style="display:none;margin-top:10px">
      <div class="form">
        <label>Opens on<input id="od" type="date" value="${iso(now)}"></label>
        <label>Opens at<input id="ot" type="time" value="${hm(now)}"></label>
        <label>Closes after<select id="cl"><option value="1">1 day</option><option value="2" selected>2 days</option><option value="3">3 days</option><option value="7">1 week</option><option value="c">A date I choose</option></select></label>
      </div>
      <div class="form" id="f-cust" style="display:none;margin-top:12px">
        <label>Closes on<input id="cd2" type="date" value="${iso(c2)}"></label>
        <label>Closes at<input id="ct" type="time" value="23:00"></label>
      </div>
      <p class="note" id="wsum" style="margin-top:10px"></p>
    </div>
    <div class="form" style="margin-top:12px">
      <label>Duration (minutes)<input id="du" type="number" value="180" min="10" max="300"></label>
      <label>Chances before auto-submit (leaving the screen or internet on for 30 s or more; shorter is only a warning)<input id="lv" type="number" value="5" min="0" max="10"></label>
      <label>Airplane mode<select id="ap"><option value="1">Required for the whole test</option><option value="0">Not required</option></select></label>
    </div>
    <h3 style="margin-top:18px">Which batches take this test?</h3>
    <div class="radio" id="bts">${W.batchList.length ? W.batchList.map(b => `<label><input type="checkbox" value="${esc(b)}" ${W.batches.includes(b) ? 'checked' : ''}> Batch <b>${esc(b)}</b></label>`).join('') : '<span class="note">No batches yet: make a join code in <b>Students &amp; codes</b> first, or type a batch below.</span>'}</div>
    <label class="note" style="display:block;margin-top:8px">Another batch (optional)<input id="bx" placeholder="e.g. B4" style="margin-left:8px;width:90px"></label>
    <h3 style="margin-top:18px">When do students see the answer key and their score?</h3>
    <div class="radio">
      <label><input type="radio" name="kr" value="manual" checked> When I press <b>Release key</b> (recommended)</label>
      <label><input type="radio" name="kr" value="end"> Automatically when the test window ends</label>
      <label><input type="radio" name="kr" value="instant"> Immediately after each student submits</label>
    </div>
    <div id="f-code"><h3 style="margin-top:18px">Start code</h3>
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><span class="code" id="cd">${showCode(W.code)}</span><button class="btn" id="rg">New code</button>
      <span class="note" id="cdn"></span></div></div>
    <p class="note" id="pm" style="margin-top:14px"></p><div class="prog" id="pw" style="display:none"><i id="pb"></i></div>
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:12px"><button class="btn" id="back">← Back to check</button><button class="btn g big" id="pub">Publish test</button></div></div>`);
  $('#rg').onclick = () => { W.code = code8(); $('#cd').textContent = showCode(W.code); };
  const mode = () => $$('[name=md]').find(r => r.checked).value;
  const win = () => {
    const o = new Date(`${$('#od').value}T${$('#ot').value}`);
    const c = $('#cl').value === 'c' ? new Date(`${$('#cd2').value}T${$('#ct').value}`) : new Date(o.getTime() + (+$('#cl').value) * 86400000);
    return [o, c];
  };
  const fmtW = d => d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const sync = () => {
    const w = mode() === 'window';
    $('#f-fixed').style.display = w ? 'none' : ''; $('#f-win').style.display = w ? '' : 'none';
    $('#cdn').textContent = w ? 'Share it in class or on the batch group when the window opens. The paper is locked with this code: nobody can open it without the code.' : 'Read it out in class at the start time. The paper is locked with this code, so nobody can open it before.';
    $('#f-cust').style.display = $('#cl').value === 'c' ? '' : 'none';
    const lab = $$('[name=kr]')[1].parentElement; lab.lastChild.textContent = w ? ' Automatically when the window closes' : ' Automatically when the test window ends';
    if (w) { const [o, c] = win(); const du = +$('#du').value || 180; $('#wsum').innerHTML = isNaN(o) || isNaN(c) ? '' : c <= o ? '<b style="color:var(--red)">The window must close after it opens.</b>'
      : `Students can start any time from <b>${fmtW(o)}</b> to <b>${fmtW(c)}</b>. The test must be finished by the closing time, so to get the full ${du} minutes a student should start by <b>${fmtW(new Date(c.getTime() - du * 60000))}</b>. Students need the start code to open the paper; airplane mode and the leave-screen rules still apply.`; }
  };
  $$('[name=md]').forEach(r => r.onchange = sync); ['#od', '#ot', '#cl', '#cd2', '#ct', '#du'].forEach(q => $(q).addEventListener('input', sync)); $('#cl').onchange = sync; sync();
  $('#back').onclick = () => { W.step = 3; render(); };
  $('#pub').onclick = async () => {
    const msg = t => { $('#pm').innerHTML = t; };
    const batches = [...new Set($$('#bts input:checked').map(i => i.value).concat($('#bx').value.trim() ? [$('#bx').value.trim().toUpperCase().replace(/\s+/g, '')] : []))];
    if (!batches.length) return msg('<b style="color:var(--red)">Choose at least one batch.</b>');
    const M = mode(); let start, close = null;
    if (M === 'window') {
      [start, close] = win();
      if (isNaN(start) || isNaN(close)) return msg('<b style="color:var(--red)">Set when the window opens and closes.</b>');
      if (close <= start) return msg('<b style="color:var(--red)">The window must close after it opens.</b>');
      if (close.getTime() < Date.now()) return msg('<b style="color:var(--red)">This window has already closed.</b>');
    } else {
      start = new Date(`${$('#dt').value}T${$('#tm').value}`);
      if (isNaN(start)) return msg('<b style="color:var(--red)">Set the date and start time.</b>');
      if (start.getTime() + (+$('#lt').value || 0) * 60000 < Date.now() && !confirm('This start time is already over. Publish anyway?')) return;
    }
    if (!navigator.onLine) return msg('<b style="color:var(--red)">You are offline. Connect to the internet to publish.</b>');
    $('#pub').disabled = true; $('#back').disabled = true; $('#pw').style.display = '';
    try {
      const id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const questions = W.qs.map(q => ({ n: q.n, sub: q.sub, sec: q.sec, type: q.type, img: 'q' + q.n, w: q.w, h: q.h, scale: q.scale }));
      const meta = { id, title: $('#ti').value.trim() || 'Test', subtitle: `Theta Academy · Batch ${batches.join(', ')} · ${M === 'window' ? 'open till ' + close.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`,
        batches, duration: +$('#du').value || 180, maxMarks: W.qs.length * 4, startAt: start.getTime(), lateMin: M === 'window' ? 0 : +$('#lt').value || 0, mode: M, closeAt: close ? close.getTime() : null,
        keyRelease: $$('[name=kr]').find(r => r.checked).value, marking: { mcq: [4, -1], num: [4, -1] },
        rules: { requireOffline: $('#ap').value === '1', maxLeaves: $('#lv').value === '' ? 5 : +$('#lv').value, grace: 30, v: 2 }, questions, syllabus: $('#sy').value.trim() };
      msg('Locking the paper with the start code…');
      const images = {}; for (const q of W.qs) images[q.n] = q.blob;
      const L = await lock({ questions }, images, W.code);
      meta.salt = L.salt; meta.iv = L.iv; meta.bytes = L.cipher.length;
      msg(`Uploading the locked paper (${(L.cipher.length / 1048576).toFixed(1)} MB)…`);
      await FB.publishTest(meta, L.cipher, { key: Object.fromEntries(W.qs.map(q => [q.n, W.key[q.n] ?? null])), startCode: W.code, notes: W.notes || {} }, (d, n) => { $('#pb').style.width = (100 * d / n) + '%'; });
      if (W.sol) { msg('Saving the detailed solutions for the result emails…'); try { await FB.putSolutions(id, new Uint8Array(await W.sol.arrayBuffer()), W.sol.name); } catch (e) { console.warn('solutions', e); } }
      W.step = 5; W.pack = Object.assign(meta, { startCode: W.code }); render();
    } catch (e) { $('#pub').disabled = false; $('#back').disabled = false; msg(`<b style="color:var(--red)">Could not publish: ${esc(e.message)}</b>${e.code === 'permission-denied' ? ' — check that the Firestore rules are published and you are signed in with a teacher account.' : ''}`); }
  };
}
function published() {
  const p = W.pack;
  shell(`${steps(5)}<div class="card" style="text-align:center"><div style="font-size:46px">✅</div><h2>Published: ${esc(p.title)}</h2>
    ${p.mode === 'window' ? `<p>Open from <b>${dt(p.startAt)} ${tm(p.startAt)}</b> to <b>${dt(p.closeAt)} ${tm(p.closeAt)}</b> · ${p.duration} min · ${p.questions.length} questions · Batch ${p.batches.map(esc).join(', ')}</p>
    <p class="note">Start code — share it in class or on the batch group when the window opens</p><span class="code">${esc(showCode(p.startCode))}</span>` : `<p>${new Date(p.startAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} at ${tm(p.startAt)} · ${p.duration} min · ${p.questions.length} questions · Batch ${p.batches.map(esc).join(', ')}</p>
    <p class="note">Start code to read out in class</p><span class="code">${esc(showCode(p.startCode))}</span>`}
    <div style="display:flex;gap:10px;justify-content:center;margin-top:20px;flex-wrap:wrap"><button class="btn b big" id="run">Test run this paper</button><button class="btn big" id="all">Go to Tests</button><button class="btn big" id="another">Upload another</button></div>
    <div class="info" style="text-align:left">Students of Batch ${p.batches.map(esc).join(', ')} now see this test in their app and calendar (it appears the next time their app is online).  ${p.mode === 'window' ? 'They can start any time until the window closes, with the start code.' : `The paper downloads to their device from ${tm(p.startAt - 3600000)}.`}</div></div>`);
  $('#run').onclick = () => { location.href = `./?t=${encodeURIComponent(p.id)}&preview=1`; };
  $('#all').onclick = () => { W = null; TAB = 'tests'; render(); };
  $('#another').onclick = () => { W = { step: 1 }; render(); };
}

/* ---------------- scoring (same rules as the exam page) ---------------- */
function correct(q, a, k) {
  if (k == null) return null; const ks = String(k).toUpperCase();
  if (ks === 'BONUS' || ks === 'DROP') return 'bonus';
  if (a == null || a === '') return null;
  const alts = ks.split(/\s*(?:\||,|\bOR\b)\s*/);
  if (q.type === 'num') return alts.some(x => { const r = x.split(/\s*(?:TO|\.\.)\s*/); return r.length === 2 ? +a >= +r[0] - 1e-9 && +a <= +r[1] + 1e-9 : Math.abs(+a - +x) < 1e-9; });
  return alts.includes(String(a));
}
async function scored(t) {
  const [res, kd] = await Promise.all([FB.listResults(t.id), FB.teacherKey(t.id)]);
  const key = kd.key || {}, mk = ty => (t.marking || {})[ty] || [4, -1];
  const rows = res.map(r => {
    let total = 0; const bySub = {}, cnt = { c: 0, w: 0 }, per = {};
    for (const q of t.questions) {
      const a = (r.ans || {})[q.n], c = correct(q, a, key[q.n]); let m = 0; per[q.n] = a == null || a === '' ? null : c;
      if (c === 'bonus' || c === true) { m = mk(q.type)[0]; if (a != null && a !== '' || c === 'bonus') cnt.c++; } else if (a != null && a !== '' && c === false) { m = mk(q.type)[1]; cnt.w++; }
      total += m; bySub[q.sub] = (bySub[q.sub] || 0) + m;
    }
    return Object.assign({}, r, { per, total, bySub, nc: cnt.c, nw: cnt.w, attempted: Object.values(r.ans || {}).filter(v => v != null && v !== '').length });
  }).sort((a, b) => b.total - a.total || (a.used || 0) - (b.used || 0));
  rows.forEach((r, i) => r.rank = i && r.total === rows[i - 1].total ? rows[i - 1].rank : i + 1);
  return rows;
}

/* ---------------- Student test log (every exit, the internet, and every answer / review mark) ---------------- */
const mmss = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
function logKind(l) {
  if (l.type === 'q') return /marked for review|review mark removed/.test(l.detail) && !/answered|changed|cleared/.test(l.detail) ? 'mark' : 'ans';
  if (l.type === 'leave' || l.type === 'resume') return 'away';
  if (l.type === 'internet') return 'net';
  return l.type === 'start' || l.type === 'submit' ? 'edge' : 'other';
}
function logSum(r) {
  const L = r.log || [], g = { away: 0, short: 0, long: 0, awayS: 0, reopen: 0, net: 0, netS: 0, changed: 0, cleared: 0, marked: 0, shots: 0 };
  for (const l of L) {
    const k = logKind(l);
    if (k === 'away') { g.away++; if (l.type === 'resume') g.reopen++; const counted = l.counted != null ? l.counted : l.bad; if (counted) g.long++; else g.short++;
      const sx = l.secs != null ? l.secs : ((/(\d+):(\d+)/.exec(l.detail) || []).slice(1).reduce((a, x, i) => a + (+x) * (i ? 1 : 60), 0) || (/(\d+)s\b/.exec(l.detail) || [0, 0])[1] * 1); g.awayS += sx; }
    if (k === 'net' && (l.net === 'on' || /came on/.test(l.detail))) g.net++;
    if (k === 'net' && l.net === 'off') g.netS += l.secs || 0;
    if (l.type === 'q') { if (/changed/.test(l.detail)) g.changed++; if (/cleared/.test(l.detail)) g.cleared++; if (/marked for review/.test(l.detail)) g.marked++; }
    if (l.type === 'screenshot') g.shots++;
  }
  return g;
}
const devName = ua => { const os = /Android/i.test(ua) ? 'Android phone' : /iPhone|iPad/i.test(ua) ? 'iPhone / iPad' : /Windows/i.test(ua) ? 'Windows laptop' : /Mac OS/i.test(ua) ? 'Mac' : /CrOS/i.test(ua) ? 'Chromebook' : /Linux/i.test(ua) ? 'Linux computer' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''; return os + (br ? ' · ' + br : ''); };
function logDlg(t, r) {
  const L = (r.log || []).slice().sort((a, b) => a.t - b.t), g = logSum(r), t0 = r.started || (L[0] && L[0].t) || 0;
  const max = ((t.rules || {}).maxLeaves ?? 5) === 3 && !(t.rules || {}).v ? 5 : ((t.rules || {}).maxLeaves ?? 5);
  const how = { time: 'Time over', candidate: 'Submitted by the student', manual: 'Submitted by the student', left: 'Auto-submitted: left the screen too often', internet: 'Auto-submitted: internet left on' }[r.reason] || (r.reason || '—');
  const tag = l => { const k = logKind(l), counted = l.counted != null ? l.counted : l.bad;
    if (k === 'away') return counted ? `<span class="lt lt-red">${l.type === 'resume' ? 'Reopened' : 'Away'} · chance used</span>` : `<span class="lt lt-amb">${l.type === 'resume' ? 'Reopened' : 'Away'} · under 30 s</span>`;
    if (k === 'net') return l.net === 'off' ? `<span class="lt ${l.counted ? 'lt-red' : 'lt-blu'}">Internet off</span>` : `<span class="lt ${l.counted ? 'lt-red' : 'lt-blu'}">Internet ${l.net === 'still on' ? 'still on · chance used' : 'on'}</span>`;
    if (k === 'mark') return '<span class="lt lt-pur">Review</span>';
    if (k === 'ans') return `<span class="lt ${/marked for review/.test(l.detail) ? 'lt-pur' : 'lt-gry'}">Answer</span>`;
    if (k === 'edge') return `<span class="lt lt-ink">${l.type === 'start' ? 'Start' : 'Submit'}</span>`;
    return `<span class="lt lt-red">${esc(l.type)}</span>`; };
  const rowsH = L.map(l => `<tr data-k="${logKind(l)}"><td class="num">${new Date(l.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td><td class="num note">+${mmss((l.t - t0) / 1000)}</td><td>${tag(l)}</td><td>${esc(String(l.detail).replace(/by you\b/, 'by the student'))}</td></tr>`).join('');
  const st = q => { const a = (r.ans || {})[q.n], has = a != null && a !== '', m = !!(r.mark || {})[q.n], seen = has || m || ((r.time || {})[q.n] || 0) > 0;
    return !seen ? 'nv' : m ? (has ? 'amr' : 'mr') : (has ? 'a' : 'na'); };
  const subs = [...new Set(t.questions.map(q => q.sub))];
  const pal = subs.map(s => `<div class="lp-sub">${SUBN[s] || s}</div><div class="lp-grid">${t.questions.filter(q => q.sub === s).map(q => { const a = (r.ans || {})[q.n], c = (r.per || {})[q.n];
    return `<div class="lp-q lp-${st(q)}" title="Q${q.n}"><b>${q.n}</b><span class="lp-ans">${a != null && a !== '' ? (q.type === 'num' ? esc(String(a)) : '(' + esc(String(a)) + ')') : '—'}${c === true || c === 'bonus' ? ' <i class="ok">✓</i>' : c === false ? ' <i class="no">✗</i>' : ''}</span><span class="lp-t">${mmss((r.time || {})[q.n] || 0)}</span></div>`; }).join('')}</div>`).join('');
  const d = document.createElement('div'); d.className = 'ov';
  d.innerHTML = `<div class="dlg logdlg"><div class="row" style="display:flex;align-items:flex-start;gap:10px"><div style="flex:1"><h2 style="margin:0">${esc(r.name)} — test log</h2><p class="note" style="margin:4px 0 0">${r.roll ? 'Roll ' + esc(r.roll) + ' · ' : ''}${esc(r.batch || '')}${r.device ? ` · <span title="${esc(r.device)}">${esc(devName(r.device))}</span>` : ''}</p></div><button class="btn" data-x>Close</button></div>
    <div class="lsum">
      <div><b>${r.leaves || 0} / ${max}</b>chances used</div>
      <div><b>${g.away}</b>times left the screen<span>${g.short} under 30 s · ${g.long} counted</span></div>
      <div><b>${mmss(g.awayS)}</b>total time away${g.reopen ? `<span>page reopened ${g.reopen}×</span>` : ''}</div>
      <div><b>${g.net}</b>internet came on${g.netS ? `<span>${mmss(g.netS)} online</span>` : ''}</div>
      <div><b>${g.changed}</b>answers changed<span>${g.cleared} cleared · ${g.marked} marked for review</span></div>
      <div><b style="font-size:14px">${esc(how)}</b>${r.submitted ? new Date(r.submitted).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}${g.shots ? `<span style="color:var(--red)">${g.shots} screenshot attempt${g.shots === 1 ? '' : 's'}</span>` : ''}</div>
    </div>
    <div class="ltabs"><button class="btn b" data-tab="tl">Timeline (${L.length})</button><button class="btn" data-tab="pal">Question palette</button></div>
    <div data-pane="tl"><div class="lfil">${[['all', 'Everything'], ['away', 'Leaving the screen'], ['net', 'Internet'], ['ans', 'Answers'], ['mark', 'Review marks']].map(([k, l], i) => `<button class="chipb ${i ? '' : 'on'}" data-f="${k}">${l}</button>`).join('')}</div>
      <div class="lscroll"><table class="ltl"><tr><th>Time</th><th>Into test</th><th>Event</th><th>Details</th></tr>${rowsH || '<tr><td colspan="4" class="note">No events recorded.</td></tr>'}</table></div></div>
    <div data-pane="pal" hidden><div class="lp-key"><span class="lp-q lp-nv"></span>Not visited<span class="lp-q lp-na"></span>Not answered<span class="lp-q lp-a"></span>Answered<span class="lp-q lp-mr"></span>Marked for review<span class="lp-q lp-amr"></span>Answered &amp; marked</div><div class="lscroll">${pal}</div><p class="note">Each box: the final answer, ✓ / ✗ against the key, and time spent on the question.</p></div></div>`;
  d.onclick = e => { if (e.target === d || e.target.closest('[data-x]')) d.remove(); };
  d.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { d.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('b', x === b)); d.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== b.dataset.tab); });
  d.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { d.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); const f = b.dataset.f;
    d.querySelectorAll('.ltl tr[data-k]').forEach(tr => tr.hidden = !(f === 'all' || tr.dataset.k === f || (f === 'all' && tr.dataset.k === 'edge'))); });
  document.body.appendChild(d);
}

/* ---------------- Results ---------------- */
async function resultsTab() {
  shell(busy('Loading results…'));
  let tests; try { tests = await FB.listTests(); } catch (e) { return shell(fail(e)); }
  if (!tests.length) return shell(`<div class="card"><h2>Results</h2><div class="empty">No tests yet.</div></div>`);
  const t = tests.find(x => x.id === RES_T) || tests[0]; RES_T = t.id;
  let rows, studs; try { [rows, studs] = await Promise.all([scored(t), FB.listStudents()]); } catch (e) { return shell(fail(e)); }
  const done = new Set(rows.map(r => r.uid));
  const missing = studs.filter(s => s.batch && t.batches.includes(s.batch) && !s.blocked && !done.has(s.uid));
  const subs = [...new Set(t.questions.map(q => q.sub))];
  const avg = rows.length ? (rows.reduce((a, r) => a + r.total, 0) / rows.length).toFixed(1) : '—';
  shell(`<div class="card"><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><h2 style="margin:0">Results</h2>
      <select id="ts" style="font-size:14px;padding:6px 8px">${tests.map(x => `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${esc(x.title)} · ${dt(x.startAt)}</option>`).join('')}</select>
      <span style="margin-left:auto"></span><button class="btn g" id="rm">Release results &amp; email</button><button class="btn" id="rf">Refresh</button><button class="btn b" id="csv" ${rows.length ? '' : 'disabled'}>Download CSV</button></div>
    <div class="sumrow"><div><b>${rows.length}</b>submitted</div><div><b>${missing.length}</b>not submitted yet</div><div><b>${avg}</b>average / ${t.maxMarks}</div><div><b>${rows.length ? rows[0].total : '—'}</b>top score</div>
      <div><b>${rows.filter(r => r.reason === 'internet' || r.reason === 'left').length}</b>auto-submitted</div><div><b>${t.keyReleased ? 'Released' : 'Hidden'}</b>answer key</div></div>
    ${rows.length ? `<table class="tl"><tr><th>Rank</th><th>Student</th><th>Batch</th><th>Score</th>${subs.map(s => `<th>${SUBN[s]}</th>`).join('')}<th>Correct / wrong</th><th>Time used</th><th>Chances used</th><th>Submitted</th><th></th></tr>
    ${rows.map((r, i) => `<tr><td><b>${r.rank}</b></td><td><b>${esc(r.name)}</b><div class="note">${r.roll ? 'Roll ' + esc(r.roll) : ''}</div></td><td>${esc(r.batch || '')}</td><td><b>${r.total}</b> / ${t.maxMarks}</td>
      ${subs.map(s => `<td>${r.bySub[s] ?? 0}</td>`).join('')}<td>${r.nc} / ${r.nw}<div class="note">${r.attempted} attempted</div></td><td>${Math.round((r.used || 0) / 60)} min</td>
      <td>${r.leaves ? `<span class="pill bad">${r.leaves}</span>` : '0'}${(() => { const g = logSum(r); return g.away + g.net ? `<div class="note">${g.away ? `left ${g.away}× (${g.short} short) · ${mmss(g.awayS)} away` : ''}${g.away && g.net ? '<br>' : ''}${g.net ? `internet on ${g.net}×` : ''}</div>` : ''; })()}${r.reason === 'internet' ? '<div class="note" style="color:var(--red)">auto-submitted: internet on</div>' : r.reason === 'left' ? '<div class="note" style="color:var(--red)">auto-submitted: left the screen</div>' : r.reason === 'time' ? '<div class="note">time over</div>' : ''}</td>
      <td class="note">${r.submitted ? new Date(r.submitted).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</td>
      <td><button class="btn" data-log="${i}">Log</button> <button class="btn" data-rt="${i}">Allow retake</button></td></tr>`).join('')}</table>` : '<div class="empty">No submissions yet. Answers arrive when each student\'s device is back online after the test.</div>'}
    ${missing.length ? `<h3 style="margin-top:18px">Not submitted yet (${missing.length})</h3><p class="note">${missing.map(s => esc(s.name) + (s.roll ? ` (${esc(s.roll)})` : '')).join(' · ')}</p>` : ''}</div>`);
  $('#ts').onchange = e => { RES_T = e.target.value; render(); };
  $('#rf').onclick = render;
  $('#rm').onclick = () => mailDlg(t, tests);
  $$('[data-log]').forEach(b => b.onclick = () => logDlg(t, rows[+b.dataset.log]));
  $$('[data-rt]').forEach(b => b.onclick = async () => { const r = rows[+b.dataset.rt]; if (!confirm(`Delete ${r.name}'s submission so they can take "${t.title}" again? Their answers are lost.`)) return; await FB.deleteResult(t.id, r.uid); render(); });
  $('#csv').onclick = () => {
    const head = ['Rank', 'Name', 'Roll', 'Batch', 'Email', 'Score', ...subs.map(s => SUBN[s]), 'Correct', 'Wrong', 'Attempted', 'Minutes used', 'Chances used', 'Times left screen', 'Under 30 s', 'Time away (s)', 'Internet on (times)', 'Answers changed', 'Marked for review', 'How submitted', 'Submitted at'];
    const lines = [head].concat(rows.map(r => [r.rank, r.name, r.roll || '', r.batch || '', r.email || '', r.total, ...subs.map(s => r.bySub[s] ?? 0), r.nc, r.nw, r.attempted, Math.round((r.used || 0) / 60), r.leaves || 0, ...(g => [g.away, g.short, Math.round(g.awayS), g.net, g.changed, g.marked])(logSum(r)), r.reason || '', r.submitted ? new Date(r.submitted).toLocaleString() : '']));
    const csv = lines.map(l => l.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = t.title.replace(/[^\w-]+/g, '_') + '_results.csv'; a.click();
  };
}

/* ---------------- Students & batch codes ---------------- */
async function studentsTab() {
  shell(busy('Loading students…'));
  let codes, studs; try { [codes, studs] = await Promise.all([FB.listCodes(), FB.listStudents()]); } catch (e) { return shell(fail(e)); }
  const batches = [...new Set(codes.map(c => c.batch).concat(studs.map(s => s.batch).filter(Boolean)))].sort();
  const shown = studs.filter(s => ST_F === 'all' ? true : ST_F === 'none' ? !s.batch : s.batch === ST_F).sort((a, b) => (a.batch || 'zz').localeCompare(b.batch || 'zz') || String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true }) || a.name.localeCompare(b.name));
  shell(`<div class="card"><h2>Batch join codes</h2>
    <p class="note">A student types the code once in their profile and joins that batch. Turn a code off to stop new students joining with it (students already in stay).</p>
    ${codes.length ? `<table class="tl"><tr><th>Code</th><th>Batch</th><th>Students</th><th>Status</th><th></th></tr>${codes.map(c => `<tr><td><b style="font:800 17px ui-monospace,monospace;letter-spacing:2px;color:var(--blue)">${esc(c.code)}</b></td><td>${esc(c.batch)}</td>
      <td>${studs.filter(s => s.code === c.code).length}</td><td>${c.active ? '<span class="pill ok">On</span>' : '<span class="pill">Off</span>'}</td><td><button class="btn" data-ca="${esc(c.code)}" data-on="${c.active ? 0 : 1}">${c.active ? 'Turn off' : 'Turn on'}</button></td></tr>`).join('')}</table>` : '<div class="empty">No codes yet.</div>'}
    <div style="display:flex;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap"><label class="note">Batch <input id="nb" placeholder="e.g. B3" style="width:90px;margin-left:6px"></label><button class="btn b" id="mk">Make a join code</button><span class="note" id="mm"></span></div></div>
  <div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h2 style="margin:0">Students (${studs.length})</h2><span style="margin-left:auto"></span>
    ${[['all', 'All'], ...batches.map(b => [b, 'Batch ' + b]), ['none', 'Not in a batch']].map(([k, l]) => `<button class="btn ${ST_F === k ? 'b' : ''}" data-f="${esc(k)}">${esc(l)}</button>`).join('')}</div>
    ${shown.length ? `<table class="tl" style="margin-top:12px"><tr><th>Name</th><th>Roll</th><th>Batch</th><th>Phone</th><th>School</th><th>Email</th><th>Joined</th><th>Status</th><th></th></tr>
    ${shown.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.roll || '—')}</td><td>${esc(s.batch || '—')}</td><td>${esc(s.phone || '')}</td><td>${esc(s.school || '')}</td><td class="note">${esc(s.email)}</td>
      <td class="note">${s.created ? new Date(s.created).toLocaleDateString() : ''}</td><td>${s.blocked ? '<span class="pill bad">Removed</span>' : s.batch ? '<span class="pill ok">Active</span>' : '<span class="pill">App only</span>'}</td>
      <td>${s.batch || s.blocked ? `<button class="btn" data-bl="${s.uid}" data-on="${s.blocked ? 0 : 1}">${s.blocked ? 'Restore' : 'Remove'}</button>` : ''}</td></tr>`).join('')}</table>` : '<div class="empty" style="margin-top:12px">Nobody here yet. Students appear after they sign in to the app and save their profile.</div>'}</div>`);
  $('#mk').onclick = async () => { const b = $('#nb').value.trim(); if (!b) { $('#mm').textContent = 'Type the batch name first.'; return; } $('#mk').disabled = true; try { const c = await FB.createCode(b); $('#mm').innerHTML = `New code <b>${esc(c)}</b> for Batch ${esc(b.toUpperCase())}`; setTimeout(render, 900); } catch (e) { $('#mm').textContent = 'Could not make the code: ' + e.message; $('#mk').disabled = false; } };
  $$('[data-ca]').forEach(b => b.onclick = async () => { await FB.setCodeActive(b.dataset.ca, b.dataset.on === '1'); render(); });
  $$('[data-f]').forEach(b => b.onclick = () => { ST_F = b.dataset.f; render(); });
  $$('[data-bl]').forEach(b => b.onclick = async () => { const on = b.dataset.on === '1'; if (on && !confirm('Remove this student from their batch? They stop seeing your tests.')) return; await FB.setBlocked(b.dataset.bl, on); render(); });
}

boot();
