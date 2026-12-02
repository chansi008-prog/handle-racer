import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const LAPS = 3;
const ROAD_W = 14;
const HALF = ROAD_W / 2;
const CURB = 1.4;

/* ---------------- 트랙 ---------------- */
const CTRL = [[0, 0], [0, -200], [40, -330], [160, -370], [270, -310], [290, -190], [200, -110],
  [215, 0], [320, 60], [335, 190], [230, 250], [90, 230], [20, 140]];
const curve = new THREE.CatmullRomCurve3(CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
const N = 1600;
const TRACK_LEN = curve.getLength();
const SEG = TRACK_LEN / N;
const P = curve.getSpacedPoints(N).slice(0, N).map((v) => ({ x: v.x, z: v.z }));
const T = [], R = [];
for (let i = 0; i < N; i++) {
  const a = P[(i - 1 + N) % N], b = P[(i + 1) % N];
  let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz); tx /= l; tz /= l;
  T.push({ x: tx, z: tz }); R.push({ x: -tz, z: tx });
}
const headingOf = (t) => Math.atan2(-t.x, -t.z);

/* ---------------- 렌더러/씬 ---------------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#cfe6fb');
scene.background = HORIZON;
scene.fog = new THREE.Fog(HORIZON, 260, 1700);
scene.add(new THREE.HemisphereLight('#dff0ff', '#4a6a2a', 1.15));
const sun = new THREE.DirectionalLight('#fff6e0', 1.6); sun.position.set(-300, 500, 200); scene.add(sun);

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
function noise(g, w, h, base, amp, n) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * amp;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

// 하늘 돔
{
  const geo = new THREE.SphereGeometry(2300, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#3f8fe0') }, bot: { value: HORIZON } },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying float h; void main(){ gl_FragColor = vec4(mix(bot, top, pow(clamp(h,0.0,1.0),0.55)),1.0); }',
  });
  const sky = new THREE.Mesh(geo, mat); sky.renderOrder = -1; sky.frustumCulled = false;
  scene.add(sky);
  scene.userData.sky = sky;
}

// 잔디
const CX = 170, CZ = -60;
{
  const tex = canvasTex(256, 256, (g, w, h) => noise(g, w, h, '#5f9e3a', 0.22, 5000), true);
  tex.repeat.set(500, 500);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), new THREE.MeshLambertMaterial({ map: tex }));
  m.rotation.x = -Math.PI / 2; m.position.set(CX, 0, CZ); scene.add(m);
}

function ribbon(a, b, y, vLen, mat) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const k = i % N, p = P[k], r = R[k];
    pos.push(p.x + r.x * a, y, p.z + r.z * a, p.x + r.x * b, y, p.z + r.z * b);
    const v = (i * SEG) / vLen; uv.push(0, v, 1, v);
  }
  for (let i = 0; i < N; i++) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); scene.add(m); return m;
}

// 도로
{
  const tex = canvasTex(256, 512, (g, w, h) => {
    noise(g, w, h, '#4b4e54', 0.18, 9000);
    g.fillStyle = '#f2f2f2'; g.fillRect(10, 0, 8, h); g.fillRect(w - 18, 0, 8, h);
    g.fillStyle = '#f5f5f5'; g.fillRect(w / 2 - 4, 0, 8, h * 0.5);
  }, true);
  ribbon(-HALF, HALF, 0.03, 12, new THREE.MeshLambertMaterial({ map: tex }));
  const curbTex = canvasTex(16, 64, (g, w, h) => {
    g.fillStyle = '#e23b2e'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#f4f4f4'; g.fillRect(0, h / 2, w, h / 2);
  }, true);
  const cm = new THREE.MeshLambertMaterial({ map: curbTex });
  ribbon(-HALF - CURB, -HALF, 0.04, 3, cm);
  ribbon(HALF, HALF + CURB, 0.04, 3, cm);
  // 갓길 흙
  const dirt = new THREE.MeshLambertMaterial({ color: '#8f8a6a' });
  ribbon(-HALF - CURB - 3, -HALF - CURB, 0.02, 10, dirt);
  ribbon(HALF + CURB, HALF + CURB + 3, 0.02, 10, dirt);
}

function distToTrack(x, z, step = 6) {
  let best = Infinity;
  for (let i = 0; i < N; i += step) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < best) best = d; }
  return Math.sqrt(best);
}

// 길가 기둥 (속도감)
{
  const every = Math.round(25 / SEG);
  const count = Math.floor(N / every) * 2;
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.1, 0.18), new THREE.MeshLambertMaterial({ color: '#f4f4f4' }), count);
  const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.25, 0.2), new THREE.MeshLambertMaterial({ color: '#e23b2e' }), count);
  const m = new THREE.Matrix4(); let k = 0;
  for (let i = 0; i < N; i += every) for (const s of [-1, 1]) {
    if (k >= count) break;
    const o = (HALF + CURB + 3.6) * s, x = P[i].x + R[i].x * o, z = P[i].z + R[i].z * o;
    m.makeTranslation(x, 0.55, z); post.setMatrixAt(k, m);
    m.makeTranslation(x, 1.2, z); cap.setMatrixAt(k, m); k++;
  }
  post.count = cap.count = k; scene.add(post, cap);
}

// 나무
{
  const COUNT = 700;
  const leaf = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 7, 7), new THREE.MeshLambertMaterial({ color: '#ffffff' }), COUNT);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.4, 2, 6), new THREE.MeshLambertMaterial({ color: '#6b4a2b' }), COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color(); let k = 0, tries = 0;
  while (k < COUNT && tries < 8000) {
    tries++;
    const x = CX + (Math.random() - 0.5) * 900, z = CZ + (Math.random() - 0.5) * 900;
    if (distToTrack(x, z) < 20) continue;
    const sc = 0.7 + Math.random() * 0.9;
    s.set(sc, sc, sc); p.set(x, 2 * sc + 3.5 * sc, z); m.compose(p, q, s); leaf.setMatrixAt(k, m);
    col.setHSL(0.27 + Math.random() * 0.08, 0.5, 0.22 + Math.random() * 0.12); leaf.setColorAt(k, col);
    p.set(x, sc, z); m.compose(p, q, s); trunk.setMatrixAt(k, m); k++;
  }
  leaf.count = trunk.count = k; scene.add(leaf, trunk);
}

// 먼 산과 구름
{
  const mat = new THREE.MeshLambertMaterial({ color: '#6c8aa3', flatShading: true });
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + Math.random() * 0.2, r = 1250 + Math.random() * 250;
    const h = 140 + Math.random() * 200, w = 220 + Math.random() * 200;
    const mt = new THREE.Mesh(new THREE.ConeGeometry(w, h, 5 + (i % 3)), mat);
    mt.position.set(CX + Math.cos(a) * r, h / 2 - 5, CZ + Math.sin(a) * r); mt.rotation.y = Math.random() * 3;
    scene.add(mt);
  }
  const cm = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#bbbbbb', fog: false });
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group(); const a = Math.random() * Math.PI * 2, r = 500 + Math.random() * 900;
    for (let j = 0; j < 4; j++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(30 + Math.random() * 25, 10, 8), cm);
      b.position.set(j * 40 - 60, Math.random() * 12, Math.random() * 20); b.scale.y = 0.5; g.add(b);
    }
    g.position.set(CX + Math.cos(a) * r, 260 + Math.random() * 160, CZ + Math.sin(a) * r); scene.add(g);
  }
}

// 출발선 게이트
{
  const g = new THREE.Group();
  g.position.set(P[0].x, 0, P[0].z); g.rotation.y = headingOf(T[0]);
  const checker = canvasTex(256, 32, (c, w, h) => {
    for (let y = 0; y < 2; y++) for (let x = 0; x < 16; x++) { c.fillStyle = (x + y) % 2 ? '#111' : '#fff'; c.fillRect(x * 16, y * 16, 16, 16); }
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 1.8), new THREE.MeshLambertMaterial({ map: checker }));
  line.rotation.x = -Math.PI / 2; line.position.y = 0.05; g.add(line);
  const pm = new THREE.MeshLambertMaterial({ color: '#2b3646' });
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 0.6), pm); p.position.set(s * (HALF + 2.2), 3.5, 0); g.add(p); }
  const banner = canvasTex(1024, 128, (c, w, h) => {
    c.fillStyle = '#e8402a'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < 64; x++) { c.fillStyle = x % 2 ? '#111' : '#fff'; c.fillRect(x * 16, 0, 16, 12); c.fillStyle = x % 2 ? '#fff' : '#111'; c.fillRect(x * 16, h - 12, 16, 12); }
    c.fillStyle = '#fff'; c.font = 'bold 72px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('START · FINISH', w / 2, h / 2 + 4);
  });
  const b = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 5, 1.6, 0.4), [pm, pm, pm, pm, new THREE.MeshBasicMaterial({ map: banner }), new THREE.MeshBasicMaterial({ map: banner })]);
  b.position.y = 6.6; g.add(b);
  scene.add(g);
}

// 길가 건물/관중석 몇 개 (지나가는 느낌)
{
  const cols = ['#e8e2d0', '#d0dbe8', '#f0c9a0', '#c8e0c0', '#e8c8d8'];
  for (let i = 0; i < 26; i++) {
    const k = Math.floor(Math.random() * N); const s = Math.random() < 0.5 ? -1 : 1;
    const o = s * (HALF + 22 + Math.random() * 40);
    const x = P[k].x + R[k].x * o, z = P[k].z + R[k].z * o;
    if (distToTrack(x, z, 4) < 18) continue;
    const w = 8 + Math.random() * 14, h = 5 + Math.random() * 14, d = 8 + Math.random() * 12;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: cols[i % cols.length] }));
    m.position.set(x, h / 2, z); m.rotation.y = headingOf(T[k]); scene.add(m);
  }
}

/* ---------------- 차 / 운전석 ---------------- */
const rig = new THREE.Group(); scene.add(rig);
const EYE = 1.15;
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.05, 2700);
camera.position.set(0, EYE, 0);
camera.rotation.order = 'YXZ';
rig.add(camera);

