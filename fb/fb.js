/* Theta CBT cloud: Google sign-in + Firestore (free plan, no file storage needed).
   One module shared by the main app, the exam page and the Teacher Desk.

   Firestore layout
     users/{uid}            profile: name, email, photo, phone, school, roll, batch, code, blocked
     codes/{CODE}           batch join code -> { batch, active }
     batches/{B}            { tests: { tid: summary } }  - the list a student of batch B sees
     tests/{tid}            test settings + question layout (no answers, no images)
     tests/{tid}/paper/{i}  the paper, AES-locked with the start code, in pieces under 1 MB
     tests/{tid}/key/k      answer key (students can read it only after release)
     tests/{tid}/results/{uid}  one submission per student
     tests/{tid}/public/ranks   rank list written when the key is released */
import { initializeApp } from './firebase-app.js';
import { getAuth, initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut as fbSignOut,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, EmailAuthProvider, linkWithCredential } from './firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, collection, getDocs, writeBatch, Timestamp, Bytes, deleteField, deleteDoc } from './firebase-firestore-lite.js';

const CFG = {
  apiKey: 'AIzaSyBql9diUHG2hHfkc_Bcb4fTmO0baOMLHTM', authDomain: 'theta-cbt.firebaseapp.com', projectId: 'theta-cbt',
  storageBucket: 'theta-cbt.firebasestorage.app', messagingSenderId: '792602662092', appId: '1:792602662092:web:dd3d17bd3ceacad2dede69'
};
/* the same list is in the Firestore security rules — the rules are what actually protect the data */
export const TEACHERS = ['rohit12102@iitd.ac.in', 'rohit23504@iitd.ac.in', 'thetaacademyraipur@gmail.com', 'ayaaz281208@gmail.com'];

const app = initializeApp(CFG);
const auth = getAuth(app);
const db = getFirestore(app);
const CHUNK = 900000;

/* teacher access needs a Google-verified address (the rules check email_verified too) */
export const isTeacher = u => !!(u && u.email && u.verified !== false && TEACHERS.includes(u.email.toLowerCase()));
const slim = u => u ? { uid: u.uid, name: u.displayName || '', email: (u.email || '').toLowerCase(), photo: u.photoURL || '', verified: !!u.emailVerified,
  how: (u.providerData || []).map(p => p.providerId) } : null;

/* ---------- auth ---------- */
let first = null;
export function ready() {
  if (!first) first = new Promise(res => { const off = onAuthStateChanged(auth, u => { off(); res(slim(u)); }); });
  return first;
}
export const onUser = cb => onAuthStateChanged(auth, u => cb(slim(u)));
export const currentUser = () => slim(auth.currentUser);
export async function signIn() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { return slim((await signInWithPopup(auth, p)).user); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) { await signInWithRedirect(auth, p); return null; }
    throw e;
  }
}
/* email + password: no verification mail; the only mail Firebase sends is the password-reset link */
const cleanMail = e => String(e || '').trim().toLowerCase();
export async function emailSignIn(email, pass) { return slim((await signInWithEmailAndPassword(auth, cleanMail(email), pass)).user); }
export async function emailSignUp(email, pass) { return slim((await createUserWithEmailAndPassword(auth, cleanMail(email), pass)).user); }
export const resetPassword = email => sendPasswordResetEmail(auth, cleanMail(email));
/* a Google account adds a password, so the same account (marks, profile) also opens with email + password */
export async function addPassword(pass) {
  const u = auth.currentUser; if (!u || !u.email) throw Object.assign(new Error('Not signed in'), { code: 'unauthenticated' });
  await linkWithCredential(u, EmailAuthProvider.credential(u.email, pass)); return slim(auth.currentUser);
}
export async function redirectResult() { try { const r = await getRedirectResult(auth); return r ? slim(r.user) : null; } catch (e) { return null; } }
export const signOut = () => fbSignOut(auth);
const uid = () => { if (!auth.currentUser) throw Object.assign(new Error('Not signed in'), { code: 'unauthenticated' }); return auth.currentUser.uid; };

/* ---------- profiles & batch codes ---------- */
export async function getProfile(id = uid()) { const s = await getDoc(doc(db, 'users', id)); return s.exists() ? s.data() : null; }
export async function saveProfile(p) {
  const id = uid(), now = Date.now();
  const old = await getProfile(id);
  const d = { name: p.name, email: auth.currentUser.email.toLowerCase(), photo: auth.currentUser.photoURL || '', phone: p.phone || '', school: p.school || '', roll: p.roll || '',
    batch: p.batch || null, code: p.code || null, blocked: old ? !!old.blocked : false, created: old ? old.created : now, updated: now };
  await setDoc(doc(db, 'users', id), d);
  return d;
}
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export async function checkCode(code) {
  code = normCode(code); if (code.length < 4) return null;
  try { const s = await getDoc(doc(db, 'codes', code)); return s.exists() && s.data().active ? { code, batch: s.data().batch } : null; }
  catch (e) { return null; }
}

