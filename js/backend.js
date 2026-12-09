/* =========================================================
   교실 서랍 — 계정·진행 상황 저장소
   - Firebase 설정이 있으면 Firebase(Auth + Firestore) 사용
   - 없으면 "체험 모드": 이 브라우저 localStorage에만 저장 (화면 확인용)

   Firestore 구조
     teachers/{uid}                 선생님 표시 (처음 한 번 등록)
     meta/lock {by}                 선생님 등록이 끝났다는 표시 (그 뒤로는 아무도 등록 못 함)
     classes/{학급코드} {name}
     students/{uid} {classCode, num, nick}
     pins/{uid} {pin, classCode, num}          ← 선생님만 읽기
     progress/{uid}/apps/{앱id} {percent, done, state, opens, lastOpened, updatedAt}

   학생 로그인: 학급코드 + 번호 + PIN(4자리)
     → 내부적으로 "코드-번호@students.example.com" / "cd-PIN-코드" 로 Firebase에 로그인
       (진짜 이메일이 아니라서 메일이 가거나 개인정보가 남지 않아)
   ========================================================= */
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
// 주소 끝에 ?demo 를 붙이면 Firebase 대신 체험 모드로 열림 (화면 확인용, 이 브라우저에만 저장)
const forceDemo = /[?&]demo\b/.test(location.search);
export const mode = firebaseConfig && firebaseConfig.apiKey && !forceDemo ? 'firebase' : 'demo';

export const CODE_RE = /^[a-z0-9]{2,12}$/;
export const studentEmail = (code, num) => `${code}-${Number(num)}@students.example.com`;
const studentPass = (code, pin) => `cd-${pin}-${code}`;
export const randomPin = () => String(Math.floor(Math.random() * 10000)).padStart(4, '0');
export const STATE_LIMIT = 100000; // state(JSON 글자 수) 최대 약 100KB

export function normCode(s) { return String(s || '').trim().toLowerCase(); }
export function checkPin(pin) { return /^\d{4}$/.test(String(pin)); }
export function checkNum(n) { n = Number(n); return Number.isInteger(n) && n >= 1 && n <= 99; }

/* 사람이 읽을 수 있는 오류 문장 */
export function errText(e) {
  const c = (e && (e.code || e.message)) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return '번호나 PIN이 맞지 않아요';
  if (/too-many-requests/.test(c)) return '여러 번 틀려서 잠깐 막혔어요. 1~2분 뒤에 다시 해 주세요';
  if (/network/.test(c)) return '인터넷 연결을 확인해 주세요';
  if (/email-already-in-use/.test(c)) return '이미 있는 계정이에요';
  if (/invalid-email/.test(c)) return '이메일 형식이 맞지 않아요';
  if (/weak-password/.test(c)) return '비밀번호는 6글자 이상이어야 해요';
  if (/permission-denied|insufficient permissions/i.test(c)) return '권한이 없어요 (Firestore 보안 규칙을 확인해 주세요)';
  if (/unavailable|offline/.test(c)) return '서버에 연결할 수 없어요. 인터넷을 확인해 주세요';
  return (e && e.message) || String(e);
}

let impl = null;
export async function init() {
  if (impl) return impl;
  impl = mode === 'firebase' ? await firebaseImpl() : demoImpl();
  return impl;
}
/* 아래 함수들은 init() 뒤에 사용 */
export const onUser = cb => impl.onUser(cb);                       // cb({uid, email, isTeacher} | null)
export const studentLogin = (code, num, pin) => impl.studentLogin(normCode(code), Number(num), String(pin));
export const teacherLogin = (email, pw) => impl.teacherLogin(email.trim(), pw);
export const teacherSignup = (email, pw) => impl.teacherSignup(email.trim(), pw);
export const logout = () => impl.logout();
export async function changeMyPin(oldPin, newPin) {     // 학생이 자기 PIN 바꾸기
  oldPin = String(oldPin); newPin = String(newPin);
  if (!checkPin(newPin)) throw new Error('새 PIN은 숫자 4자리예요');
  if (oldPin === newPin) throw new Error('지금 PIN과 다른 숫자로 정해 주세요');
  return impl.changeMyPin(oldPin, newPin);
}
export const sendTeacherReset = email => impl.sendReset(email.trim());   // 선생님 비밀번호 재설정 메일
export const getMyProfile = () => impl.getMyProfile();             // {uid, classCode, num, nick, className} | null
export const loadMyProgress = () => impl.loadProgress(null);       // {앱id: {...}}
export const saveMyProgress = (appId, patch) => impl.saveProgress(appId, patch);
export const lockExists = () => impl.lockExists();
export const registerAsTeacher = () => impl.registerAsTeacher();
export const listClasses = () => impl.listClasses();
export const createClass = (code, name) => impl.createClass(normCode(code), name.trim());
export const renameClass = (code, name) => impl.renameClass(code, name.trim());
export const listStudents = code => impl.listStudents(code);       // [{uid, num, nick, pin}] 번호순
export const addStudent = (code, num, nick, pin) => impl.addStudent(code, Number(num), (nick || '').trim(), String(pin));
export const setNick = (uid, nick) => impl.setNick(uid, nick.trim());
export const resetPin = (uid, pin) => impl.resetPin(uid, String(pin));
export const removeStudent = uid => impl.removeStudent(uid);
export const loadProgressOf = uid => impl.loadProgress(uid);
export const clearProgressOf = (uid, appId) => impl.clearProgress(uid, appId);

