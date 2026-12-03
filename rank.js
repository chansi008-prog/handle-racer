// 핸들 레이싱 온라인 순위표 (한 바퀴 기록, 낮을수록 좋음)
// 저장 위치 (트랙마다, 서킷=2 도심=3 바다=4): hr/lap2/{uid} = { n: 이름, t: 랩 기록(ms), at: 서버 시각 }
//           hr/ghost2/{uid} = { t, p: 유령 차 경로(JSON 문자열) }
// 기기마다 익명 아이디(로그인 없음). 기록은 더 빠를 때만 바뀐다 (규칙에서도 막는다).
// 주소에 ?test=1 이 있으면 서버 대신 이 브라우저에만 저장하는 테스트 모드.
import { firebaseConfig } from './config.js';

const TOP = 100;
let LAP = 'hr/lap2', GH = 'hr/ghost2';
// 트랙마다 따로 모은다 (서킷 2, 도심 3, 바다 4)
export function useTrack(id) { LAP = `hr/lap${id}`; GH = `hr/ghost${id}`; }
let dbP = null;
function db() {
  if (!dbP) dbP = (new URLSearchParams(location.search).has('test') ? mockDB() : fireDB()).catch((e) => { dbP = null; throw e; });
  return dbP;
}

async function fireDB() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}`;
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const A = await import(`${base}/firebase-auth.js`);
  const D = await import(`${base}/firebase-database.js`);
  const app = initializeApp(firebaseConfig, 'handleracer');
  const auth = A.getAuth(app);
  await A.signInAnonymously(auth);
  const d = D.getDatabase(app);
  return {
    uid: auth.currentUser.uid,
    get: async (p) => (await D.get(D.ref(d, p))).val(),
    put: (p, v, stamp = true) => D.set(D.ref(d, p), stamp ? { ...v, at: D.serverTimestamp() } : v),
    top: async (p) => {
      const s = await D.get(D.query(D.ref(d, p), D.orderByChild('t'), D.limitToFirst(TOP)));
      const out = []; s.forEach((c) => { out.push({ uid: c.key, ...c.val() }); });
      return out;
    },
  };
}

async function mockDB() {
  const K = 'hr-mockrank';
  const read = () => { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch { return {}; } };
  const at = (o, p) => p.split('/').reduce((x, k) => x && x[k], o);
  let uid = null;
  try { uid = sessionStorage.getItem('hr-mockuid'); } catch {}
  if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 9); try { sessionStorage.setItem('hr-mockuid', uid); } catch {} }
  return {
    uid,
    get: async (p) => at(read(), p) ?? null,
    put: async (p, v, stamp = true) => {
      const o = read(), ks = p.split('/'); let x = o;
      for (const k of ks.slice(0, -1)) x = x[k] = x[k] || {};
      x[ks.at(-1)] = stamp ? { ...v, at: Date.now() } : v;
      try { localStorage.setItem(K, JSON.stringify(o)); } catch {}
    },
    top: async (p) => Object.entries(at(read(), p) || {}).map(([u, v]) => ({ uid: u, ...v }))
      .sort((a, b) => a.t - b.t).slice(0, TOP),
  };
}

const order = (list) => list.sort((a, b) => a.t - b.t || a.at - b.at);

// 랩 기록 올리기 (더 빠를 때만) + 유령 경로 → 내 순위 (100위 밖이면 0)
export async function submit(name, ms, ghostStr) {
  const x = await db(), p = `${LAP}/${x.uid}`;
  const old = await x.get(p);
  if (!old || ms < old.t) {
    await x.put(p, { n: name, t: ms });
    if (ghostStr) await x.put(`${GH}/${x.uid}`, { t: ms, p: ghostStr }, false);
  } else if (old.n !== name) await x.put(p, { n: name, t: old.t });
  const list = order(await x.top(LAP));
  return list.findIndex((e) => e.uid === x.uid) + 1;
}

export async function board() {
  const x = await db();
  return { list: order(await x.top(LAP)), me: x.uid };
}

export async function ghostOf(uid) {
  const x = await db();
  return x.get(`${GH}/${uid}`);
}