/* ---------- student: tests ---------- */
export async function batchTests(batch) {
  const s = await getDoc(doc(db, 'batches', batch));
  const t = s.exists() ? s.data().tests || {} : {};
  return Object.entries(t).map(([id, v]) => Object.assign({ id }, v)).sort((a, b) => a.startAt - b.startAt);
}
export async function testMeta(id) { const s = await getDoc(doc(db, 'tests', id)); if (!s.exists()) return null; const d = s.data(); return Object.assign({ id }, d, { openAt: d.openAt && d.openAt.toMillis(), endAt: d.endAt && d.endAt.toMillis() }); }
export async function paper(id, n, onp) {
  const parts = [];
  for (let i = 0; i < n; i++) { const s = await getDoc(doc(db, 'tests', id, 'paper', String(i))); parts.push(s.data().d.toUint8Array()); onp && onp(i + 1, n); }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export async function answerKey(id) { try { const s = await getDoc(doc(db, 'tests', id, 'key', 'k')); return s.exists() ? s.data().key : null; } catch (e) { if (e.code === 'permission-denied') return null; throw e; } }
export async function ranks(id) { try { const s = await getDoc(doc(db, 'tests', id, 'public', 'ranks')); return s.exists() ? s.data() : null; } catch (e) { return null; } }
export async function myResult(id) { try { const s = await getDoc(doc(db, 'tests', id, 'results', uid())); return s.exists() ? s.data() : null; } catch (e) { return null; } }
export async function submitResult(id, r) {
  const ref = doc(db, 'tests', id, 'results', uid());
  try { await setDoc(ref, Object.assign({}, r, { uid: uid(), sentAt: Date.now() })); }
  catch (e) { if (e.code === 'permission-denied' && (await getDoc(ref).catch(() => null))?.exists()) return 'already'; throw e; }
  return 'sent';
}

/* ---------- teacher ---------- */
const sumOf = m => ({ title: m.title, subtitle: m.subtitle, mode: m.mode || 'fixed', closeAt: m.closeAt || null, startAt: m.startAt, duration: m.duration, lateMin: m.lateMin, keyRelease: m.keyRelease, keyReleased: !!m.keyReleased, maxMarks: m.maxMarks, qcount: m.questions.length });
export async function publishTest(meta, cipher, keyDoc, onp) {
  const id = meta.id, n = Math.ceil(cipher.length / CHUNK);
  for (let i = 0; i < n; i++) { await setDoc(doc(db, 'tests', id, 'paper', String(i)), { d: Bytes.fromUint8Array(cipher.subarray(i * CHUNK, (i + 1) * CHUNK)) }); onp && onp(i + 1, n + 1); }
  const m = Object.assign({}, meta, { chunks: n, status: 'live', keyReleased: false, created: Date.now(), by: auth.currentUser.email,
    openAt: Timestamp.fromMillis(meta.mode === 'window' ? meta.startAt : meta.startAt - 60 * 60000),
    endAt: Timestamp.fromMillis(meta.mode === 'window' ? meta.closeAt : meta.startAt + (meta.lateMin + meta.duration) * 60000) });
  const b = writeBatch(db);
  b.set(doc(db, 'tests', id, 'key', 'k'), keyDoc);
  b.set(doc(db, 'tests', id), m);
  for (const B of meta.batches) b.set(doc(db, 'batches', B), { tests: { [id]: sumOf(m) } }, { merge: true });
  await b.commit(); onp && onp(n + 1, n + 1);
  return id;
}
/* move a published test to a new time (or switch between a fixed start and a window); students' apps pick it up next time they are online */
export async function reschedule(t, s, startCode) {
  const win = s.mode === 'window';
  const patch = { mode: s.mode, startAt: s.startAt, closeAt: win ? s.closeAt : null, lateMin: win ? 0 : s.lateMin, duration: s.duration, subtitle: s.subtitle || t.subtitle || '',
    openAt: Timestamp.fromMillis(win ? s.startAt : s.startAt - 60 * 60000),
    endAt: Timestamp.fromMillis(win ? s.closeAt : s.startAt + (s.lateMin + s.duration) * 60000), rescheduled: Date.now() };
  const b = writeBatch(db);
  b.update(doc(db, 'tests', t.id), patch);
  b.delete(doc(db, 'tests', t.id, 'open', 'c'));   // every test now needs the start code typed in
  const m = Object.assign({}, t, patch);
  for (const B of t.batches) b.set(doc(db, 'batches', B), { tests: { [t.id]: sumOf(m) } }, { merge: true });
  await b.commit();
  return m;
}
export async function listTests() {
  const s = await getDocs(collection(db, 'tests'));
  return s.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(t => t.status !== 'deleted').sort((a, b) => b.startAt - a.startAt);
}
export async function teacherKey(id) { const s = await getDoc(doc(db, 'tests', id, 'key', 'k')); return s.exists() ? s.data() : { key: {} }; }
export async function setKeyReleased(t, on, rankDoc) {
  const b = writeBatch(db);
  b.update(doc(db, 'tests', t.id), { keyReleased: on });
  for (const B of t.batches) b.set(doc(db, 'batches', B), { tests: { [t.id]: { keyReleased: on } } }, { merge: true });
  if (on && rankDoc) b.set(doc(db, 'tests', t.id, 'public', 'ranks'), rankDoc);
  await b.commit();
}
export async function hideTest(t) {
  const b = writeBatch(db);
  b.update(doc(db, 'tests', t.id), { status: 'deleted' });
  for (const B of t.batches) b.set(doc(db, 'batches', B), { tests: { [t.id]: deleteField() } }, { merge: true });
  await b.commit();
}
export async function listResults(id) { const s = await getDocs(collection(db, 'tests', id, 'results')); return s.docs.map(d => d.data()); }
export const deleteResult = (id, u) => deleteDoc(doc(db, 'tests', id, 'results', u));
export async function listStudents() { const s = await getDocs(collection(db, 'users')); return s.docs.map(d => Object.assign({ uid: d.id }, d.data())); }
export const setBlocked = (u, on) => updateDoc(doc(db, 'users', u), { blocked: !!on });
export async function listCodes() { const s = await getDocs(collection(db, 'codes')); return s.docs.map(d => Object.assign({ code: d.id }, d.data())).sort((a, b) => b.created - a.created); }
export async function createCode(batch) {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const r = crypto.getRandomValues(new Uint8Array(6));
  const code = normCode(batch).slice(0, 3) + [...r].map(x => A[x % A.length]).join('');
  await setDoc(doc(db, 'codes', code), { batch: batch.trim().toUpperCase(), active: true, created: Date.now(), by: auth.currentUser.email });
  return code;
}
export const setCodeActive = (code, on) => updateDoc(doc(db, 'codes', code), { active: !!on });

/* ---------- detailed solutions PDF (kept with the test; students can read it once the key is released) ---------- */
export async function putSolutions(id, bytes, name, onp) {
  const n = Math.ceil(bytes.length / CHUNK);
  for (let i = 0; i < n; i++) { await setDoc(doc(db, 'tests', id, 'sol', String(i)), { d: Bytes.fromUint8Array(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)) }); onp && onp(i + 1, n); }
  await updateDoc(doc(db, 'tests', id), { sol: { name, chunks: n, bytes: bytes.length, at: Date.now() } });
  return n;
}
export async function getSolutions(id, n) {
  const parts = []; for (let i = 0; i < n; i++) { const s = await getDoc(doc(db, 'tests', id, 'sol', String(i))); parts.push(s.data().d.toUint8Array()); }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
export const setTestFields = (id, o) => updateDoc(doc(db, 'tests', id), o);
export const markMailed = (id, uid, at) => updateDoc(doc(db, 'tests', id), { ['mailed.' + uid]: at });
export const setNotes = (id, notes) => updateDoc(doc(db, 'tests', id, 'key', 'k'), { notes });

/* ---------- result emails, sent from the teacher's own Gmail (Gmail API, "send only" permission) ---------- */
/* All result emails go from the academy's own Gmail, whichever teacher presses the button: Google asks for that account
   (in a separate, memory-only sign-in, so the Teacher Desk stays signed in as the teacher). */
export const MAIL_FROM = 'thetaacademyraipur@gmail.com';
let mailer = null, mailTok = null;
export async function gmailToken() {
  if (mailTok && mailTok.exp > Date.now()) return mailTok.token;
  if (!mailer) mailer = initializeAuth(initializeApp(CFG, 'mailer'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const p = new GoogleAuthProvider(); p.addScope('https://www.googleapis.com/auth/gmail.send');
  p.setCustomParameters({ login_hint: MAIL_FROM, prompt: 'select_account' });
  const r = await signInWithPopup(mailer, p);
  const em = (r.user.email || '').toLowerCase();
  if (em !== MAIL_FROM) { await fbSignOut(mailer).catch(() => { }); throw Object.assign(new Error(`Choose ${MAIL_FROM} in the Google window (you chose ${em}).`), { code: 'mail/wrong-account' }); }
  const c = GoogleAuthProvider.credentialFromResult(r);
  if (!c || !c.accessToken) throw new Error('Google did not give permission to send email.');
  mailTok = { token: c.accessToken, exp: Date.now() + 50 * 60000 };
  return c.accessToken;
}
export async function sendMail(token, mime) {
  const r = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'message/rfc822' }, body: mime });
  if (!r.ok) { let m = r.status + ''; try { const j = await r.json(); m = (j.error && j.error.message) || m; } catch (e) { } throw Object.assign(new Error(m), { status: r.status }); }
  return (await r.json()).id;
}