/* 학급 삭제: 그 반 학생 계정·PIN·진행 상황을 모두 지우고 학급도 지움 (되돌릴 수 없음)
   onStep(지운 수, 전체 수) 로 진행 표시 */
export async function deleteClass(code, onStep) {
  const list = await impl.listStudents(code);
  let n = 0;
  for (const s of list) { await impl.removeStudent(s.uid); n++; onStep && onStep(n, list.length); }
  await impl.deleteClassDoc(code);
  return n;
}

function parseState(s) { if (typeof s !== 'string') return s ?? null; try { return JSON.parse(s); } catch (e) { return null; } }
function bySort(a, b) { return a.num - b.num; }

/* ================= Firebase ================= */
async function firebaseImpl() {
  const [AP, A, F] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')
  ]);
  const app = AP.initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const d = (...p) => F.doc(db, ...p);
  let teacherFlag = null;

  async function isTeacher(uid) {
    try { return (await F.getDoc(d('teachers', uid))).exists(); } catch (e) { return false; }
  }
  // 선생님이 학생 계정을 만들거나 PIN을 바꿀 때: 선생님 로그인은 그대로 두고 잠깐 다른 창구로 처리
  async function withSecondary(fn) {
    const app2 = AP.initializeApp(firebaseConfig, 'helper-' + Date.now() + Math.random());
    const auth2 = A.initializeAuth(app2, { persistence: A.inMemoryPersistence });
    try { return await fn(auth2); }
    finally { await A.signOut(auth2).catch(() => {}); await AP.deleteApp(app2).catch(() => {}); }
  }
  async function studentInfo(uid) {
    const [s, p] = await Promise.all([F.getDoc(d('students', uid)), F.getDoc(d('pins', uid))]);
    if (!s.exists()) throw new Error('학생을 찾을 수 없어요');
    return { ...s.data(), pin: p.exists() ? p.data().pin : null };
  }

  return {
    onUser(cb) {
      return A.onAuthStateChanged(auth, async u => {
        if (!u) { teacherFlag = null; cb(null); return; }
        teacherFlag = await isTeacher(u.uid);
        cb({ uid: u.uid, email: u.email, isTeacher: teacherFlag });
      });
    },
    async studentLogin(code, num, pin) {
      await A.signInWithEmailAndPassword(auth, studentEmail(code, num), studentPass(code, pin));
    },
    async changeMyPin(oldPin, newPin) {
      const u = auth.currentUser; if (!u) throw new Error('로그인이 필요해요');
      const s = (await F.getDoc(d('students', u.uid))).data();
      // 지금 PIN 확인 (틀리면 여기서 멈춤)
      await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(studentEmail(s.classCode, s.num), studentPass(s.classCode, oldPin)));
      // 선생님 화면용 PIN 기록을 먼저 바꾸고, 비밀번호 바꾸기가 실패하면 되돌림
      await F.updateDoc(d('pins', u.uid), { pin: newPin });
      try { await A.updatePassword(u, studentPass(s.classCode, newPin)); }
      catch (e) { await F.updateDoc(d('pins', u.uid), { pin: oldPin }).catch(() => {}); throw e; }
    },
    teacherLogin: (email, pw) => A.signInWithEmailAndPassword(auth, email, pw),
    teacherSignup: (email, pw) => A.createUserWithEmailAndPassword(auth, email, pw),
    async sendReset(email) {
      if (/@students\.example\.com$/i.test(email)) throw new Error('학생 계정은 선생님 화면에서 PIN을 바꿔 주세요');
      auth.languageCode = 'ko';
      await A.sendPasswordResetEmail(auth, email);
    },
    logout: () => A.signOut(auth),
    async getMyProfile() {
      const u = auth.currentUser; if (!u) return null;
      const s = await F.getDoc(d('students', u.uid));
      if (!s.exists()) return null;
      const p = { uid: u.uid, ...s.data() };
      try { const c = await F.getDoc(d('classes', p.classCode)); p.className = c.exists() ? c.data().name : ''; } catch (e) { p.className = ''; }
      return p;
    },
    async loadProgress(uid) {
      uid = uid || auth.currentUser.uid;
      const qs = await F.getDocs(F.collection(db, 'progress', uid, 'apps'));
      const out = {};
      qs.forEach(x => { const v = x.data(); v.state = parseState(v.state); out[x.id] = v; });
      return out;
    },
    async saveProgress(appId, p) {
      const u = auth.currentUser; if (!u) throw new Error('로그인이 필요해요');
      const data = { updatedAt: Date.now() };
      if (p.percent != null) data.percent = p.percent;
      if (p.done != null) data.done = p.done;
      if ('state' in p) data.state = p.state;           // 문자열(JSON) 또는 null
      if (p.opened) { data.lastOpened = Date.now(); data.opens = F.increment(1); }
      await F.setDoc(d('progress', u.uid, 'apps', appId), data, { merge: true });
    },
    async lockExists() { return (await F.getDoc(d('meta', 'lock'))).exists(); },
    async registerAsTeacher() {
      const u = auth.currentUser;
      const b = F.writeBatch(db);
      b.set(d('teachers', u.uid), { at: Date.now() });
      b.set(d('meta', 'lock'), { by: u.uid, at: Date.now() });
      await b.commit();
      teacherFlag = true;
    },
    async listClasses() {
      const qs = await F.getDocs(F.collection(db, 'classes'));
      return qs.docs.map(x => ({ code: x.id, ...x.data() })).sort((a, b) => (a.at || 0) - (b.at || 0));
    },
    async createClass(code, name) {
      if (!CODE_RE.test(code)) throw new Error('학급 코드는 영어 소문자·숫자 2~12글자로 만들어 주세요');
      if ((await F.getDoc(d('classes', code))).exists()) throw new Error('이미 있는 학급 코드예요');
      await F.setDoc(d('classes', code), { name: name || code, at: Date.now() });
    },
    renameClass: (code, name) => F.updateDoc(d('classes', code), { name }),
    deleteClassDoc: code => F.deleteDoc(d('classes', code)),
    async listStudents(code) {
      const [s, p] = await Promise.all([
        F.getDocs(F.query(F.collection(db, 'students'), F.where('classCode', '==', code))),
        F.getDocs(F.query(F.collection(db, 'pins'), F.where('classCode', '==', code)))
      ]);
      const pins = {}; p.forEach(x => pins[x.id] = x.data().pin);
      return s.docs.map(x => ({ uid: x.id, ...x.data(), pin: pins[x.id] || null })).sort(bySort);
    },
    async addStudent(code, num, nick, pin) {
      if (!checkNum(num)) throw new Error('번호는 1~99 사이로 넣어 주세요');
      if (!checkPin(pin)) throw new Error('PIN은 숫자 4자리예요');
      const dup = await F.getDocs(F.query(F.collection(db, 'students'), F.where('classCode', '==', code), F.where('num', '==', num)));
      if (!dup.empty) throw new Error(`${num}번은 이미 있어요`);
      const uid = await withSecondary(async a2 => {
        try { return (await A.createUserWithEmailAndPassword(a2, studentEmail(code, num), studentPass(code, pin))).user.uid; }
        catch (e) {
          if (e.code === 'auth/email-already-in-use') throw new Error(`${num}번 계정이 Firebase에 남아 있어요. Firebase 콘솔 → Authentication에서 ${studentEmail(code, num)} 을 지운 뒤 다시 해 주세요`);
          throw e;
        }
      });
      const b = F.writeBatch(db);
      b.set(d('students', uid), { classCode: code, num, nick });
      b.set(d('pins', uid), { classCode: code, num, pin });
      await b.commit();
      return uid;
    },
    setNick: (uid, nick) => F.updateDoc(d('students', uid), { nick }),
    async resetPin(uid, pin) {
      if (!checkPin(pin)) throw new Error('PIN은 숫자 4자리예요');
      const s = await studentInfo(uid);
      await withSecondary(async a2 => {
        const c = await A.signInWithEmailAndPassword(a2, studentEmail(s.classCode, s.num), studentPass(s.classCode, s.pin));
        await A.updatePassword(c.user, studentPass(s.classCode, pin));
      });
      await F.setDoc(d('pins', uid), { classCode: s.classCode, num: s.num, pin });
    },
    async removeStudent(uid) {
      const s = await studentInfo(uid);
      await withSecondary(async a2 => {
        try {
          const c = await A.signInWithEmailAndPassword(a2, studentEmail(s.classCode, s.num), studentPass(s.classCode, s.pin));
          await A.deleteUser(c.user);
        } catch (e) { if (e.code !== 'auth/user-not-found' && e.code !== 'auth/invalid-credential') throw e; }
      });
      const qs = await F.getDocs(F.collection(db, 'progress', uid, 'apps'));
      const b = F.writeBatch(db);
      qs.forEach(x => b.delete(x.ref));
      b.delete(d('students', uid)); b.delete(d('pins', uid));
      await b.commit();
    },
    async clearProgress(uid, appId) {
      await F.deleteDoc(d('progress', uid, 'apps', appId));
    }
  };
}