const cockpit = new THREE.Group(); rig.add(cockpit);
{
  const dark = new THREE.MeshStandardMaterial({ color: '#23272f', roughness: 0.85 });
  const darker = new THREE.MeshStandardMaterial({ color: '#15181d', roughness: 0.9 });
  const paint = new THREE.MeshStandardMaterial({ color: '#d8261b', roughness: 0.3, metalness: 0.35 });
  // 보닛
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 2.2), paint);
  hood.position.set(0, 0.8, -2.25); hood.rotation.x = 0.04; cockpit.add(hood);
  const hoodBulge = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 1.9), paint);
  hoodBulge.position.set(0, 0.86, -2.25); hoodBulge.rotation.x = 0.04; cockpit.add(hoodBulge);
  // 대시보드
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 0.62), dark);
  dash.position.set(0, 0.66, -1.0); cockpit.add(dash);
  // 계기판 덮개
  const hoodC = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.16), darker);
  hoodC.position.set(0, 1.045, -0.8); cockpit.add(hoodC);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.17, 0.05), darker);
  bezel.position.set(0, 0.965, -0.755); bezel.rotation.x = -0.3; cockpit.add(bezel);
  // A필러, 지붕
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 0.12), darker);
    p.position.set(s * 0.84, 1.3, -0.78); p.rotation.x = -0.55; p.rotation.z = s * 0.12; cockpit.add(p);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 0.5), darker);
  roof.position.set(0, 1.56, -0.6); cockpit.add(roof);
  // 룸미러
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.03), darker);
  mirror.position.set(0.12, 1.44, -0.72); cockpit.add(mirror);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.07), new THREE.MeshBasicMaterial({ color: '#8fa9bf' }));
  glass.position.set(0.12, 1.44, -0.704); cockpit.add(glass);
}

