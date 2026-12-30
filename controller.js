// 폰 핸들: 기울기·페달을 큰 화면으로 보내고, 순위·진동을 받는다
import { joinRoom } from './net.js';
const VERSION = '4.1';
// 새 버전이 올라왔는데 폰·태블릿이 예전 파일을 기억하고 있으면 한 번 새로 받아온다
fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((j) => {
  if (!j?.v || j.v === VERSION) return;
  const u = new URL(location.href);
  if (u.searchParams.get('u') === j.v) return; // 이미 한 번 시도함
  u.searchParams.set('u', j.v); location.replace(u.toString());
}).catch(() => {});

const $ = (id) => document.getElementById(id) || document.createElement('div'); // 예전 화면 파일이 남아 있어도 멈추지 않게
const showErr = (t) => { const e = document.getElementById('joinErr'); if (e) { e.textContent = t; e.style.whiteSpace = 'pre-wrap'; } };
addEventListener('error', (e) => showErr('문제가 생겼어요: ' + (e.message || '알 수 없음') + '\n페이지를 새로고침해 주세요'));
addEventListener('unhandledrejection', (e) => showErr('문제가 생겼어요: ' + (e.reason?.code || e.reason?.message || e.reason) + '\n다시 눌러 주세요'));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const qs = new URLSearchParams(location.search);
$('ver').textContent = `v${VERSION}`;
$('codeIn').value = qs.get('room') || '';
$('nameIn').value = store.get('hr-name', '');
if ($('codeIn').value) $('nameIn').focus();

function show(id) { for (const k of ['joinV', 'lobbyV', 'drive']) $(k).classList.toggle('hide', k !== id); checkRotate(); }

/* ---- 기울기 핸들 ---- */
let gotMotion = false, rawAngle = 0, neutral = null, tilt = 0;
const sensDeg = store.get('hr-sens', 35), invert = store.get('hr-invert', false);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
addEventListener('devicemotion', (e) => {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null || Math.hypot(g.x, g.y) < 2.5) return;
  gotMotion = true; rawAngle = Math.atan2(g.x, g.y);
  if (neutral == null) neutral = rawAngle;
  tilt += (wrap(neutral - rawAngle) * (invert ? -1 : 1) - tilt) * 0.45;
});
const keys = {};
addEventListener('keydown', (e) => { keys[e.key] = true; });
addEventListener('keyup', (e) => { keys[e.key] = false; });
function steer() {
  const max = (sensDeg * Math.PI) / 180;
  if (!gotMotion) { // 컴퓨터 시험용: 방향키
    const t = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0);
    tilt += ((t * max) - tilt) * 0.25;
  }
  let s = Math.abs(tilt) < 0.025 ? 0 : Math.max(-1, Math.min(1, tilt / max));
  return Math.sign(s) * Math.pow(Math.abs(s), 1.25);
}