/* ================= 체험 모드 (localStorage) ================= */
function demoImpl() {
  const K = 'classdrawer-demo', KS = 'classdrawer-demo-session';
  const load = () => {
    let db = null; try { db = JSON.parse(localStorage.getItem(K)); } catch (e) {}
    if (!db) {
      // 처음 열면 체험용 학급과 학생 3명을 만들어 둠
      db = { accounts: {}, teachers: {}, lock: null, classes: { demo: { name: '체험 학급', at: 1 } }, students: {}, pins: {}, progress: {} };
      [['1', '하늘'], ['2', '바다'], ['3', '']].forEach(([n, nick]) => {
        const uid = 'demo-' + n;
        db.accounts[studentEmail('demo', n)] = { uid, pw: studentPass('demo', '1234') };
        db.students[uid] = { classCode: 'demo', num: Number(n), nick };
        db.pins[uid] = { classCode: 'demo', num: Number(n), pin: '1234' };
      });
    }
    return db;
  };
  const save = db => localStorage.setItem(K, JSON.stringify(db));
  const listeners = [];
  const cur = () => { const uid = localStorage.getItem(KS); return uid || null; };
  const emit = () => {
    const uid = cur(), db = load();
    const email = Object.keys(db.accounts).find(e => db.accounts[e].uid === uid) || '';
    const u = uid ? { uid, email, isTeacher: !!db.teachers[uid] } : null;
    listeners.forEach(f => setTimeout(() => f(u), 0));
  };
  const wait = () => new Promise(r => setTimeout(r, 120)); // 서버 흉내
  const signIn = (email, pw) => {
    const db = load(), a = db.accounts[email];
    if (!a || a.pw !== pw) { const e = new Error('invalid-credential'); e.code = 'auth/invalid-credential'; throw e; }
    localStorage.setItem(KS, a.uid); emit();
  };
  const needTeacher = () => { const db = load(); if (!db.teachers[cur()]) throw new Error('permission-denied'); return db; };
  window.addEventListener('storage', e => { if (e.key === KS) emit(); });

  return {
    onUser(cb) { listeners.push(cb); emit(); },
    async studentLogin(code, num, pin) { await wait(); signIn(studentEmail(code, num), studentPass(code, pin)); },
    async teacherLogin(email, pw) { await wait(); signIn(email, pw); },
    async teacherSignup(email, pw) {
      await wait();
      if (pw.length < 6) { const e = new Error('weak-password'); e.code = 'auth/weak-password'; throw e; }
      const db = load();
      if (db.accounts[email]) { const e = new Error('email-already-in-use'); e.code = 'auth/email-already-in-use'; throw e; }
      db.accounts[email] = { uid: 't-' + Date.now(), pw }; save(db); signIn(email, pw);
    },
    async logout() { localStorage.removeItem(KS); emit(); },
    async changeMyPin(oldPin, newPin) {
      await wait(); const db = load(), uid = cur(), s = db.students[uid];
      const acc = db.accounts[studentEmail(s.classCode, s.num)];
      if (acc.pw !== studentPass(s.classCode, oldPin)) { const e = new Error('invalid-credential'); e.code = 'auth/invalid-credential'; throw e; }
      acc.pw = studentPass(s.classCode, newPin); db.pins[uid].pin = newPin; save(db);
    },
    async sendReset(email) { await wait(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { const e = new Error('invalid-email'); e.code = 'auth/invalid-email'; throw e; } },
    async getMyProfile() {
      const db = load(), s = db.students[cur()];
      if (!s) return null;
      return { uid: cur(), ...s, className: (db.classes[s.classCode] || {}).name || '' };
    },
    async loadProgress(uid) {
      await wait();
      const p = load().progress[uid || cur()] || {};
      const out = {}; for (const k in p) out[k] = { ...p[k], state: parseState(p[k].state) };
      return out;
    },
    async saveProgress(appId, p) {
      const db = load(), uid = cur(); if (!uid) throw new Error('로그인이 필요해요');
      const all = db.progress[uid] = db.progress[uid] || {};
      const v = all[appId] = all[appId] || {};
      v.updatedAt = Date.now();
      if (p.percent != null) v.percent = p.percent;
      if (p.done != null) v.done = p.done;
      if ('state' in p) v.state = p.state;
      if (p.opened) { v.lastOpened = Date.now(); v.opens = (v.opens || 0) + 1; }
      save(db);
    },
    async lockExists() { return !!load().lock; },
    async registerAsTeacher() {
      const db = load(); if (db.lock) throw new Error('permission-denied');
      db.teachers[cur()] = { at: Date.now() }; db.lock = { by: cur() }; save(db); emit();
    },
    async listClasses() { const db = needTeacher(); return Object.entries(db.classes).map(([code, v]) => ({ code, ...v })).sort((a, b) => a.at - b.at); },
    async createClass(code, name) {
      const db = needTeacher();
      if (!CODE_RE.test(code)) throw new Error('학급 코드는 영어 소문자·숫자 2~12글자로 만들어 주세요');
      if (db.classes[code]) throw new Error('이미 있는 학급 코드예요');
      db.classes[code] = { name: name || code, at: Date.now() }; save(db);
    },
    async renameClass(code, name) { const db = needTeacher(); db.classes[code].name = name; save(db); },
    async deleteClassDoc(code) { const db = needTeacher(); delete db.classes[code]; save(db); },
    async listStudents(code) {
      await wait(); const db = needTeacher();
      return Object.entries(db.students).filter(([, s]) => s.classCode === code)
        .map(([uid, s]) => ({ uid, ...s, pin: (db.pins[uid] || {}).pin || null })).sort(bySort);
    },
    async addStudent(code, num, nick, pin) {
      await wait(); const db = needTeacher();
      if (!checkNum(num)) throw new Error('번호는 1~99 사이로 넣어 주세요');
      if (!checkPin(pin)) throw new Error('PIN은 숫자 4자리예요');
      if (Object.values(db.students).some(s => s.classCode === code && s.num === num)) throw new Error(`${num}번은 이미 있어요`);
      const uid = 'demo-' + code + '-' + num + '-' + Date.now();
      db.accounts[studentEmail(code, num)] = { uid, pw: studentPass(code, pin) };
      db.students[uid] = { classCode: code, num, nick }; db.pins[uid] = { classCode: code, num, pin };
      save(db); return uid;
    },
    async setNick(uid, nick) { const db = needTeacher(); db.students[uid].nick = nick; save(db); },
    async resetPin(uid, pin) {
      const db = needTeacher(); if (!checkPin(pin)) throw new Error('PIN은 숫자 4자리예요');
      const s = db.students[uid]; db.accounts[studentEmail(s.classCode, s.num)].pw = studentPass(s.classCode, pin);
      db.pins[uid].pin = pin; save(db);
    },
    async removeStudent(uid) {
      const db = needTeacher(), s = db.students[uid];
      delete db.accounts[studentEmail(s.classCode, s.num)]; delete db.students[uid]; delete db.pins[uid]; delete db.progress[uid];
      save(db);
    },
    async clearProgress(uid, appId) { const db = needTeacher(); if (db.progress[uid]) delete db.progress[uid][appId]; save(db); }
  };
}