// 계기판 (캔버스)
const gaugeCanvas = document.createElement('canvas'); gaugeCanvas.width = 512; gaugeCanvas.height = 200;
const gctx = gaugeCanvas.getContext('2d');
const gaugeTex = new THREE.CanvasTexture(gaugeCanvas); gaugeTex.colorSpace = THREE.SRGBColorSpace;
{
  const g = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.156), new THREE.MeshBasicMaterial({ map: gaugeTex }));
  g.position.set(0, 0.965, -0.727); g.rotation.x = -0.3; cockpit.add(g);
}
function drawGauge(kmh, gear, rpm) {
  const g = gctx, w = 512, h = 200;
  g.fillStyle = '#07090d'; g.fillRect(0, 0, w, h);
  // rpm 막대
  const bars = 24;
  for (let i = 0; i < bars; i++) {
    const on = i / bars < rpm;
    g.fillStyle = on ? (i > 19 ? '#ff3b30' : i > 15 ? '#ffcc00' : '#38d36b') : '#1c222b';
    g.fillRect(28 + i * 19.5, 16, 15, 22);
  }
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 110px -apple-system, sans-serif'; g.fillText(String(kmh), w / 2, 118);
  g.font = 'bold 26px sans-serif'; g.fillStyle = '#9aa6b5'; g.fillText('km/h', w / 2, 182);
  g.textAlign = 'left'; g.font = 'bold 30px sans-serif'; g.fillStyle = '#9aa6b5'; g.fillText('기어', 28, 92);
  g.font = 'bold 64px sans-serif'; g.fillStyle = '#ffcc00'; g.fillText(String(gear), 38, 148);
  gaugeTex.needsUpdate = true;
}

