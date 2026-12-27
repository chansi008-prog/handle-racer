// 온라인 대결: 떨어진 사람끼리 각자 폰으로 같은 시각에 출발해 함께 달린다 (최대 4명)
// 저장 위치: hr/on/{방번호}
//   meta = { created, track, laps, race: { go: 출발 시각(서버 시계), who: '아이디,아이디', wx, laps } }
//   p/{uid} = { n 이름, c 색, s 차, j 들어온 시각, tk 열어 둔 트랙, r: lobby|ready|race|done, g 달린 경기(go), f 완주 ms, b 최고 랩 ms }
//   c/{uid} = '경기 시각 ms,나아간 거리(점),좌우 위치,길과의 각도,속도' (초당 8번)
// 방장은 따로 저장하지 않고 "가장 먼저 들어온 사람"으로 정한다 → 방장이 나가도 다음 사람이 이어받음.
// 주소에 ?test=1 이 있으면 서버 대신 이 브라우저의 다른 탭·프레임과 주고받는다 (&u=이름 으로 아이디 구분).
import { firebaseConfig } from './config.js';

export const MAX = 4;
const OLD = 12 * 3600 * 1000; // 이보다 오래된 방 번호는 다시 쓴다
const Q = new URLSearchParams(location.search);

let dbP = null;
function db() {
  if (!dbP) dbP = (Q.has('test') ? mock() : fire()).catch((e) => { dbP = null; throw e; });
  return dbP;
}

