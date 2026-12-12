/* Result emails: one personal report per student (score, rank, medal, subjects, batch average, change since the last test,
   analysis & steps to improve), sent from the teacher's Gmail with the detailed-solutions PDF attached. */
const SUBN = { p: 'Physics', c: 'Chemistry', m: 'Maths' };
const MEDAL = { 1: ['🥇', 'GOLD'], 2: ['🥈', 'SILVER'], 3: ['🥉', 'BRONZE'] };
export const ACADEMY = ['Theta Academy, Samta Colony, Raipur', '9981012444'];
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const first = name => { const w = String(name || 'Student').trim().split(/\s+/); return w.find(x => !/\.$/.test(x) && x.length > 2 && !/^(mr|ms|mrs|md|mohd|km|kumari|sri|shri)$/i.test(x)) || w[0]; };
const dlong = ms => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const has = v => v != null && v !== '';
const ansShow = (q, v) => !has(v) ? '—' : q.type === 'mcq' ? `(${v})` : String(v);
const keyShow = (q, k) => q.type === 'mcq' ? `(${String(k).split(/\s*[|,]\s*/).join(' or ')})` : String(k).replace(/\s*TO\s*/i, ' to ');
/* "Q17–Q23, Q26–Q28" */
function runs(ns) {
  const out = []; let a = null, b = null;
  for (const n of [...ns].sort((x, y) => x - y)) { if (a == null) { a = b = n; continue; } if (n === b + 1) { b = n; continue; } out.push(a === b ? `Q${a}` : `Q${a}–Q${b}`); a = b = n; }
  if (a != null) out.push(a === b ? `Q${a}` : `Q${a}–Q${b}`);
  return out.join(', ');
}
export const series = title => { const m = String(title || '').match(/\b([A-Za-z]+)[- ]?(\d+)\b/); return m ? m[1].toUpperCase() : null; };
export const shortName = title => { const m = String(title || '').match(/\b([A-Za-z]+[- ]?\d+)\b/); return m ? m[1] : String(title || 'the last test'); };

/* t: test (questions, marking, title, startAt, maxMarks, syllabus); rows: scored results with rank; key: answer key; notes: {n: key idea}
   prev: { t, rows } of the previous test (or null); hasPdf: attachment present */