// 핸들
const wheel = new THREE.Group();
wheel.position.set(0, 0.76, -0.48); wheel.rotation.x = 0.42;
cockpit.add(wheel);
const wheelSpin = new THREE.Group(); wheel.add(wheelSpin);
{
  const rim = new THREE.MeshStandardMaterial({ color: '#1a1c20', roughness: 0.6 });
  const metal = new THREE.MeshStandardMaterial({ color: '#7d8590', roughness: 0.35, metalness: 0.6 });
  wheelSpin.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.024, 14, 56), rim));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.05, 20), rim);
  hub.rotation.x = Math.PI / 2; wheelSpin.add(hub);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20), new THREE.MeshBasicMaterial({ color: '#e8402a' }));
  badge.position.z = 0.027; wheelSpin.add(badge);
  for (const a of [0, Math.PI, -Math.PI / 2]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.018), metal);
    sp.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0); sp.rotation.z = a; wheelSpin.add(sp);
  }
  // 12시 표시
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.03), new THREE.MeshBasicMaterial({ color: '#ffcc00' }));
  mark.position.set(0, 0.19, 0.005); wheelSpin.add(mark);
}

/* ---------------- 미니맵 ---------------- */
const mini = $('mini'), mctx = mini.getContext('2d');
let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
const msc = 170 / Math.max(maxX - minX, maxZ - minZ);
const mx = (x) => 100 + (x - (minX + maxX) / 2) * msc, mz = (z) => 100 + (z - (minZ + maxZ) / 2) * msc;
function drawMini(x, z) {
  mctx.clearRect(0, 0, 200, 200);
  mctx.lineJoin = 'round'; mctx.lineCap = 'round';
  mctx.beginPath(); P.forEach((p, i) => (i ? mctx.lineTo(mx(p.x), mz(p.z)) : mctx.moveTo(mx(p.x), mz(p.z)))); mctx.closePath();
  mctx.strokeStyle = 'rgba(0,0,0,.55)'; mctx.lineWidth = 14; mctx.stroke();
  mctx.strokeStyle = 'rgba(255,255,255,.9)'; mctx.lineWidth = 6; mctx.stroke();
  mctx.fillStyle = '#111'; mctx.fillRect(mx(P[0].x) - 6, mz(P[0].z) - 2, 12, 4);
  mctx.beginPath(); mctx.arc(mx(x), mz(z), 8, 0, Math.PI * 2); mctx.fillStyle = '#e8402a'; mctx.fill();
  mctx.lineWidth = 2.5; mctx.strokeStyle = '#fff'; mctx.stroke();
}