async function fire() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}`;
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const A = await import(`${base}/firebase-auth.js`);
  const D = await import(`${base}/firebase-database.js`);
  const app = initializeApp(firebaseConfig, 'hronline');
  const auth = A.initializeAuth(app, { persistence: A.browserSessionPersistence }); // 탭마다 다른 사람
  await auth.authStateReady();
  if (!auth.currentUser) await A.signInAnonymously(auth);
  const d = D.getDatabase(app), ref = (p) => D.ref(d, p);
  let off = 0; D.onValue(ref('.info/serverTimeOffset'), (s) => { off = s.val() || 0; });
  return {
    uid: auth.currentUser.uid, now: () => Date.now() + off, stamp: () => D.serverTimestamp(),
    get: async (p) => (await D.get(ref(p))).val(),
    set: (p, v) => D.set(ref(p), v),
    on: (p, fn, err) => D.onValue(ref(p), (s) => fn(s.val()), err),
    drop: (p) => D.onDisconnect(ref(p)).remove(), keep: (p) => D.onDisconnect(ref(p)).cancel(),
    link: (fn) => D.onValue(ref('.info/connected'), (s) => fn(!!s.val())),
  };
}

async function mock() {
  const K = 'hr-mockonline', subs = new Set(), bc = new BroadcastChannel(K);
  const read = () => { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch { return {}; } };
  const at = (o, p) => p.split('/').reduce((x, k) => (x == null ? null : x[k]), o) ?? null;
  const uid = Q.get('u') || sessionStorage.getItem('hr-mock-on') || 'u' + Math.random().toString(36).slice(2, 9);
  sessionStorage.setItem('hr-mock-on', uid);
  const fireSubs = () => { const o = read(); for (const s of subs) { const v = at(o, s.p), j = JSON.stringify(v); if (j !== s.last) { s.last = j; s.fn(v); } } };
  bc.onmessage = fireSubs;
  const drops = new Set();
  const set = (p, v) => {
    const o = read(), ks = p.split('/'), path = [o]; let x = o;
    for (const k of ks.slice(0, -1)) { x = x[k] = x[k] || {}; path.push(x); }
    if (v == null) delete x[ks.at(-1)]; else x[ks.at(-1)] = JSON.parse(JSON.stringify(v));
    for (let i = path.length - 1; i > 0; i--) if (!Object.keys(path[i]).length) delete path[i - 1][ks[i - 1]]; // 빈 가지는 없앰 (Firebase처럼)
    localStorage.setItem(K, JSON.stringify(o)); bc.postMessage(1); fireSubs();
  };
  addEventListener('pagehide', () => { subs.clear(); for (const p of drops) set(p, null); });
  return {
    uid, now: () => Date.now(), stamp: () => Date.now(),
    get: async (p) => at(read(), p), set: async (p, v) => set(p, v),
    on(p, fn) { const s = { p, fn, last: undefined }; subs.add(s); const v = at(read(), p); s.last = JSON.stringify(v); setTimeout(() => { if (subs.has(s)) fn(v); }); return () => subs.delete(s); },
    drop: async (p) => { drops.add(p); }, keep: async (p) => { drops.delete(p); },
    link: (fn) => { fn(true); return () => {}; },
  };
}

// 방 만들기 → 방 번호
export async function create({ track, laps }) {
  const x = await db();
  for (let i = 0; i < 12; i++) {
    const code = String(1000 + Math.floor(Math.random() * 9000)), root = `hr/on/${code}`;
    const m = await x.get(`${root}/meta`);
    if (m && x.now() - m.created < OLD) continue;
    if (m) await x.set(root, null);
    await x.set(root, { meta: { created: x.stamp(), track, laps } });
    return code;
  }
  throw new Error('full');
}

export async function peek(code) { return (await db()).get(`hr/on/${code}/meta`); }

// 방에 들어가기. mine = { n, c, s, tk }, h = { onRoom(), onCar(uid, 숫자들), onGone(까닭) }
export async function join(code, mine, h) {
  const x = await db(), root = `hr/on/${code}`, my = `${root}/p/${x.uid}`;
  const [meta, p0] = await Promise.all([x.get(`${root}/meta`), x.get(`${root}/p`)]);
  if (!meta) throw new Error('none');
  if (Object.keys(p0 || {}).filter((u) => u !== x.uid).length >= MAX) throw new Error('full');
  // 트랙을 바꾸느라 새로 열어도 들어온 순서(방장)를 지킨다
  const jk = 'hr-on-j' + code; let j = null;
  try { j = +sessionStorage.getItem(jk) || null; } catch {}
  if (!j || j < meta.created) j = Math.round(x.now());
  try { sessionStorage.setItem(jk, String(j)); } catch {}

  const room = { code, uid: x.uid, meta, p: {}, me: { ...mine, j, r: 'lobby' }, now: x.now, open: true };
  const unsub = [], cars = new Map();
  const put = () => (room.open ? x.set(my, room.me) : null);
  room.set = (o) => { Object.assign(room.me, o); for (const k in room.me) if (room.me[k] == null) delete room.me[k]; return put(); };
  room.order = () => Object.entries(room.p).sort((a, b) => a[1].j - b[1].j || (a[0] < b[0] ? -1 : 1)).map(([u, v]) => ({ uid: u, ...v }));
  room.isHost = () => room.order()[0]?.uid === x.uid;
  room.setMeta = (k, v) => x.set(`${root}/meta/${k}`, v);
  room.sendCar = (s) => x.set(`${root}/c/${x.uid}`, s).catch(() => {});
  room.close = async () => {
    if (!room.open) return; room.open = false;
    unsub.forEach((u) => u()); cars.forEach((u) => u()); cars.clear();
    try { sessionStorage.removeItem(jk); } catch {}
    try {
      await x.set(`${root}/c/${x.uid}`, null); await x.set(my, null);
      await x.keep(my); await x.keep(`${root}/c/${x.uid}`);
      if (!(await x.get(`${root}/p`))) await x.set(root, null); // 마지막 사람이 나가면 방도 지움
    } catch {}
  };

  await x.drop(`${root}/c/${x.uid}`); await x.drop(my);
  await put();
  let first = true;
  // 잠깐 끊겼다 이어지면 서버가 나를 지웠으므로 다시 등록
  unsub.push(x.link((ok) => { if (!ok) { first = false; return; } if (first || !room.open) return; x.drop(`${root}/c/${x.uid}`); x.drop(my); put().catch(() => {}); }));
  unsub.push(x.on(`${root}/meta`, (m) => { if (!room.open) return; if (!m) { h.onGone('closed'); return; } room.meta = m; h.onRoom(); }, () => h.onGone('error')));
  unsub.push(x.on(`${root}/p`, (p) => {
    if (!room.open) return;
    room.p = p || {};
    const ord = room.order(), k = ord.findIndex((e) => e.uid === x.uid);
    if (k < 0) { x.drop(my); put().catch(() => {}); return; } // 예전 연결이 늦게 끊기며 나를 지운 경우: 다시 등록
    if (k >= MAX) { h.onGone('full'); return; } // 동시에 들어와 넘쳤을 때 늦은 사람이 나감
    for (const e of ord) if (e.uid !== x.uid && !cars.has(e.uid)) cars.set(e.uid, x.on(`${root}/c/${e.uid}`, (s) => { if (typeof s === 'string') h.onCar(e.uid, s.split(',').map(Number)); }));
    for (const [u, off] of cars) if (!room.p[u]) { off(); cars.delete(u); }
    h.onRoom();
  }, () => h.onGone('error')));
  return room;
}