const pedal = { gas: false, brake: false };
for (const [id, k] of [['gas', 'gas'], ['brake', 'brake']]) {
  const el = $(id), ids = new Set();
  const upd = () => { pedal[k] = ids.size > 0; el.classList.toggle('on', pedal[k]); };
  let ticked = false; // 아이폰: 페달을 누르거나 뗄 때 '톡'
  el.addEventListener('pointerdown', (e) => { ids.add(e.pointerId); el.setPointerCapture?.(e.pointerId); upd(); ticked = tapTick(); });
  el.addEventListener('pointerup', () => { if (!ticked) tapTick(); ticked = false; });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, (e) => { ids.delete(e.pointerId); upd(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

/* ---- 진동 ---- */
const vibOn = store.get('hr-vib', true);
const canVib = typeof navigator.vibrate === 'function';
let lastBuzz = 0, iosSw = null;
function buzz(ms) {
  if (!vibOn) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const now = performance.now(); if (now - lastBuzz < (canVib ? 40 : 160)) return; lastBuzz = now;
  if (canVib) { try { navigator.vibrate(Math.max(25, ms)); } catch {} return; }
  if (!navigator.userActivation || navigator.userActivation.isActive) iosTick(); // 아이폰은 터치 순간에만 됨
}
function iosTick() {
  try {
    if (!iosSw) { const l = document.createElement('label'); l.style.cssText = 'position:fixed;left:-200px;opacity:0'; const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i); document.body.appendChild(l); iosSw = l; }
    iosSw.click();
  } catch {}
}
function tapTick() { if (!vibOn || canVib) return false; if (navigator.userActivation && !navigator.userActivation.isActive) return false; iosTick(); return true; }

/* ---- 내 차 / 시점 ---- */
const CARS = [['🏎️', '스포츠카'], ['🏁', '포뮬러'], ['🚙', 'SUV'], ['🚗', '클래식'], ['🚐', '꼬마차']];
const CAR_DESC = ['뭐든 고르게 잘하는 차', '잘 몰면 가장 빠르지만 실수하면 손해가 커요. 풀밭·빗길에 약해요', '직선은 조금 느리지만 풀밭·빗길에 강하고 부딪혀도 끄떡없어요', '천천히 출발하지만 직선 끝 속도가 높아요', '출발이 빠르고 핸들이 날렵하지만 직선에서 느리고 풀밭에 약해요'];
let car = store.get('hr-shape', 0), view = store.get('hr-pview', 1), col = store.get('hr-pcolor', null);
{ const o = { '#1f8fff': '#22357a', '#22b35a': '#04573a', '#ffb300': '#ff8700', '#8a4fd8': '#00d2be' }; if (o[col]) { col = o[col]; store.set('hr-pcolor', col); } } // 예전 색 → 새 색
const COLS = ['#e8402a', '#22357a', '#04573a', '#ff8700', '#00d2be', '#ff7ac8', '#f4f4f4', '#2b2f36'];
$('lCols').innerHTML = COLS.map((c) => `<button data-c="${c}" style="background:${c}" aria-label="차 색"></button>`).join('');
for (const b of $('lCols').querySelectorAll('button')) b.onclick = () => { col = b.dataset.c; store.set('hr-pcolor', col); $('lColErr').textContent = ''; buzz(15); };
function syncCol() { for (const b of $('lCols').querySelectorAll('button')) b.classList.toggle('on', b.dataset.c === myColor); }
$('lCars').innerHTML = CARS.map(([i, n], k) => `<button data-k="${k}"><b>${i}</b>${n}</button>`).join('');
function syncCar() {
  for (const b of $('lCars').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.k === car);
  $('lCarDesc').textContent = CAR_DESC[car] || '';
  for (const b of $('lView').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.v === view);
  $('cView').textContent = view ? '🎥 차 안으로' : '🎥 차 밖으로';
  store.set('hr-shape', car); store.set('hr-pview', view);
}
for (const b of $('lCars').querySelectorAll('button')) b.onclick = () => { car = +b.dataset.k; syncCar(); };
for (const b of $('lView').querySelectorAll('button')) b.onclick = () => { view = +b.dataset.v; syncCar(); };
$('cView').onclick = () => { view = view ? 0 : 1; syncCar(); buzz(20); };
syncCar();

/* ---- 연결 ---- */
let conn = null, cnt = { bk: 0, go: 0 }, myColor = '#888', slot = 0, phase = 'join';
async function prep() {
  try { if (typeof DeviceMotionEvent?.requestPermission === 'function') await Promise.race([DeviceMotionEvent.requestPermission(), new Promise((r) => setTimeout(r, 8000))]); } catch {}
  try { const el = document.documentElement; if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {}
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {}
}
function setLink(kind) {
  $('lLink').innerHTML = kind === 'direct' ? '연결: <b class="ok">빠른 연결 ✓</b>' : kind === 'test' ? '연결: <b class="ok">테스트</b>' : '연결: <b class="slow">보통 연결 (조금 늦을 수 있어요)</b>';
}
$('joinBtn').onclick = async () => {
  const code = $('codeIn').value.trim(), name = $('nameIn').value.trim().slice(0, 12);
  if (!/^\d{4}$/.test(code)) { $('joinErr').textContent = '방 번호 4자리를 넣어 주세요'; return; }
  if (!name) { $('joinErr').textContent = '이름을 넣어 주세요'; $('nameIn').focus(); return; }
  store.set('hr-name', name);
  $('joinErr').textContent = '연결하는 중…'; $('joinBtn').disabled = true;
  await prep();
  try {
    let slow = setTimeout(() => { if (phase === 'join') { showErr('연결이 오래 걸려요… 와이파이나 데이터를 확인하고 다시 눌러 주세요'); $('joinBtn').disabled = false; } }, 15000);
    conn = await joinRoom(code, name, { onMsg, onLink: (k) => { clearTimeout(slow); setLink(k); if (phase === 'join') toLobby(name); }, onFail: (t) => { clearTimeout(slow); showErr(t); $('joinBtn').disabled = false; } });
    if (!conn) { clearTimeout(slow); $('joinBtn').disabled = false; }
  } catch (e) { showErr('연결할 수 없어요 (인터넷 확인)\n' + (e?.code || e?.message || '')); $('joinBtn').disabled = false; }
};
function toLobby(name, title, sub) {
  phase = 'lobby'; show('lobbyV');
  $('lChip').textContent = name || $('nameIn').value; $('lChip').style.background = myColor;
  $('lTitle').textContent = title || '큰 화면에 내 차가 생겼어요!';
  $('lSub').innerHTML = sub || '모두 들어오면 <b>출발</b>을 눌러요. 폰은 가로로 잡아요.';
}
$('goBtn').onclick = () => { cnt.go++; buzz(30); };
$('leaveBtn').onclick = () => { conn?.close(); conn = null; phase = 'join'; $('joinBtn').disabled = false; $('joinErr').textContent = ''; show('joinV'); };
$('cBack').addEventListener('pointerdown', (e) => { e.preventDefault(); cnt.bk++; buzz(40); });
$('cRecenter').onclick = () => calib(3);

let calibIv = null;
function calib(n) {
  clearInterval(calibIv); $('cCalib').classList.remove('hide'); $('cCount').textContent = n;
  calibIv = setInterval(() => {
    n--; if (n > 0) { $('cCount').textContent = n; return; }
    clearInterval(calibIv); if (gotMotion) { neutral = rawAngle; tilt = 0; } $('cCalib').classList.add('hide');
  }, 800);
}

function onMsg(m) {
  if (!m) return;
  if (m.t === 'hi') {
    myColor = m.color; slot = m.slot; syncCol();
    $('lColErr').textContent = m.taken ? '그 색은 다른 사람이 쓰고 있어요' : '';
    if (phase === 'lobby') $('lChip').style.background = myColor; else if (phase !== 'drive') toLobby();
    return;
  }
  if (m.t === 'calib') { if (m.wx) $('dStatus').textContent = m.wx; phase = 'drive'; show('drive'); $('dMe').textContent = $('nameIn').value; $('dMe').style.background = myColor; calib(3); return; }
  if (m.t === 'st') {
    $('dPos').textContent = m.p ? `P${m.p}/${m.n}` : 'P-';
    $('dSub').textContent = `랩 ${m.lap}/${m.laps} · ${m.v} km/h`;
    const st = $('dStatus');
    st.textContent = m.wrong ? '↩ 반대 방향!' : m.off ? '풀밭! 도로로 돌아가요' : m.state === 'lights' ? '신호를 기다려요…' : '';
    st.classList.toggle('warn', !!(m.wrong || m.off));
    $('cBack').classList.toggle('hide', !(m.off || m.wrong));
    return;
  }
  if (m.t === 'bz') { buzz(m.ms); return; }
  if (m.t === 'go') { buzz(90); return; }
  if (m.t === 'res') { buzz(m.p === 1 ? 200 : 80); toLobby(undefined, m.p === 1 ? '🏆 우승!' : `🏁 ${m.p}위`, `기록 ${m.time} · 한 판 더 하려면 <b>출발</b>`); return; }
  if (m.t === 'lobby') { if (phase === 'drive') toLobby(); return; }
  if (m.t === 'kicked' || m.t === 'closed') { conn = null; phase = 'join'; show('joinV'); $('joinBtn').disabled = false; $('joinErr').textContent = m.t === 'closed' ? '큰 화면의 방이 닫혔어요' : '방에서 나가게 됐어요'; }
}

// 1초에 30번 입력 보내기
setInterval(() => {
  const s = steer();
  if (phase === 'drive') {
    $('barDot').style.left = `${92 + s * 92}px`;
  }
  if (!conn) return;
  conn.send({ t: 'in', s: +s.toFixed(3), g: pedal.gas || !!keys.ArrowUp ? 1 : 0, b: pedal.brake || !!keys.ArrowDown ? 1 : 0, bk: cnt.bk, go: cnt.go, car, view, col });
}, 33);

function checkRotate() {
  const portrait = phase === 'drive' && innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches;
  const r = document.documentElement; // 운전 중에 세로로 들면 화면을 돌려 가로로 고정
  r.classList.toggle('rot', portrait);
  r.style.setProperty('--rw', innerHeight + 'px'); r.style.setProperty('--rh', innerWidth + 'px');
}
addEventListener('resize', checkRotate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {} });