/* ---------------- 입력: 기울기 핸들 ---------------- */
let gotMotion = false, rawAngle = 0, neutral = null, tilt = 0;
let sensDeg = store.get('hr-sens', 35);
let invert = store.get('hr-invert', false);
let levelOn = store.get('hr-level', true);
let autoGas = store.get('hr-auto', false);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
window.addEventListener('devicemotion', (e) => {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  if (Math.hypot(g.x, g.y) < 2.5) return; // 폰이 거의 누워 있으면 무시
  gotMotion = true;
  const a = Math.atan2(g.x, g.y);
  rawAngle = a;
  if (neutral == null) neutral = a;
  const t = wrap(neutral - a) * (invert ? -1 : 1);
  tilt += (t - tilt) * 0.45;
});

const keys = {};
addEventListener('keydown', (e) => { keys[e.key] = true; if (e.key === 'Escape' && state === 'race') pauseGame(); });
addEventListener('keyup', (e) => { keys[e.key] = false; });

const pedal = { gas: false, brake: false };
function bindPedal(el, key) {
  const ids = new Set();
  const upd = () => { pedal[key] = ids.size > 0; el.classList.toggle('on', pedal[key]); };
  el.addEventListener('pointerdown', (e) => { ids.add(e.pointerId); el.setPointerCapture?.(e.pointerId); upd(); unlockAudio(); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, (e) => { ids.delete(e.pointerId); upd(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPedal($('gas'), 'gas'); bindPedal($('brake'), 'brake');

/* ---------------- 소리 (엔진) ---------------- */
let ac = null, eng = null;
function unlockAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square';
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 3;
    const gain = ac.createGain(); gain.gain.value = 0;
    const g2 = ac.createGain(); g2.gain.value = 0.35;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(gain); gain.connect(ac.destination);
    o1.start(); o2.start();
    eng = { o1, o2, lp, gain };
  } catch { ac = null; }
}
function engineSound(rpm, throttle, on) {
  if (!eng) return;
  const t = ac.currentTime, f = 42 + rpm * 120;
  eng.o1.frequency.setTargetAtTime(f, t, 0.03);
  eng.o2.frequency.setTargetAtTime(f / 2, t, 0.03);
  eng.lp.frequency.setTargetAtTime(500 + throttle * 900 + rpm * 500, t, 0.05);
  eng.gain.gain.setTargetAtTime(on ? 0.05 + throttle * 0.07 : 0, t, 0.08);
}

/* ---------------- 차 물리 ---------------- */
const car = { x: 0, z: 0, h: 0, v: 0, idx: 0, lat: 0, steer: 0, slip: 0 };
const GEARS = [0, 11, 20, 29, 38, 47, 99];
function gearOf(v) { let g = 1; while (g < 6 && v > GEARS[g]) g++; return g; }
function rpmOf(v) { const g = gearOf(v), lo = GEARS[g - 1], hi = Math.min(GEARS[g], 60); return 0.3 + 0.7 * Math.min(1, (v - lo) / (hi - lo)); }

function resetCar() {
  const k = N - 8; car.x = P[k].x; car.z = P[k].z; car.h = headingOf(T[k]); car.v = 0; car.idx = k; car.lat = 0;
}

function nearest() {
  let best = Infinity, bi = car.idx;
  for (let d = -40; d <= 40; d++) {
    const i = (car.idx + d + N) % N; const dx = P[i].x - car.x, dz = P[i].z - car.z; const dd = dx * dx + dz * dz;
    if (dd < best) { best = dd; bi = i; }
  }
  if (best > 60 * 60) for (let i = 0; i < N; i++) { const dx = P[i].x - car.x, dz = P[i].z - car.z; const dd = dx * dx + dz * dz; if (dd < best) { best = dd; bi = i; } }
  const prev = car.idx; car.idx = bi;
  car.lat = (car.x - P[bi].x) * R[bi].x + (car.z - P[bi].z) * R[bi].z;
  return { prev, cur: bi };
}

function steerInput() {
  const max = (sensDeg * Math.PI) / 180;
  let s = tilt / max;
  if (Math.abs(tilt) < 0.025) s = 0;
  s = Math.max(-1, Math.min(1, s));
  return Math.sign(s) * Math.pow(Math.abs(s), 1.25);
}

function physics(dt, gasOn, brakeOn, s) {
  const offLevel = Math.abs(car.lat) > HALF + CURB ? 1 : 0;
  const vmax = offLevel ? 19 : 58;
  if (gasOn) car.v += 15 * Math.max(0, 1 - Math.pow(car.v / vmax, 1.6)) * dt;
  if (brakeOn) car.v -= 30 * dt;
  car.v -= (1.2 + 0.0008 * car.v * car.v) * dt;
  if (offLevel && car.v > 19) car.v -= 20 * dt;
  car.v = Math.max(0, car.v);
  const ang = (s * 0.6) / (1 + car.v / 9);
  let yaw = (car.v * Math.tan(ang)) / 2.6;
  const grip = offLevel ? 12 : 22;
  car.slip = 0;
  if (car.v > 1 && Math.abs(yaw * car.v) > grip) {
    const lim = grip / car.v; car.slip = Math.min(1, (Math.abs(yaw) - lim) / lim);
    yaw = Math.sign(yaw) * lim; car.v -= 5 * car.slip * dt;
  }
  car.h -= yaw * dt;
  car.x += -Math.sin(car.h) * car.v * dt;
  car.z += -Math.cos(car.h) * car.v * dt;
  const r = nearest();
  // 너무 멀리 나가면 보이지 않는 벽
  if (Math.abs(car.lat) > 30) {
    const o = Math.sign(car.lat) * 30; const i = car.idx;
    car.x = P[i].x + R[i].x * o; car.z = P[i].z + R[i].z * o; car.v *= 0.5;
  }
  return r;
}

/* ---------------- 게임 상태 ---------------- */
let state = 'home';
let raceT = 0, lapStart = 0, lap = 1, laps = [], half = false, crossedStart = false, wrongT = 0;
let bestLap = store.get('hr-bestlap', null), bestTotal = store.get('hr-best', null);
const fmt = (t) => { if (t == null) return '--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };

function showOnly(id) {
  for (const k of ['home', 'calib', 'pause', 'result']) $(k).classList.toggle('hide', k !== id);
}
function setMsg(text, ms = 1200, small = false) {
  const m = $('msg'); m.textContent = text; m.classList.toggle('small', small); m.classList.add('on');
  clearTimeout(setMsg.t); setMsg.t = setTimeout(() => m.classList.remove('on'), ms);
}
function refreshHomeBest() {
  $('homeBest').innerHTML = bestTotal ? `최고 기록 <b>${fmt(bestTotal)}</b> · 최고 랩 <b>${fmt(bestLap)}</b>` : '';
}

const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
async function askSensors() {
  // iOS: 버튼 누른 순간 바로 권한 요청 (다른 await 보다 먼저)
  let perm = null;
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      perm = DeviceMotionEvent.requestPermission();
    }
  } catch {}
  // 전체화면·가로 고정·화면 꺼짐 방지는 기다리지 않음 (안 되는 기기도 있음)
  try {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
    }
  } catch {}
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {}
  if (perm) { try { await timeout(perm, 8000); } catch {} }
}

function calibrate(done) {
  state = 'calib'; showOnly('calib');
  let n = 3; $('count').textContent = n;
  const iv = setInterval(() => {
    n--;
    if (n > 0) { $('count').textContent = n; return; }
    clearInterval(iv);
    if (gotMotion) { neutral = rawAngle; tilt = 0; }
    showOnly(null); done();
  }, 800);
}

function startRace() {
  resetCar(); raceT = 0; lapStart = 0; lap = 1; laps = []; half = false; crossedStart = false;
  $('hud').classList.remove('hide'); $('pedals').classList.remove('hide');
  calibrate(() => { state = 'race'; setMsg('출발!', 900); });
}

function pauseGame() { if (state !== 'race') return; state = 'paused'; showOnly('pause'); }
function finish() {
  state = 'done';
  const total = raceT; const isNew = bestTotal == null || total < bestTotal;
  if (isNew) { bestTotal = total; store.set('hr-best', total); }
  $('resTime').textContent = fmt(total);
  $('resLaps').innerHTML = laps.map((t, i) => `${i + 1}랩 ${fmt(t)}`).join(' · ');
  $('resNew').classList.toggle('hide', !isNew);
  setTimeout(() => showOnly('result'), 900);
  setMsg('🏁 완주!', 900);
}

$('startBtn').onclick = async () => { unlockAudio(); await askSensors(); startRace(); };
$('resumeBtn').onclick = () => { showOnly(null); state = 'race'; };
$('recenterBtn').onclick = () => calibrate(() => { state = 'race'; });
$('quitBtn').onclick = () => { state = 'home'; resetCar(); $('hud').classList.add('hide'); $('pedals').classList.add('hide'); refreshHomeBest(); showOnly('home'); };
$('pauseBtn').onclick = pauseGame;
$('againBtn').onclick = () => { showOnly(null); startRace(); };
$('homeBtn').onclick = $('quitBtn').onclick;
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

const optLevel = $('optLevel'), optAuto = $('optAuto'), optInvert = $('optInvert'), sens = $('sens');
optLevel.checked = levelOn; optAuto.checked = autoGas; optInvert.checked = invert; sens.value = sensDeg;
document.body.classList.toggle('auto', autoGas);
const sensLabel = () => { $('sensVal').textContent = sensDeg <= 25 ? '예민' : sensDeg >= 50 ? '둔함' : '보통'; };
sensLabel();
optLevel.onchange = () => { levelOn = optLevel.checked; store.set('hr-level', levelOn); };
optAuto.onchange = () => { autoGas = optAuto.checked; store.set('hr-auto', autoGas); document.body.classList.toggle('auto', autoGas); };
optInvert.onchange = () => { invert = optInvert.checked; store.set('hr-invert', invert); };
sens.oninput = () => { sensDeg = +sens.value; store.set('hr-sens', sensDeg); sensLabel(); };
if (matchMedia('(pointer: coarse)').matches) $('deskHint').classList.add('hide');
refreshHomeBest();

function checkRotate() {
  const portrait = innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches;
  $('rotate').classList.toggle('hide', !portrait);
}

/* ---------------- 루프 ---------------- */
let last = performance.now(), gaugeT = 0, miniT = 0;
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  checkRotate();
}
addEventListener('resize', resize); resize();
resetCar();

