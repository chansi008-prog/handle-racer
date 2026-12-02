// 큰 화면(방장) ↔ 폰 핸들 연결
// - 진짜 모드: Firebase(같은 프로젝트, hr/rooms/{방번호})로 서로를 찾고, WebRTC로 직접 연결(빠름).
//   직접 연결이 안 되면 Firebase를 거쳐 주고받는다(조금 느림).
// - 테스트 모드(?test=1): 같은 브라우저의 탭끼리 BroadcastChannel로 주고받는다.
import { firebaseConfig } from './config.js';

const TEST = new URLSearchParams(location.search).has('test');
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const rnd = () => Math.random().toString(36).slice(2, 10);

let fbP = null;
function fb() {
  if (!fbP) fbP = (async () => {
    const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}`;
    const { initializeApp } = await import(`${base}/firebase-app.js`);
    const A = await import(`${base}/firebase-auth.js`);
    const D = await import(`${base}/firebase-database.js`);
    const app = initializeApp(firebaseConfig, 'hrnet');
    const auth = A.getAuth(app);
    await A.signInAnonymously(auth);
    return { uid: auth.currentUser.uid, D, d: D.getDatabase(app) };
  })().catch((e) => { fbP = null; throw e; });
  return fbP;
}

/* ================= 방장 (큰 화면) ================= */
// h = { onJoin(p), onLeave(uid), onInput(uid, msg), onLink(uid, kind) }
export async function hostRoom(h) {
  return TEST ? hostTest(h) : hostFire(h);
}

function hostTest(h) {
  const code = String(1000 + Math.floor(Math.random() * 9000));
  const bc = new BroadcastChannel('hr-party-' + code);
  const seen = new Map(); // uid → 마지막 시각
  bc.onmessage = ({ data: m }) => {
    if (m.to !== 'host') return;
    if (m.kind === 'join') {
      if (!seen.has(m.from)) { seen.set(m.from, performance.now()); h.onJoin({ uid: m.from, name: m.name }); h.onLink?.(m.from, 'test'); }
      bc.postMessage({ to: m.from, kind: 'ev', data: { t: 'welcome' } });
    } else if (m.kind === 'in') { seen.set(m.from, performance.now()); h.onInput(m.from, m.data); }
    else if (m.kind === 'leave') { if (seen.delete(m.from)) h.onLeave(m.from); }
  };
  return {
    code, kind: 'test',
    send(uid, msg) { bc.postMessage({ to: uid, kind: 'ev', data: msg }); },
    kick(uid) { seen.delete(uid); bc.postMessage({ to: uid, kind: 'ev', data: { t: 'kicked' } }); },
    close() { bc.postMessage({ to: '*', kind: 'ev', data: { t: 'closed' } }); bc.close(); },
  };
}

async function hostFire(h) {
  const { uid: me, D, d } = await fb();
  let code = null;
  for (let i = 0; i < 8 && !code; i++) {
    const c = String(1000 + Math.floor(Math.random() * 9000));
    const s = await D.get(D.ref(d, `hr/rooms/${c}/meta`));
    if (!s.exists()) code = c;
  }
  if (!code) throw new Error('방을 만들 수 없어요');
  const root = `hr/rooms/${code}`;
  await D.set(D.ref(d, root), { meta: { host: me, created: D.serverTimestamp(), state: 'lobby' } });
  D.onDisconnect(D.ref(d, root)).remove();

  const peers = new Map(); // uid → { pc, ev, inCh, offerSdp, unsub[] }
  const unsub = [];
  const offFn = (q, ev, fn) => { const u = D[ev](q, fn); unsub.push(u); return u; };

  function dropPeer(uid) {
    const p = peers.get(uid); if (!p) return;
    try { p.pc?.close(); } catch {}
    p.unsub.forEach((u) => u()); peers.delete(uid);
  }

  offFn(D.ref(d, `${root}/players`), 'onChildAdded', (s) => {
    const uid = s.key, v = s.val() || {};
    const p = { pc: null, ev: null, offerSdp: null, unsub: [] };
    peers.set(uid, p);
    D.remove(D.ref(d, `${root}/out/${uid}`));
    h.onJoin({ uid, name: v.name || '친구' });
    h.onLink?.(uid, 'relay');
    // 폰의 연결 요청(offer)이 오면 답장
    p.unsub.push(D.onValue(D.ref(d, `${root}/sig/${uid}/offer`), async (os) => {
      const offer = os.val();
      if (!offer || offer.sdp === p.offerSdp) return;
      p.offerSdp = offer.sdp;
      try { p.pc?.close(); } catch {}
      const pc = new RTCPeerConnection({ iceServers: ICE }); p.pc = pc;
      await D.remove(D.ref(d, `${root}/sig/${uid}/hc`));
      pc.onicecandidate = (e) => { if (e.candidate) D.push(D.ref(d, `${root}/sig/${uid}/hc`), e.candidate.toJSON()); };
      pc.ondatachannel = (e) => {
        const ch = e.channel;
        if (ch.label === 'ev') { p.ev = ch; ch.onopen = () => h.onLink?.(uid, 'direct'); ch.onclose = () => { if (p.ev === ch) { p.ev = null; h.onLink?.(uid, 'relay'); } }; }
        ch.onmessage = (m) => { try { h.onInput(uid, JSON.parse(m.data)); } catch {} };
      };
      await pc.setRemoteDescription(offer);
      const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
      await D.set(D.ref(d, `${root}/sig/${uid}/answer`), { type: ans.type, sdp: ans.sdp });
      const seenC = new Set();
      p.unsub.push(D.onChildAdded(D.ref(d, `${root}/sig/${uid}/pc`), (cs) => {
        if (seenC.has(cs.key)) return; seenC.add(cs.key);
        pc.addIceCandidate(cs.val()).catch(() => {});
      }));
    }));
    // 직접 연결이 안 될 때: Firebase로 오는 입력
    p.unsub.push(D.onValue(D.ref(d, `${root}/in/${uid}`), (is) => {
      const m = is.val(); if (m && !(p.ev && p.ev.readyState === 'open')) h.onInput(uid, m);
    }));
  });
  offFn(D.ref(d, `${root}/players`), 'onChildRemoved', (s) => { dropPeer(s.key); h.onLeave(s.key); });

  const lastRelay = new Map();
  return {
    code, kind: 'fire',
    send(uid, msg) {
      const p = peers.get(uid);
      if (p?.ev && p.ev.readyState === 'open') { try { p.ev.send(JSON.stringify(msg)); return; } catch {} }
      // 느린 길: 자주 오는 상태(st)는 0.5초에 한 번만
      if (msg.t === 'st' || msg.t === 'bz') { const n = performance.now(); if (n - (lastRelay.get(uid) || 0) < 500 || msg.t === 'bz') return; lastRelay.set(uid, n); }
      D.push(D.ref(d, `${root}/out/${uid}`), msg);
    },
    kick(uid) { this.send(uid, { t: 'kicked' }); D.remove(D.ref(d, `${root}/players/${uid}`)); },
    close() { unsub.forEach((u) => u()); for (const k of [...peers.keys()]) dropPeer(k); D.remove(D.ref(d, root)); },
  };
}

/* ================= 폰 핸들 ================= */
// h = { onMsg(msg), onLink(kind), onFail(text) }
export async function joinRoom(code, name, h) {
  return TEST ? joinTest(code, name, h) : joinFire(code, name, h);
}

function joinTest(code, name, h) {
  let uid = null;
  try { uid = sessionStorage.getItem('hr-test-uid'); } catch {}
  if (!uid) { uid = 'p' + rnd(); try { sessionStorage.setItem('hr-test-uid', uid); } catch {} }
  const bc = new BroadcastChannel('hr-party-' + code);
  let ok = false;
  bc.onmessage = ({ data: m }) => {
    if (m.to !== uid && m.to !== '*') return;
    if (m.data?.t === 'welcome') { if (!ok) { ok = true; h.onLink?.('test'); } return; }
    h.onMsg(m.data);
  };
  const hello = setInterval(() => { if (ok) clearInterval(hello); else bc.postMessage({ to: 'host', from: uid, kind: 'join', name }); }, 300);
  bc.postMessage({ to: 'host', from: uid, kind: 'join', name });
  setTimeout(() => { if (!ok) h.onFail?.('방을 찾을 수 없어요. 방 번호를 확인해 주세요'); }, 4000);
  addEventListener('pagehide', () => bc.postMessage({ to: 'host', from: uid, kind: 'leave' }));
  return {
    uid,
    send(msg) { bc.postMessage({ to: 'host', from: uid, kind: 'in', data: msg }); },
    close() { bc.postMessage({ to: 'host', from: uid, kind: 'leave' }); bc.close(); clearInterval(hello); },
  };
}

async function joinFire(code, name, h) {
  const { uid, D, d } = await fb();
  const root = `hr/rooms/${code}`;
  const meta = (await D.get(D.ref(d, `${root}/meta`))).val();
  if (!meta) { h.onFail?.('방을 찾을 수 없어요. 방 번호를 확인해 주세요'); return null; }
  await D.remove(D.ref(d, `${root}/sig/${uid}`)).catch(() => {});
  // 방장이 보내는 소식 (느린 길). 방장이 참가 때 예전 소식을 지운다.
  const unsub = [];
  let joined = false;
  unsub.push(D.onChildAdded(D.ref(d, `${root}/out/${uid}`), (s) => { if (joined) h.onMsg(s.val()); }));
  joined = true;
  await D.set(D.ref(d, `${root}/players/${uid}`), { name, at: D.serverTimestamp() });
  D.onDisconnect(D.ref(d, `${root}/players/${uid}`)).remove();
  h.onLink?.('relay');
  unsub.push(D.onValue(D.ref(d, `${root}/meta`), (s) => { if (!s.exists()) h.onMsg({ t: 'closed' }); }));
  unsub.push(D.onValue(D.ref(d, `${root}/players/${uid}`), (s) => { if (!s.exists()) h.onMsg({ t: 'kicked' }); }));

  // 직접 연결 시도
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const inCh = pc.createDataChannel('in', { ordered: false, maxRetransmits: 0 });
  const ev = pc.createDataChannel('ev');
  ev.onopen = () => h.onLink?.('direct');
  ev.onclose = () => h.onLink?.('relay');
  ev.onmessage = (m) => { try { h.onMsg(JSON.parse(m.data)); } catch {} };
  pc.onicecandidate = (e) => { if (e.candidate) D.push(D.ref(d, `${root}/sig/${uid}/pc`), e.candidate.toJSON()); };
  const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
  await D.set(D.ref(d, `${root}/sig/${uid}/offer`), { type: offer.type, sdp: offer.sdp });
  unsub.push(D.onValue(D.ref(d, `${root}/sig/${uid}/answer`), async (s) => {
    const a = s.val(); if (!a || pc.currentRemoteDescription) return;
    try { await pc.setRemoteDescription(a); } catch {}
  }));
  const seenC = new Set();
  unsub.push(D.onChildAdded(D.ref(d, `${root}/sig/${uid}/hc`), (s) => {
    if (seenC.has(s.key)) return; seenC.add(s.key);
    pc.addIceCandidate(s.val()).catch(() => {});
  }));

  let lastRelay = 0;
  return {
    uid,
    send(msg) {
      if (inCh.readyState === 'open' && (msg.t === 'in')) { try { inCh.send(JSON.stringify(msg)); return; } catch {} }
      if (ev.readyState === 'open') { try { ev.send(JSON.stringify(msg)); return; } catch {} }
      const n = performance.now();
      if (msg.t === 'in' && n - lastRelay < 80) return; // 느린 길은 초당 12번
      lastRelay = n;
      D.set(D.ref(d, `${root}/in/${uid}`), msg);
    },
    close() { unsub.forEach((u) => u()); try { pc.close(); } catch {} D.remove(D.ref(d, `${root}/players/${uid}`)); },
  };
}