export function buildReport(t, rows, r, ctx) {
  const { key = {}, notes = {}, prev = null, hasPdf = false } = ctx;
  const nm = first(r.name), N = rows.length;
  const mk = ty => (t.marking || {})[ty] || [4, -1];
  const subs = [...new Set(t.questions.map(q => q.sub))];
  const subMax = s => t.questions.filter(q => q.sub === s).reduce((a, q) => a + mk(q.type)[0], 0);
  const avg = N ? rows.reduce((a, x) => a + x.total, 0) / N : 0, top = N ? Math.max(...rows.map(x => x.total)) : 0;
  // per-question outcome for this student
  const per = t.questions.map(q => {
    const a = (r.ans || {})[q.n], k = key[q.n]; const ks = String(k ?? '').toUpperCase();
    let res = 'u';
    if (ks === 'BONUS' || ks === 'DROP') res = 'b';
    else if (has(a) && k != null) { const alts = ks.split(/\s*(?:\||,|\bOR\b)\s*/); const ok = q.type === 'num' ? alts.some(x => { const rr = x.split(/\s*(?:TO|\.\.)\s*/); return rr.length === 2 ? +a >= +rr[0] - 1e-9 && +a <= +rr[1] + 1e-9 : Math.abs(+a - +x) < 1e-9; }) : alts.includes(String(a)); res = ok ? 'c' : 'w'; }
    return { q, a, k, res };
  });
  const wrong = per.filter(x => x.res === 'w'), skipped = per.filter(x => x.res === 'u'), correct = per.filter(x => x.res === 'c');
  const attempted = wrong.length + correct.length, acc = attempted ? correct.length / attempted : 0;
  const neg = wrong.reduce((a, x) => a - mk(x.q.type)[1], 0);
  // the previous test
  let prevLine = '', delta = null, best = false;
  if (prev && prev.rows) {
    const pr = prev.rows.find(x => x.uid === r.uid);
    if (pr) {
      delta = r.total - pr.total;
      const ds = rows.map(x => { const p = prev.rows.find(y => y.uid === x.uid); return p ? x.total - p.total : null; }).filter(d => d != null);
      best = delta > 0 && ds.length > 1 && delta === Math.max(...ds);
      const pn = shortName(prev.t.title);
      prevLine = `In ${pn} you scored ${pr.total} (rank ${pr.rank}). ` + (delta > 0
        ? `This is ${delta >= 15 ? 'a big jump' : 'an improvement'} of +${delta} marks${best ? ' — the biggest improvement in the batch!' : '.'}`
        : delta === 0 ? 'You held the same score — now let’s push it up with the points below.'
        : `This is ${-delta} marks lower — the points below show exactly where to win them back.`);
    }
  }
  const medal = MEDAL[r.rank];
  const syl = t.syllabus ? `, ${t.syllabus}` : '';
  const ttl = t.syllabus ? String(t.title).replace(new RegExp('\\s*[·|:–-]\\s*' + t.syllabus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i'), '').trim() : t.title;
  const open = `Here is your analysis of ${/^the\b/i.test(ttl) ? '' : 'the '}${ttl} (${dlong(t.startAt)}${syl}). ` +
    (medal ? `Congratulations! You scored ${r.total} / ${t.maxMarks} and stood ${ord(r.rank)}, winning the ${medal[0]} ${medal[1]}.`
      : `${delta != null && delta > 0 ? 'Well done! ' : ''}You scored ${r.total} / ${t.maxMarks} and stood ${ord(r.rank)} of ${N}.`);
  const subLine = subs.map(s => `${SUBN[s]}: ${r.bySub[s] ?? 0} / ${subMax(s)}`).concat([`Batch average: ${Number(avg.toFixed(1))}`, `Highest: ${top}`]).join(' | ');

  // analysis & steps to improve
  const B = [];
  if (attempted && !wrong.length) B.push(`Zero negative marks — every question you attempted was correct. Excellent accuracy.`);
  else if (wrong.length) B.push(`You lost ${neg} mark${neg === 1 ? '' : 's'} to ${wrong.length} wrong answer${wrong.length === 1 ? '' : 's'} (${runs(wrong.map(x => x.q.n))}); accuracy ${Math.round(acc * 100)}%. Before marking an answer, re-read what is asked and check signs, units and the last step.`);
  for (const s of subs) {
    const sc = r.bySub[s] ?? 0, mx = subMax(s), f = mx ? sc / mx : 0;
    const sw = wrong.filter(x => x.q.sub === s).length, su = skipped.filter(x => x.q.sub === s).length;
    if (subs.length === 1 && f >= 0.35) continue;
    if (f >= 0.6) B.push(`${SUBN[s]} ${sc}/${mx} is strong${sw ? '' : ' — not a single wrong answer here'}. Keep this level.`);
    else if (f < 0.35 && subs.length > 1) B.push(`${SUBN[s]} ${sc}/${mx} needs the most work${su > sw ? ': most of the loss is unattempted questions' : sw ? `: ${sw} wrong answer${sw === 1 ? '' : 's'} cost you marks` : ''}.`);
  }
  for (const x of wrong.slice(0, 4)) B.push(`Q${x.q.n}: you answered ${ansShow(x.q, x.a)}, the correct answer is ${keyShow(x.q, x.k)}.${notes[x.q.n] ? ' ' + notes[x.q.n] : ''}`);
  if (wrong.length > 4) B.push(`Also re-solve ${runs(wrong.slice(4).map(x => x.q.n))} from the solutions.`);
  if (skipped.length) {
    const bySub = subs.map(s => [s, skipped.filter(x => x.q.sub === s)]).filter(([, v]) => v.length).sort((a, b) => b[1].length - a[1].length);
    const [s0, v0] = bySub[0]; const half = Math.ceil(v0.length / 2);
    const gain = Math.round(half * (acc * mk('mcq')[0] + (1 - acc) * mk('mcq')[1]));
    B.push(`${subs.length > 1 ? SUBN[s0] + ': you' : 'You'} skipped ${v0.length} question${v0.length === 1 ? '' : 's'} (${runs(v0.map(x => x.q.n))}).${attempted && gain > 0 ? ` With your accuracy, attempting even half of these can add about ${gain} marks.` : ''} Practise these question types${t.syllabus ? ` from ${t.syllabus}` : ''} in the app's Practice tab.`);
    if (bySub.length > 1) B.push(`Also skipped: ${bySub.slice(1).map(([s, v]) => `${SUBN[s]} ${runs(v.map(x => x.q.n))}`).join('; ')}.`);
  }
  if (r.reason === 'left') B.push(`Your test was submitted automatically because the test screen was left too many times. Next time keep the test open until you submit.`);
  else if (r.reason === 'internet') B.push(`Your test was submitted automatically because the internet came on during the test. Keep airplane mode on until you press Submit.`);
  else if (r.reason === 'time' && skipped.length > 3) B.push(`The time ran out with ${skipped.length} questions unattempted: in round 1 leave any question that takes more than 2 minutes and come back to it.`);
  if (bad(B)) B.push(`Re-solve every question you got wrong or skipped before the next test.`);

  const sol = hasPdf
    ? `The detailed solutions of ${shortName(t.title)} are attached: every question is printed as in your paper, followed by its step-wise solution. Re-attempt each wrong or skipped question on your own first, then check the solution.`
    : `Your full analysis and the answer key are in the app: open Mock test → ${t.title} → View analysis. Re-attempt each wrong or skipped question on your own first, then check the answer.`;
  const cheer = medal ? `Brilliant work — keep it up, ${nm}!` : delta != null && delta > 0 ? `You are improving fast. Keep it up, ${nm}!` : delta != null && delta < 0 ? `One test does not decide anything. Fix these points and bounce back, ${nm}!` : `Every test is practice for the real one. Keep going, ${nm}!`;
  const subject = `${shortName(t.title)} result: ${r.total}/${t.maxMarks} · Rank ${r.rank}${medal ? ' ' + medal[0] : ''} — Theta Academy`;

  const text = [`Dear ${nm},`, '', [open, subLine, prevLine].filter(Boolean).join('\n'), '', 'Analysis & steps to improve', '', ...B.map(b => '* ' + b), '', sol, cheer, '', 'With best wishes,', ...ACADEMY].join('\n');
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1f2b;max-width:640px">
<p>Dear ${e(nm)},</p>
<p>${e(open)}<br><b>${e(subLine)}</b>${prevLine ? `<br>${e(prevLine)}` : ''}</p>
<p style="margin-bottom:4px"><b style="color:#0b3d91">Analysis &amp; steps to improve</b></p>
<ul style="margin-top:4px;padding-left:20px">${B.map(b => `<li style="margin:5px 0">${e(b)}</li>`).join('')}</ul>
<p>${e(sol)}<br>${e(cheer)}</p>
<p>With best wishes,<br><b>${e(ACADEMY[0])}</b><br>${e(ACADEMY[1])}</p></div>`;
  return { to: r.email, name: r.name, subject, text, html };
}
function bad(B) { return B.length < 2; }

/* RFC 822 message with an optional PDF attachment */
const b64u = s => { const u = new TextEncoder().encode(s); let b = ''; for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(b); };
const wrap = s => s.replace(/.{1,76}/g, '$&\r\n');
const hdr = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64u(s)}?=`;
export function mime({ to, name, subject, text, html }, from, pdf) {
  const B1 = 'mix_' + Math.random().toString(36).slice(2), B2 = 'alt_' + Math.random().toString(36).slice(2);
  const L = [`From: ${hdr('Theta Academy')} <${from}>`, `To: ${hdr(name || '')} <${to}>`, `Subject: ${hdr(subject)}`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B1}"`, '',
    `--${B1}`, `Content-Type: multipart/alternative; boundary="${B2}"`, '',
    `--${B2}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64u(text)),
    `--${B2}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64u(html)),
    `--${B2}--`];
  if (pdf) {
    let b = ''; for (let i = 0; i < pdf.bytes.length; i += 0x8000) b += String.fromCharCode(...pdf.bytes.subarray(i, i + 0x8000));
    L.push(`--${B1}`, `Content-Type: application/pdf; name="${pdf.name}"`, `Content-Disposition: attachment; filename="${pdf.name}"`, 'Content-Transfer-Encoding: base64', '', wrap(btoa(b)));
  }
  L.push(`--${B1}--`, '');
  return L.join('\r\n');
}