function keyboardTilt(dt) {
  const max = (sensDeg * Math.PI) / 180;
  const target = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
  if (target) tilt += (target * max - tilt) * Math.min(1, dt * 6);
  else tilt += (0 - tilt) * Math.min(1, dt * 8);
}

const AUTO_BACK = 5;
let offT = 0, wrongHold = 0;
function backToRoad(auto) {
  nearest();
  const i = car.idx;
  car.x = P[i].x; car.z = P[i].z; car.h = headingOf(T[i]); car.v = 0; car.lat = 0;
  offT = 0; wrongHold = 0; wrongT = 0;
  const f = $('flash'); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
  setMsg(auto ? '자동으로 도로 복귀' : '뿅!', 900, true);
}
$('backBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'race') backToRoad(false); });

function step(dt) {
  if (!gotMotion) keyboardTilt(dt);
  const racing = state === 'race';
  const gasOn = racing && !!(pedal.gas || keys.ArrowUp || keys.w || (autoGas && !pedal.brake && !keys.ArrowDown));
  const brakeOn = racing && !!(pedal.brake || keys.ArrowDown || keys.s);
  const s = steerInput();
  car.steer = s;
  const sub = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / sub;
  for (let i = 0; i < sub; i++) {
    const { prev, cur } = physics(h, gasOn, brakeOn, racing ? s : 0);
    if (!racing) continue;
    // 진행 체크
    if (cur > N * 0.45 && cur < N * 0.55) half = true;
    if (prev > N * 0.9 && cur < N * 0.1) {
      if (!crossedStart) { crossedStart = true; }
      else if (half) {
        const lt = raceT - lapStart; laps.push(lt); lapStart = raceT; half = false;
        if (bestLap == null || lt < bestLap) { bestLap = lt; store.set('hr-bestlap', lt); }
        if (lap >= LAPS) { finish(); break; }
        lap++; setMsg(lap === LAPS ? '마지막 랩!' : `${lap}랩`, 1200);
      }
    }
    if (prev < N * 0.1 && cur > N * 0.9 && crossedStart) crossedStart = false; // 출발선 뒤로 넘어감
    raceT += h;
  }
  // 역주행 안내
  const fx = -Math.sin(car.h), fz = -Math.cos(car.h);
  const dot = fx * T[car.idx].x + fz * T[car.idx].z;
  wrongT = racing && car.v > 3 && dot < -0.3 ? wrongT + dt : 0;
  if (wrongT > 1) { setMsg('↩ 반대 방향!', 600, true); wrongT = 0.5; }
  // 도로 이탈 / 반대 방향 → 복귀 버튼, 5초 넘게 풀밭이면 자동 복귀
  offT = racing && Math.abs(car.lat) > HALF + CURB ? offT + dt : 0;
  wrongHold = racing && dot < -0.3 ? wrongHold + dt : 0;
  if (offT > AUTO_BACK) backToRoad(true);
  return { gasOn, brakeOn };
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const { gasOn, brakeOn } = step(dt);

  // 카메라/운전석
  rig.position.set(car.x, 0, car.z); rig.rotation.y = car.h;
  const off = Math.abs(car.lat) > HALF + CURB;
  const shake = (off ? 0.02 : 0.003) * Math.min(1, car.v / 20);
  camera.position.set((Math.random() - 0.5) * shake, EYE + (Math.random() - 0.5) * shake, 0);
  const roll = levelOn && gotMotion ? -tilt : 0;
  camera.rotation.set(-0.035 + (brakeOn ? 0.012 : 0) - (gasOn ? 0.006 : 0), car.steer * -0.04, roll);
  camera.fov = 56 + Math.min(12, car.v * 0.2); camera.updateProjectionMatrix();
  wheelSpin.rotation.z = -tilt * (gotMotion ? 1 : 2.2);
  scene.userData.sky.position.copy(rig.position);

  gaugeT -= dt;
  if (gaugeT <= 0) { gaugeT = 1 / 20; drawGauge(Math.round(car.v * 3.6), gearOf(car.v), rpmOf(car.v)); }
  engineSound(rpmOf(car.v), gasOn ? 1 : 0, state === 'race' || state === 'calib' || state === 'done');

  if (state === 'race' || state === 'paused' || state === 'done' || state === 'calib') {
    $('hLap').textContent = `랩 ${Math.min(lap, LAPS)}/${LAPS}`;
    $('hTime').textContent = fmt(raceT);
    $('hBest').textContent = `최고 랩 ${fmt(bestLap)}`;
    const showBack = state === 'race' && (offT > 0.6 || wrongHold > 1.2);
    const bb = $('backBtn'); bb.classList.toggle('hide', !showBack);
    if (showBack) {
      const txt = offT > 0.6 ? `🔄 도로로 돌아가기 · ${Math.max(1, Math.ceil(AUTO_BACK - offT))}` : '🔄 도로로 돌아가기';
      if (bb.textContent !== txt) bb.textContent = txt;
    }
    miniT -= dt; if (miniT <= 0) { miniT = 1 / 15; drawMini(car.x, car.z); }
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// 테스트용
window.__game = {
  car, get state() { return state; }, P, T, R, N,
  setTilt(t) { tilt = t; }, startRace, setState(s) { state = s; },
  sim(sec, steerFn, gas = true) {
    const was = state, gm = gotMotion; state = 'race'; gotMotion = true; const dt = 1 / 60; let t = 0;
    while (t < sec && state === 'race') { tilt = steerFn(car) * (sensDeg * Math.PI / 180); pedal.gas = gas; step(dt); t += dt; }
    pedal.gas = false; gotMotion = gm; return { t, lap, laps: [...laps], raceT, state, was };
  },
};
