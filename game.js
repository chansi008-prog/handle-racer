import * as THREE from 'three';
const VERSION = '4.2'; // 바꿀 때마다 올리기 (index.html, controller.html, controller.js도 같이)
// 새 버전이 올라왔는데 폰·태블릿이 예전 파일을 기억하고 있으면 한 번 새로 받아온다
fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((j) => {
  if (!j?.v || j.v === VERSION) return;
  const u = new URL(location.href);
  if (u.searchParams.get('u') === j.v) return; // 이미 한 번 시도함
  u.searchParams.set('u', j.v); location.replace(u.toString());
}).catch(() => {});
import { createMusic } from './music.js?v=3.9'; // 음악을 바꾸면 이 v도 올리기
import { patchFog, makeSky, weatherSky, detail, makeTerrain, makeForest, setupShadow, castStatic, SUN_DIR } from './depth.js?v=4.1';
import { glossy, glossLand, glossWeather, makeSmoke, makeSpeedBlur, aboveBlur } from './fx.js?v=4.1';
import { createEngine } from './engine.js?v=4.1';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const ROAD_W = 14;
const HALF = ROAD_W / 2;
const CURB = 1.4;

/* ---------------- 트랙 ---------------- */
// 도심 코스용: 꺾은선의 모서리를 반지름 r로 둥글게 깎은 점들 ([x, z, r], r=0이면 그냥 지나는 점)
function filletPath(V) {
  const n = V.length, arcs = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = V[(i - 1 + n) % n], [bx, bz, r] = V[i], [qx, qz] = V[(i + 1) % n];
    if (!r) { arcs.push([[bx, bz]]); continue; }
    let ux = ax - bx, uz = az - bz; const lu = Math.hypot(ux, uz); ux /= lu; uz /= lu;
    let wx = qx - bx, wz = qz - bz; const lw = Math.hypot(wx, wz); wx /= lw; wz /= lw;
    const th = Math.acos(Math.max(-1, Math.min(1, ux * wx + uz * wz)));
    const d = r / Math.tan(th / 2), cd = r / Math.sin(th / 2);
    let mx = ux + wx, mz = uz + wz; const lm = Math.hypot(mx, mz); mx /= lm; mz /= lm;
    const ox = bx + mx * cd, oz = bz + mz * cd;
    const a1 = Math.atan2(bz + uz * d - oz, bx + ux * d - ox), a2 = Math.atan2(bz + wz * d - oz, bx + wx * d - ox);
    let da = a2 - a1; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
    const k = Math.max(3, Math.ceil((Math.abs(da) * r) / 4)), arc = [];
    for (let j = 0; j <= k; j++) { const t = a1 + (da * j) / k; arc.push([ox + Math.cos(t) * r, oz + Math.sin(t) * r]); }
    arcs.push(arc);
  }
  const out = [];
  arcs.forEach((arc, i) => {
    out.push(...arc);
    const e = arc[arc.length - 1], f = arcs[(i + 1) % n][0], L = Math.hypot(f[0] - e[0], f[1] - e[1]), m = Math.floor(L / 25);
    for (let j = 1; j < m; j++) out.push([e[0] + ((f[0] - e[0]) * j) / m, e[1] + ((f[1] - e[1]) * j) / m]);
  });
  return out;
}
const TRACKS = [
  { // 한 바퀴 약 2.6km (1분 안팎): 긴 출발 직선 → 1번 코너 → 헤어핀 → S자 → 빠른 오른쪽 → 뒤쪽 굽이길
    id: 2, name: '서킷', tk: 0.92, cx: 248, cz: -41,
    ctrl: [[0, 0], [0, -260], [30, -380], [130, -420], [240, -400], [300, -330], [280, -250], [210, -210],
      [190, -140], [250, -90], [360, -110], [450, -180], [520, -150], [540, -40], [480, 40], [400, 60], [380, 140],
      [430, 220], [400, 300], [300, 330], [180, 300], [130, 230], [60, 220], [10, 150]],
  },
  { // 도심 그랑프리: 빌딩 사이 직각 코너, 방호벽, 긴 출발 직선
    id: 3, name: '도심', tk: 1, city: true,
    ctrl: filletPath([[0, 0, 0], [0, -300, 28], [300, -300, 18], [300, -380, 18], [520, -380, 40], [520, -140, 14], [430, -140, 14],
      [430, -40, 25], [540, 60, 35], [540, 150, 28], [0, 150, 28]]),
  },
  { // 바다 그랑프리: 왼쪽이 바다인 해안 직선 → 언덕 쪽 굽이길 → 다시 바닷가로
    id: 4, name: '바다', tk: 0.92, coast: true,
    ctrl: [[0, 0], [0, -260], [25, -350], [100, -380], [170, -340], [190, -260], [250, -220], [340, -250], [400, -330], [480, -320],
      [500, -230], [440, -150], [360, -110], [330, -30], [380, 50], [460, 90], [470, 180], [400, 240], [300, 230], [230, 170],
      [150, 190], [80, 260], [20, 240], [0, 150]],
  },
  { // 단풍 그랑프리: 붉은 산에 둘러싸인 굽이길, 연못과 정자
    id: 5, name: '단풍', tk: 0.92, autumn: true,
    ctrl: [[0, 0], [0, -220], [40, -320], [140, -360], [220, -320], [230, -240], [180, -170], [200, -100], [290, -80], [380, -140], [420, -240],
      [500, -280], [580, -230], [590, -120], [530, -40], [540, 60], [600, 140], [560, 240], [450, 260], [360, 200], [280, 240], [180, 280], [80, 260], [20, 180]],
  },
  { // 사막 그랑프리: 마리나 옆 출발 직선(빛나는 호텔 아치) → 모래 언덕 사이 → 가운데 유리 탑
    id: 6, name: '사막', tk: 1, desert: true,
    ctrl: [[0, 0], [0, -300], [30, -380], [120, -400], [200, -360], [260, -380], [420, -380], [520, -330], [540, -240], [470, -190], [470, -110],
      [560, -60], [580, 40], [520, 110], [420, 110], [340, 60], [260, 110], [220, 190], [140, 230], [40, 220], [0, 150]],
  },
  { // 설원 그랑프리: 크게 휘는 코너가 이어지는 눈밭 길, 통나무 마을과 케이블카
    id: 7, name: '설원', tk: 0.95, snow: true,
    ctrl: [[0, 0], [0, -240], [-30, -340], [20, -430], [130, -450], [230, -400], [330, -430], [430, -400], [470, -300], [420, -220], [450, -130],
      [400, -50], [430, 40], [380, 120], [280, 130], [240, 50], [170, 10], [120, 80], [130, 180], [70, 240], [10, 170]],
  },
  { // 화산 그랑프리: 가운데 화산을 끼고 도는 꼬불꼬불한 길, 용암 강과 횃불
    id: 8, name: '화산', tk: 0.95, volcano: true,
    ctrl: [[0, 0], [0, -200], [40, -280], [120, -290], [150, -360], [90, -430], [140, -500], [250, -490], [330, -430], [420, -460], [500, -400],
      [490, -300], [430, -250], [470, -170], [540, -110], [510, -20], [420, 0], [400, 90], [320, 150], [200, 130], [130, 190], [40, 190], [0, 110]],
  },
  { // 고속 서킷: 540m가 넘는 직선 두 개와 크게 도는 코너, 풍력 발전기가 도는 들판
    id: 9, name: '고속', tk: 1, wind: true,
    ctrl: filletPath([[0, 0, 0], [0, -560, 65], [240, -560, 50], [280, -360, 45], [580, -330, 60], [460, 330, 75], [0, 330, 75]]),
  },
  { // 꼬불 서킷: 숲 골짜기 사이로 쉴 새 없이 꺾이는 길
    id: 10, name: '꼬불', tk: 1, forest: true,
    ctrl: filletPath([[0, 0, 0], [0, -230, 38], [92, -290, 40], [104, -90, 38], [196, -50, 38], [190, -250, 40], [290, -310, 42], [306, -140, 36], [405, -190, 38],
      [480, -70, 42], [370, -15, 36], [425, 95, 38], [315, 135, 38], [262, 10, 36], [160, 55, 36], [205, 175, 38], [95, 215, 36], [0, 190, 40]]),
  },
  { // 강변 도심: 강을 낀 출발 직선, 건너편 유리 빌딩, 사장교, 가운데 큰 공원
    id: 11, name: '강변', tk: 1, city: true, river: true,
    ctrl: filletPath([[0, 0, 0], [0, -360, 30], [140, -360, 20], [140, -250, 20], [330, -250, 24], [330, -400, 28], [520, -400, 36], [520, -60, 22],
      [400, -60, 16], [400, 90, 26], [180, 90, 16], [180, 190, 26], [0, 190, 30]]),
  },
];
const CAR_COL2 = ['#e8402a', '#1f8fff', '#ffcc00', '#22b35a', '#8a4fd8', '#ff7ac8'];
// 바닷가 선 (이 x보다 서쪽은 바다)
const coastX = (z) => -31 + 6 * Math.sin(z / 90) + 3 * Math.sin(z / 31);
const trackIdx = TRACKS[store.get('hr-track', 0)] ? store.get('hr-track', 0) : 0;
const TRK = TRACKS[trackIdx];
const CTRL = TRK.ctrl;
const TRACK_ID = TRK.id; // 트랙마다 기록·유령을 따로 모음
const TK = TRK.tk; // 트랙 크기 배율
const curve = new THREE.CatmullRomCurve3(CTRL.map(([x, z]) => new THREE.Vector3(x * TK, 0, z * TK)), true, 'centripetal');
const N = 2400;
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
patchFog();
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#cfe6fb');
scene.background = HORIZON;
scene.fog = new THREE.Fog(HORIZON, 260, 1700);
const hemi = new THREE.HemisphereLight('#dff0ff', TRK.snow ? '#aebfd2' : TRK.volcano ? '#5a3a2e' : '#4a6a2a', 1.15); scene.add(hemi);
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
const TICK = []; // 트랙 장식이 매 프레임 할 일 (낙엽, 빛 아치 등)
function noise(g, w, h, base, amp, n) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * amp;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

// 하늘 (해·구름은 depth.js)
scene.userData.sky = makeSky(); scene.add(scene.userData.sky);
TICK.push((dt) => { scene.userData.sky.material.uniforms.time.value += dt; });

// 잔디
let CX = TRK.cx, CZ = TRK.cz;
if (CX == null) { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const p of P) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); } CX = (a + b) / 2; CZ = (c + d) / 2; }
{
  const tex = canvasTex(256, 256, (g, w, h) => {
    noise(g, w, h, TRK.city ? '#868a90' : TRK.desert ? '#dcb97f' : TRK.autumn ? '#7d843c' : TRK.snow ? '#eaf1f8' : TRK.volcano ? '#453c3a' : '#5f9e3a', TRK.desert ? 0.12 : TRK.snow ? 0.05 : 0.22, 5000);
    if (TRK.autumn) for (let i = 0; i < 900; i++) { g.fillStyle = ['#c0392b', '#e67e22', '#f1c40f', '#8e3b1a'][i % 4]; g.fillRect(Math.random() * w, Math.random() * h, 3, 2); }
    if (TRK.desert) for (let i = 0; i < 40; i++) { g.strokeStyle = 'rgba(160,110,50,.18)'; g.lineWidth = 2; const y = Math.random() * h; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w / 3, y - 8, (2 * w) / 3, y + 8, w, y); g.stroke(); }
  }, true);
  tex.repeat.set(500, 500);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), detail(new THREE.MeshLambertMaterial({ map: tex }), { amp: TRK.city ? 0.2 : TRK.snow ? 0.18 : 0.55, bump: TRK.city ? 0 : 0.35 }));
  m.rotation.x = -Math.PI / 2; m.position.set(CX, 0, CZ); m.receiveShadow = true; scene.add(m);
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
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m); return m;
}

// 도로
{
  const tex = canvasTex(256, 512, (g, w, h) => {
    noise(g, w, h, '#4b4e54', 0.18, 9000);
    g.fillStyle = '#f2f2f2'; g.fillRect(10, 0, 8, h); g.fillRect(w - 18, 0, 8, h);
    g.fillStyle = '#f5f5f5'; g.fillRect(w / 2 - 4, 0, 8, h * 0.5);
  }, true);
  scene.userData.roadMat = new THREE.MeshLambertMaterial({ map: tex });
  ribbon(-HALF, HALF, 0.03, 12, scene.userData.roadMat);
  const curbTex = canvasTex(16, 64, (g, w, h) => {
    g.fillStyle = '#e23b2e'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#f4f4f4'; g.fillRect(0, h / 2, w, h / 2);
  }, true);
  const cm = new THREE.MeshLambertMaterial({ map: curbTex });
  ribbon(-HALF - CURB, -HALF, 0.04, 3, cm);
  ribbon(HALF, HALF + CURB, 0.04, 3, cm);
  // 갓길 흙
  const dirt = new THREE.MeshLambertMaterial({ color: TRK.city ? '#b9bcc2' : TRK.desert ? '#c9a46a' : TRK.autumn ? '#a0582a' : TRK.snow ? '#c3d2e2' : TRK.volcano ? '#6a5148' : '#8f8a6a' });
  ribbon(-HALF - CURB - 3, -HALF - CURB, 0.02, 10, dirt);
  ribbon(HALF + CURB, HALF + CURB + 3, 0.02, 10, dirt);
}

function distToTrack(x, z, step = 6) {
  let best = Infinity;
  for (let i = 0; i < N; i += step) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < best) best = d; }
  return Math.sqrt(best);
}

// 길가 기둥 (속도감)
if (!TRK.city) {
  const every = Math.round(25 / SEG);
  const count = Math.floor(N / every) * 2;
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.1, 0.18), new THREE.MeshLambertMaterial({ color: TRK.snow ? '#1f5fbf' : '#f4f4f4' }), count);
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

// 나무 (단풍 트랙은 둥근 단풍나무)
if (!TRK.city && !TRK.desert && !TRK.volcano) {
  const COUNT = TRK.autumn ? 1300 : TRK.wind ? 260 : TRK.forest ? 1700 : 1000;
  const leaf = new THREE.InstancedMesh(TRK.autumn ? new THREE.IcosahedronGeometry(3.3, 1) : new THREE.ConeGeometry(2.4, 7, 7), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: !!TRK.autumn }), COUNT);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.4, 2, 6), new THREE.MeshLambertMaterial({ color: '#6b4a2b' }), COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color(); let k = 0, tries = 0;
  while (k < COUNT && tries < 8000) {
    tries++;
    const x = CX + (Math.random() - 0.5) * 1150, z = CZ + (Math.random() - 0.5) * 1150;
    if (distToTrack(x, z) < 20) continue;
    if (TRK.coast && (x < coastX(z) + 45 || Math.random() < 0.35)) continue;
    const sc = 0.7 + Math.random() * 0.9;
    s.set(sc, sc, sc); p.set(x, 2 * sc + 3.5 * sc, z); m.compose(p, q, s); leaf.setMatrixAt(k, m);
    if (TRK.autumn && Math.random() < 0.85) col.setHSL(Math.pow(Math.random(), 1.4) * 0.14, 0.9, 0.38 + Math.random() * 0.14); else col.setHSL(0.27 + Math.random() * 0.08, 0.5, 0.22 + Math.random() * 0.12);
    leaf.setColorAt(k, col);
    p.set(x, sc, z); m.compose(p, q, s); trunk.setMatrixAt(k, m); k++;
  }
  leaf.count = trunk.count = k; scene.add(leaf, trunk); scene.userData.trees = [leaf, trunk];
  if (TRK.snow) { // 나무 위에 쌓인 눈
    const cap = new THREE.InstancedMesh(new THREE.ConeGeometry(1.95, 5, 7).translate(0, 1.25, 0), new THREE.MeshLambertMaterial({ color: '#ffffff' }), k);
    for (let i = 0; i < k; i++) { leaf.getMatrixAt(i, m); cap.setMatrixAt(i, m); } scene.add(cap); scene.userData.trees.push(cap);
  }
}

// 먼 산과 구름
{
  const mat = new THREE.MeshLambertMaterial({ color: '#6c8aa3', flatShading: true }); scene.userData.mtMat = mat;
  if (TRK.city) for (let i = 0; i < 70; i++) { // 먼 빌딩 숲
    const a = (i / 70) * Math.PI * 2 + Math.random() * 0.05, r = 750 + Math.random() * 450;
    const h = 70 + Math.random() * 220, w = 30 + Math.random() * 60;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.6 + Math.random() * 0.8)), mat);
    b.position.set(CX + Math.cos(a) * r, h / 2, CZ + Math.sin(a) * r); b.rotation.y = Math.random() * 3; b.userData.noCast = true; scene.add(b);
  }
}
// 트랙 둘레 언덕과 먼 산맥 (depth.js). 안쪽과 길가는 평평하게 둔다
const LAND = (() => {
  const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const base = { d0: 95, d1: 260, hill: 26, mt: 330, rough: 26, low: '#5f9e3a', midc: '#3c6b2e', rock: '#7d7468', rock2: '#5e5750', top: '#f4f8fc', cliff: 0.8, tree: 190, snow: 250 };
  const th = TRK.wind ? { ...base, d0: 70, d1: 420, hill: 34, mt: 250, low: '#8fae45', midc: '#6d9440', snow: 330 }
    : TRK.forest ? { ...base, d0: 45, d1: 150, hill: 46, mt: 300, low: '#4f8a38', midc: '#2f5f2b', snow: 420, tree: 260 }
    : TRK.city ? { ...base, d0: 420, d1: 480, hill: 20, mt: 300, low: '#6d8a55', midc: '#4a6b3c', snow: 900 }
    : TRK.coast ? { ...base, hill: 34, mt: 230, low: '#6fa544', midc: '#4a7a35', rock: '#a08d72', rock2: '#857257', snow: 900 }
      : TRK.autumn ? { ...base, hill: 38, mt: 270, low: '#8a8a3e', midc: '#b8622a', mix: ['#c0392b', '#d9701e', '#e5a52a', '#a8321c', '#7a8f2a', '#cf4f22'], snow: 900, tree: 260, bump: 1.4 }
        : TRK.desert ? { ...base, d0: 60, hill: 30, mt: 170, rough: 6, low: '#dcb97f', midc: '#d6a868', rock: '#c08a55', rock2: '#a56f42', cliff: 0.72, tree: 120, snow: 900, pow: 1.6, bump: 0.6 }
          : TRK.snow ? { ...base, hill: 34, mt: 430, low: '#eaf1f8', midc: '#dfe9f3', rock: '#6f8093', rock2: '#8c9caf', cliff: 0.74, tree: 9999, snow: 60 }
            : TRK.volcano ? { ...base, hill: 26, mt: 330, low: '#453c3a', midc: '#4d3f3b', rock: '#5a3a30', rock2: '#3a302e', snow: 9000, tree: 60, cliff: 0.86 } : base;
  const mask = TRK.river ? (x) => Math.max(ss(-480, -760, x), ss(-20, 200, x)) : TRK.coast ? (x, z) => ss(70, 420, x - coastX(z)) : TRK.desert ? (x, z) => Math.max(ss(60, 260, x), ss(330, 620, z), ss(-420, -700, z), ss(-820, -1150, x)) : null;
  const L = makeTerrain({ P, CX, CZ, dist: distToTrack, mask, th }); scene.add(L.mesh);
  if (!TRK.desert && !TRK.volcano) scene.add(makeForest({ CX, CZ, H: L.H, count: TRK.city ? 700 : TRK.wind ? 500 : TRK.forest ? 2200 : TRK.autumn ? 800 : 1500, round: !!TRK.autumn, snow: !!TRK.snow, colors: TRK.autumn ? ['#c0392b', '#d9701e', '#e5a52a', '#a8321c', '#7a8f2a'] : TRK.snow ? ['#3d5a4a', '#4a6b58'] : ['#2f6b2c', '#3a7a30', '#4a8438', '#28592a'] }));
  return L;
})();

// 도심: 방호벽 + 철망 + 광고판 + 가로등 + 빌딩
const RIVER = [-330, -42]; // 강변 트랙의 강 (서쪽 둑, 동쪽 둑)
const WALL = HALF + CURB + 3.6; // 도심 방호벽 위치 (차는 이 안쪽에서 막힌다)
if (TRK.city) {
  const wall = (off, y0, y1, vLen, mat, flip = false) => {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const k = i % N, p = P[k], r = R[k], x = p.x + r.x * off, z = p.z + r.z * off, v = ((flip ? -i : i) * SEG) / vLen;
      pos.push(x, y0, z, x, y1, z); uv.push(v, 0, v, 1);
    }
    for (let i = 0; i < N; i++) { const o = i * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); scene.add(m); return m;
  };
  const ads = canvasTex(2048, 96, (c, w, h) => {
    const AD = [['HANDLE RACING', '#e8402a', '#fff'], ['제철한입', '#ffffff', '#1d7a3a'], ['깨방 BREAK ROOM', '#ffd21a', '#111'], ['런닥 RUN', '#111', '#7fe0ff'],
      ['오늘의 밥', '#1d2433', '#fff'], ['윷판', '#04573a', '#fff']];
    const bw = w / AD.length;
    AD.forEach(([t, bg, fg], i) => { c.fillStyle = bg; c.fillRect(i * bw, 0, bw, h); c.fillStyle = fg; c.font = 'italic 900 58px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, i * bw + bw / 2, h / 2 + 3); });
  }, true);
  const adM = new THREE.MeshLambertMaterial({ map: ads, side: THREE.DoubleSide });
  const conc = canvasTex(64, 64, (c, w, h) => { noise(c, w, h, '#d9dcdf', 0.12, 300); c.fillStyle = '#e23b2e'; c.fillRect(0, 0, w / 2, 8); c.fillStyle = '#f4f4f4'; c.fillRect(w / 2, 0, w / 2, 8); }, true);
  const concM = new THREE.MeshLambertMaterial({ map: conc, side: THREE.DoubleSide });
  const fence = canvasTex(64, 64, (c, w, h) => {
    c.strokeStyle = 'rgba(70,76,84,0.95)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke(); c.fillStyle = '#4a5058'; c.fillRect(0, 0, 4, h);
  }, true);
  fence.repeat.set(1, 3);
  const fenceM = new THREE.MeshLambertMaterial({ map: fence, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, depthWrite: false });
  for (const sd of [-1, 1]) {
    const o = sd * WALL;
    wall(o, 0, 1.0, 2, concM); wall(o * 1.001, 1.0, 1.8, 46, adM, sd > 0); wall(o * 1.002, 1.8, 4.6, 1.2, fenceM);
    // 벽 윗면 (두께가 있어 보이게)
    ribbon(o - 0.25, o + 0.25, 1.0, 50, new THREE.MeshLambertMaterial({ color: '#c9ccd1' }));
    // 바깥 인도
    ribbon(sd > 0 ? o + 0.25 : o - 9, sd > 0 ? o + 9 : o - 0.25, 0.08, 10, new THREE.MeshLambertMaterial({ color: '#a7aab0' }));
  }
  // 가로등
  {
    const every = Math.round(45 / SEG), cnt = Math.ceil(N / every) + 2;
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 9, 6).translate(0, 4.5, 0), new THREE.MeshLambertMaterial({ color: '#3b4049' }), cnt);
    const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.14, 0.14).translate(-1.3, 9, 0), new THREE.MeshLambertMaterial({ color: '#3b4049' }), cnt);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.2, 0.4).translate(-2.4, 8.85, 0), new THREE.MeshBasicMaterial({ color: '#fff3c4' }), cnt);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let k = 0;
    for (let i = 0; i < N && k < cnt; i += every) {
      const sd = (k % 2) ? 1 : -1, o = sd * (WALL + 1.2);
      v.set(P[i].x + R[i].x * o, 0, P[i].z + R[i].z * o);
      q.setFromAxisAngle(up, Math.atan2(-R[i].z * sd, R[i].x * sd)); m.compose(v, q, sc);
      pole.setMatrixAt(k, m); arm.setMatrixAt(k, m); head.setMatrixAt(k, m); k++;
    }
    pole.count = arm.count = head.count = k; scene.add(pole, arm, head);
  }
  // 빌딩: 창문 무늬(밤에는 불 켜짐), 크기에 맞춰 창 간격 유지
  {
    const win = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { c.fillStyle = '#5d6f85'; c.fillRect(x * 64 + 12, y * 64 + 14, 40, 34); c.fillStyle = '#8fa2b8'; c.fillRect(x * 64 + 12, y * 64 + 14, 40, 6); }
    }, true);
    const lit = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (Math.random() < 0.45) { c.fillStyle = Math.random() < 0.7 ? '#ffd88a' : '#cfe3ff'; c.fillRect(x * 64 + 12, y * 64 + 14, 40, 34); }
    }, true);
    const winMat = new THREE.MeshLambertMaterial({ map: win, vertexColors: true, emissive: '#ffffff', emissiveMap: lit, emissiveIntensity: 0 });
    scene.userData.winMat = winMat;
    const parts = [], col = new THREE.Color();
    const COLS = ['#d8d2c4', '#c3cbd6', '#e6dccb', '#b8c2c9', '#d9c2ae', '#cfd6cf', '#a9b4c2', '#e8e4dc'];
    const addB = (x, z, w, d, h, ry) => {
      const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, pos = g.attributes.position, nrm = g.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        const nx = nrm.getX(i), ny = nrm.getY(i);
        if (Math.abs(ny) > 0.5) { uv.setXY(i, 0.01, 0.99); continue; }
        const hor = Math.abs(nx) > 0.5 ? pos.getZ(i) : pos.getX(i);
        uv.setXY(i, (hor + 50) / 16, (pos.getY(i) + h / 2) / 14);
      }
      g.translate(0, h / 2, 0); g.rotateY(ry); g.translate(x, 0, z);
      col.set(COLS[Math.floor(Math.random() * COLS.length)]);
      const c = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) col.toArray(c, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g);
    };
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    const clear = (x, z) => { // 트랙과 떨어진 거리 (출발선 관중석 근처는 더 넓게)
      let best = Infinity, bi = 0;
      for (let i = 0; i < N; i += 3) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < best) { best = d; bi = i; } }
      return Math.sqrt(best) - ((bi < 90 || bi > N - 90) ? 16 : 0);
    };
    const LOT = 34, [pkx, pkz, pkr] = TRK.river ? widestSpot(WALL + 6) : [0, 0, -1];
    if (TRK.river) scene.userData.park = [pkx, pkz, pkr];
    for (let x = minX - 260; x < maxX + 260; x += LOT) for (let z = minZ - 260; z < maxZ + 260; z += LOT) {
      if (Math.random() < 0.12 || (TRK.river && (x < RIVER[1] + 24 || Math.hypot(x - pkx, z - pkz) < pkr + 14))) continue;
      const w = 14 + Math.random() * 16, d = 14 + Math.random() * 16, cx = x + (Math.random() - 0.5) * 4, cz = z + (Math.random() - 0.5) * 4;
      const rr = Math.hypot(w, d) / 2;
      if (clear(cx, cz) < WALL + 9 + rr) continue;
      const far = Math.hypot(cx - CX, cz - CZ);
      const h = 10 + Math.random() * (far < 300 ? 45 : 80) + (Math.random() < 0.12 ? 60 : 0);
      addB(cx, cz, w, d, h, 0);
    }
    const geo = mergeGeometries(parts, false); parts.forEach((g) => g.dispose());
    scene.add(new THREE.Mesh(geo, winMat));
    if (TRK.river) { // 강 건너 유리 빌딩 숲
      parts.length = 0; COLS.splice(0, COLS.length, '#9fc4de', '#86aecb', '#b9d6e6', '#7f9fc0', '#a8c9c8', '#c9d8e2');
      for (let z = CZ - 620; z < CZ + 620; z += 30) for (let r = 0; r < 3; r++) {
        if (Math.random() < 0.15) continue;
        const mid = Math.exp(-(((z - CZ) / 260) ** 2)), h = 30 + Math.random() * 50 + mid * (60 + Math.random() * 130), w = 16 + Math.random() * 9;
        addB(RIVER[0] - 26 - r * 34 + (Math.random() - 0.5) * 8, z + (Math.random() - 0.5) * 6, w, 15 + Math.random() * 9, h, 0);
        if (h > 120) addB(RIVER[0] - 26 - r * 34, z, w * 0.55, 9, h + 22, 0);
      }
      const far = new THREE.Mesh(mergeGeometries(parts, false), winMat); far.userData.noCast = true; scene.add(far); parts.forEach((g) => g.dispose());
    }
  }
}

// 강변 도심: 강물, 산책로, 사장교, 가운데 공원과 연못
if (TRK.river) {
  const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
  const wt = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#2f7391'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { const x = Math.random() * w, y = Math.random() * h, l = 6 + Math.random() * 20; c.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.2})`; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 2, x + l, y); c.stroke(); }
  }, true); wt.repeat.set(10, 130);
  const RW = RIVER[1] - RIVER[0], rx = (RIVER[0] + RIVER[1]) / 2, water = new THREE.Mesh(new THREE.PlaneGeometry(RW, 3600), new THREE.MeshStandardMaterial({ map: wt, roughness: 0.18, metalness: 0.25 }));
  water.rotation.x = -Math.PI / 2; water.position.set(rx, 0.06, CZ); water.receiveShadow = true; scene.add(water);
  TICK.push((dt) => { wt.offset.y = (wt.offset.y + dt * 0.03) % 1; });
  for (const [x, c] of [[RIVER[1], '#d9d2c4'], [RIVER[0], '#c3c9cf']]) { const b = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, 3600), lam(c)); b.position.set(x, 0.2, CZ); b.userData.noCast = true; scene.add(b); }
  const walk = new THREE.Mesh(new THREE.PlaneGeometry(RIVER[1] * -1 - WALL - 3, 700), lam('#cdbfa6')); walk.rotation.x = -Math.PI / 2; walk.position.set((RIVER[1] - WALL - 3) / 2, 0.022, CZ); walk.receiveShadow = true; scene.add(walk);
  { // 사장교: 하얀 주탑 두 개와 부챗살 케이블
    const g = new THREE.Group(), white = lam('#f3f5f7'), bz = -190, L = RW + 60, by = 13;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(L, 1.6, 13), lam('#b9c0c7')); deck.position.y = by; g.add(deck);
    const cab = [];
    for (const px of [-RW * 0.26, RW * 0.26]) {
      for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2, 92, 8).translate(0, 46, 0), white); leg.position.set(px, 0, s * 9); leg.rotation.x = -s * 0.085; g.add(leg); }
      const cross = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 9), white); cross.position.set(px, 66, 0); g.add(cross);
      for (const s of [-1, 1]) for (const d of [-1, 1]) for (let i = 1; i <= 9; i++) cab.push(px, 88 - i * 2.6, s * 1.6, px + d * i * (RW * 0.027), by + 0.8, s * 6);
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cab, 3)); g.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: '#f7fafc' })));
    for (let x = -L / 2 + 12; x < L / 2; x += 46) { const p = new THREE.Mesh(new THREE.BoxGeometry(3, by, 8), lam('#a9b1b9')); p.position.set(x, by / 2, 0); g.add(p); }
    g.position.set(rx - 4, 0, bz); scene.add(g);
  }
  { // 유람선
    const g = new THREE.Group(); for (const [w, h, d, y, c] of [[7, 2.4, 26, 1.2, '#f7f7f7'], [5.6, 2.2, 18, 3.4, '#dfeaf2'], [4.4, 1.6, 10, 5.2, '#f7f7f7'], [7.1, 0.5, 26.2, 1.4, '#d23b2e']]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(c)); b.position.y = y; g.add(b); }
    g.position.set(-120, 0, 200); g.userData.noCast = true; g.children.forEach((b) => { b.userData.noCast = true; }); scene.add(g); TICK.push((dt) => { g.position.z -= dt * 5; if (g.position.z < CZ - 420) g.position.z = CZ + 420; });
  }
  { // 공원: 잔디, 연못, 둥근 나무
    const [x0, z0, r] = scene.userData.park, grass = new THREE.Mesh(new THREE.CircleGeometry(r, 48), detail(lam('#6fae4a'), { amp: 0.5, bump: 0.4 })); grass.rotation.x = -Math.PI / 2; grass.position.set(x0, 0.03, z0); grass.receiveShadow = true; scene.add(grass);
    const pr = r * 0.34, path = new THREE.Mesh(new THREE.RingGeometry(pr + 1, pr + 4, 48), lam('#d8c9a8')), pond = new THREE.Mesh(new THREE.CircleGeometry(pr, 40), new THREE.MeshStandardMaterial({ color: '#3f8fae', roughness: 0.12, metalness: 0.3 }));
    for (const [o, y] of [[path, 0.05], [pond, 0.06]]) { o.rotation.x = -Math.PI / 2; o.position.set(x0, y, z0); o.receiveShadow = true; scene.add(o); }
    const n = 90, lf = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(3, 1).translate(0, 5.6, 0), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), n), tr = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.4, 3.4, 6).translate(0, 1.7, 0), lam('#6b4a2b'), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, d = pr + 7 + Math.sqrt(Math.random()) * (r - pr - 10), f = 0.7 + Math.random() * 0.7; v.set(x0 + Math.cos(a) * d, 0, z0 + Math.sin(a) * d); sc.set(f, f, f); m.compose(v, q, sc); lf.setMatrixAt(i, m); tr.setMatrixAt(i, m); lf.setColorAt(i, c.setHSL(Math.random() < 0.2 ? 0.94 : 0.25 + Math.random() * 0.08, 0.5, Math.random() < 0.2 ? 0.7 : 0.36)); }
    scene.add(lf, tr);
  }
}

// 고속 서킷: 언덕 위 풍력 발전기
if (TRK.wind) {
  const white = new THREE.MeshLambertMaterial({ color: '#f5f7f9' }), blades = [], blade = [];
  for (let i = 0; i < 3; i++) blade.push(new THREE.BoxGeometry(1.5, 26, 0.4).translate(0.4, 14, 0).rotateZ((i * Math.PI * 2) / 3));
  const bg = mergeGeometries(blade), spots = [];
  for (let t = 0; t < 900 && spots.length < 11; t++) {
    const a = Math.random() * 6.283, r = 180 + Math.random() * 480, x = CX + Math.cos(a) * r, z = CZ + Math.sin(a) * r, d = distToTrack(x, z, 8);
    if (d < 55 || d > 260 || spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 120)) continue; spots.push([x, z]);
    const g = new THREE.Group(), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.9, 58, 10).translate(0, 29, 0), white), hub = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 6), white), b = new THREE.Mesh(bg, white);
    hub.position.y = 58; b.position.set(0, 58, 3.6); b.rotation.z = Math.random() * 6; g.add(pole, hub, b); g.position.set(x, 0, z); g.rotation.y = 0.7 + Math.random() * 0.3; scene.add(g); blades.push(b);
  }
  TICK.push((dt) => { for (const b of blades) b.rotation.z -= dt * 1.1; });
}

// 야자수: 휘어진 줄기 + 잎 7장. put(x, z)로 하나씩 심는다
function makePalms(CN) {
  const trunkG = new THREE.CylinderGeometry(0.22, 0.34, 8, 6, 4); const tp = trunkG.attributes.position;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i) + 4; tp.setXYZ(i, tp.getX(i) + 0.05 * y * y * 0.12, y, tp.getZ(i)); }
  trunkG.computeVertexNormals();
  const leaves = [];
  for (let k = 0; k < 7; k++) { const l = new THREE.BoxGeometry(0.7, 0.06, 4.2); l.translate(0, 0, 2.1); l.rotateX(0.45); l.rotateY((k / 7) * Math.PI * 2); leaves.push(l); }
  const crownG = mergeGeometries(leaves); crownG.translate(0.05 * 64 * 0.12, 8, 0);
  const trunk = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: '#8a6a45' }), CN);
  const crown = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: '#3f8f3a' }), CN);
  trunk.count = crown.count = 0; scene.add(trunk, crown);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  let k = 0;
  return {
    put(x, z, s0 = 0.8 + Math.random() * 0.5) {
      if (k >= CN) return;
      sc.set(s0, s0, s0); e.set((Math.random() - 0.5) * 0.15, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.15); q.setFromEuler(e);
      v.set(x, 0, z); m.compose(v, q, sc); trunk.setMatrixAt(k, m); crown.setMatrixAt(k, m); k++; trunk.count = crown.count = k;
    },
  };
}

// 바다 트랙: 바다(물결 움직임), 모래사장, 파도 거품, 야자수, 등대, 요트, 하얀 별장, 부두
if (TRK.coast) {
  const Z0 = -3000, Z1 = 3000, ST = 10, line = [];
  for (let z = Z0; z <= Z1; z += ST) line.push([coastX(z), z]);
  const flat = (pts, y, mat) => { // [x, z] 다각형 → 바닥에 눕힌 면
    const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat); m.position.y = y; scene.add(m); return m;
  };
  // 바다
  const seaTex = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#2b86c4'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * w, y = Math.random() * h, l = 6 + Math.random() * 18;
      c.strokeStyle = `rgba(255,255,255,${0.08 + Math.random() * 0.22})`; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 2, x + l, y); c.stroke();
    }
    for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(10,40,90,${Math.random() * 0.12})`; c.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
  }, true);
  seaTex.repeat.set(0.04, 0.04);
  const seaMat = new THREE.MeshStandardMaterial({ map: seaTex, roughness: 0.22, metalness: 0.15 });
  flat([...line, [-3500, Z1], [-3500, Z0]], 0.05, seaMat);
  scene.userData.sea = seaTex;
  // 얕은 물 (바닷가 쪽 밝은 띠)
  flat([...line, ...line.slice().reverse().map(([x, z]) => [x - 14, z])], 0.06, new THREE.MeshLambertMaterial({ color: '#4fc0c8', transparent: true, opacity: 0.55 }));
  // 모래사장 + 파도 거품
  const sand = canvasTex(128, 128, (c, w, h) => noise(c, w, h, '#e9d6a5', 0.18, 2500), true); sand.repeat.set(0.08, 0.08);
  flat([...line, ...line.slice().reverse().map(([x, z]) => [x + 9, z])], 0.045, new THREE.MeshLambertMaterial({ map: sand }));
  flat([...line.map(([x, z]) => [x - 1.2, z]), ...line.slice().reverse().map(([x, z]) => [x + 1.5, z])], 0.07, new THREE.MeshBasicMaterial({ color: '#f4fbff', transparent: true, opacity: 0.8 }));
  // 야자수
  {
    const pal = makePalms(140); let k = 0, tries = 0;
    while (k < 140 && tries < 3000) {
      tries++;
      const z = -520 + Math.random() * 900, beach = Math.random() < 0.6;
      const x = beach ? coastX(z) + 4 + Math.random() * 4 : coastX(z) + 25 + Math.random() * 520;
      if (distToTrack(x, z, 4) < (beach ? 13 : 16)) continue;
      pal.put(x, z); k++;
    }
  }
  // 등대 (바위 곶 위, 밤에 불빛)
  {
    const g = new THREE.Group(), z = -470, x = coastX(z) - 40; g.position.set(x, 0, z);
    const rock = new THREE.Mesh(new THREE.ConeGeometry(26, 10, 7), new THREE.MeshLambertMaterial({ color: '#7d7f7a', flatShading: true })); rock.position.y = 3; g.add(rock);
    const stripes = canvasTex(32, 128, (c, w, h) => { for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? '#e8402a' : '#fafafa'; c.fillRect(0, (i * h) / 6, w, h / 6); } });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 22, 16), new THREE.MeshLambertMaterial({ map: stripes })); tower.position.y = 19; g.add(tower);
    const lampM = new THREE.MeshBasicMaterial({ color: '#fff2b0' });
    const room = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 2.6, 12), lampM); room.position.y = 31.3; g.add(room);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.8, 2.6, 12), new THREE.MeshLambertMaterial({ color: '#2b3646' })); cap.position.y = 33.9; g.add(cap);
    scene.add(g);
  }
  // 요트들
  {
    const hullM = new THREE.MeshLambertMaterial({ color: '#f7f7f7' }), sailCols = ['#ffffff', '#ffcc00', '#e8402a', '#1f8fff', '#ffffff'];
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group(), z = -700 + Math.random() * 1400, x = coastX(z) - 60 - Math.random() * 600;
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.7, 7, 10, 1, false, 0, Math.PI), hullM); hull.rotation.set(Math.PI / 2, 0, Math.PI / 2 + Math.PI / 2); hull.position.y = 0.6; g.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 9, 5), new THREE.MeshLambertMaterial({ color: '#555' })); mast.position.y = 5; g.add(mast);
      const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0, 8), new THREE.Vector2(3.6, 0)]);
      const sail = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshLambertMaterial({ color: sailCols[i % sailCols.length], side: THREE.DoubleSide }));
      sail.position.set(0, 1.2, 0.1); sail.rotation.y = Math.PI / 2; g.add(sail);
      g.position.set(x, 0, z); g.rotation.y = Math.random() * Math.PI * 2; scene.add(g);
    }
  }
  // 부두 (출발선 뒤쪽 바다로)
  {
    const z = 120, x0 = coastX(z) + 6, wood = new THREE.MeshLambertMaterial({ color: '#9b7650' });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(70, 0.4, 4), wood); deck.position.set(x0 - 35, 1.2, z); scene.add(deck);
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.4, 6), wood); p.position.set(x0 - 3 - i * 6, 0.4, z + s * 1.8); scene.add(p); }
  }
  // 언덕 쪽 하얀 별장 (주황 지붕)
  {
    const wallM = new THREE.MeshLambertMaterial({ color: '#f4f1ea' }), roofM = new THREE.MeshLambertMaterial({ color: '#c8643c' }), winM = new THREE.MeshLambertMaterial({ color: '#4d6f8f' });
    let n = 0;
    for (let t = 0; t < 400 && n < 30; t++) {
      const k = Math.floor(Math.random() * N), sd = Math.random() < 0.5 ? -1 : 1, o = sd * (HALF + 24 + Math.random() * 60);
      const x = P[k].x + R[k].x * o, z = P[k].z + R[k].z * o;
      if (x < coastX(z) + 30 || distToTrack(x, z, 4) < 20) continue;
      const w = 9 + Math.random() * 8, d = 8 + Math.random() * 6, h = 4 + Math.random() * 5, g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallM); b.position.y = h / 2; g.add(b);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) / 2 * 1.05, 3, 4), roofM); roof.rotation.y = Math.PI / 4; roof.scale.set(w / Math.hypot(w, d) * 1.41, 1, d / Math.hypot(w, d) * 1.41); roof.position.y = h + 1.5; g.add(roof);
      for (const s of [-1, 1]) { const wi = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, h * 0.35, 0.1), winM); wi.position.set(0, h * 0.55, s * (d / 2 + 0.03)); g.add(wi); }
      g.position.set(x, 0, z); g.rotation.y = headingOf(T[k]); scene.add(g); n++;
    }
  }
}

// 단풍 트랙: 붉고 노란 산, 연못과 정자, 떨어지는 낙엽
if (TRK.autumn) {
  { // 연못 + 정자 (트랙 안쪽에서 가장 넓은 빈 땅)
    let best = [CX, CZ], bd = 0;
    for (let t = 0; t < 500; t++) { const x = CX + (Math.random() - 0.5) * 560, z = CZ + (Math.random() - 0.5) * 560, d = distToTrack(x, z, 4); if (d > bd) { bd = d; best = [x, z]; } }
    const [px, pz] = best, pr = Math.max(12, Math.min(42, bd - 22));
    const water = new THREE.Mesh(new THREE.CircleGeometry(pr, 48), new THREE.MeshStandardMaterial({ color: '#3f7f95', roughness: 0.12, metalness: 0.25 }));
    water.rotation.x = -Math.PI / 2; water.position.set(px, 0.06, pz); scene.add(water);
    const rim = new THREE.Mesh(new THREE.RingGeometry(pr, pr + 1.6, 48), new THREE.MeshLambertMaterial({ color: '#9c968a' }));
    rim.rotation.x = -Math.PI / 2; rim.position.set(px, 0.07, pz); scene.add(rim);
    const g = new THREE.Group(); g.position.set(px + pr * 0.45, 0, pz);
    const stone = new THREE.MeshLambertMaterial({ color: '#b9b2a4' }), red = new THREE.MeshLambertMaterial({ color: '#9e2b20' }), roofM = new THREE.MeshLambertMaterial({ color: '#3a3f47', flatShading: true });
    const base = new THREE.Mesh(new THREE.BoxGeometry(11, 1, 11), stone); base.position.y = 0.5; g.add(base);
    for (const x of [-4.2, 4.2]) for (const z of [-4.2, 4.2]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 4.4, 8), red); p.position.set(x, 3.2, z); g.add(p); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.6, 9.4), new THREE.MeshLambertMaterial({ color: '#2f6f5a' })); beam.position.y = 5.5; g.add(beam);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.6, 3.6, 4), roofM); roof.rotation.y = Math.PI / 4; roof.position.y = 7.6; g.add(roof);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), red); knob.position.y = 9.5; g.add(knob);
    const walkL = pr * 0.55 - 4; // 정자에서 물가까지 나무 다리
    const walk = new THREE.Mesh(new THREE.BoxGeometry(walkL, 0.4, 2.4), new THREE.MeshLambertMaterial({ color: '#8a6a45' })); walk.position.set(px + pr * 0.45 + 5.5 + walkL / 2, 0.6, pz); scene.add(walk);
    const mm = new THREE.Matrix4(), vv = new THREE.Vector3(); // 연못 안에 난 나무는 치운다
    for (const im of scene.userData.trees || []) {
      for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, mm); vv.setFromMatrixPosition(mm); if (Math.hypot(vv.x - px, vv.z - pz) < pr + 5) { mm.makeTranslation(0, -200, 0); im.setMatrixAt(i, mm); } }
      im.instanceMatrix.needsUpdate = true;
    }
    scene.add(g);
  }
  { // 떨어지는 낙엽 (카메라 둘레)
    const LN = 280, BOX = 70, TOP = 14;
    const lm = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.3, 0.22), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), LN);
    const col = new THREE.Color(), cs = ['#d64218', '#e8801a', '#f2c21b', '#b8321c', '#e05a10'], L = [];
    for (let i = 0; i < LN; i++) { L.push({ x: (Math.random() - 0.5) * BOX, y: Math.random() * TOP, z: (Math.random() - 0.5) * BOX, a: Math.random() * 6, s: 1 + Math.random() * 3, vy: 0.7 + Math.random() * 0.9, ph: Math.random() * 6 }); lm.setColorAt(i, col.set(cs[i % cs.length])); }
    lm.frustumCulled = false; scene.add(lm);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    let t = 0;
    TICK.push((dt) => {
      t += dt; const cx = rig.position.x, cz = rig.position.z, H = BOX / 2;
      for (let i = 0; i < LN; i++) {
        const o = L[i]; o.y -= o.vy * dt; o.a += o.s * dt; if (o.y < 0.05) o.y += TOP;
        while (o.x - cx > H) o.x -= BOX; while (o.x - cx < -H) o.x += BOX;
        while (o.z - cz > H) o.z -= BOX; while (o.z - cz < -H) o.z += BOX;
        e.set(o.a, o.a * 0.6, o.ph); q.setFromEuler(e); v.set(o.x + Math.sin(t * 1.1 + o.ph) * 0.8, o.y, o.z);
        m4.compose(v, q, one); lm.setMatrixAt(i, m4);
      }
      lm.instanceMatrix.needsUpdate = true;
    });
  }
}

// 사막 트랙: 모래 언덕, 가운데 랜드마크 탑, 골인 쪽 마리나 + 빛나는 호텔 아치 + 야자수 + 금빛 가로등
if (TRK.desert) {
  const sandM = new THREE.MeshLambertMaterial({ color: '#e0bd84' });
  const QUAY = -38; // 이 x보다 서쪽(출발 직선 왼쪽)은 마리나 물
  const inMarina = (x, z) => x < QUAY + 4 && z > -340 && z < 270;
  // 유리 빌딩 재질 (밤엔 창에 불)
  const glassTex = canvasTex(128, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#a6d0ec'); gr.addColorStop(1, '#5a8fb8'); c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,.18)'; for (let x = 0; x < 4; x++) c.fillRect(x * 32, 0, 2, h);
    c.fillStyle = '#d9b45a'; for (let y = 0; y < 8; y++) c.fillRect(0, y * 32, w, 3);
  }, true);
  const glassLit = canvasTex(128, 256, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) if (Math.random() < 0.55) { c.fillStyle = Math.random() < 0.6 ? '#ffd88a' : '#d6e6ff'; c.fillRect(x * 32 + 3, y * 32 + 5, 27, 24); }
  }, true);
  const towerMat = new THREE.MeshStandardMaterial({ map: glassTex, roughness: 0.25, metalness: 0.45, emissive: '#ffffff', emissiveMap: glassLit, emissiveIntensity: 0 });
  scene.userData.winMat = towerMat;
  const gold = new THREE.MeshStandardMaterial({ color: '#d9a93a', roughness: 0.25, metalness: 0.85 });
  const tower = (x, z, w, d, h, ry = 0) => { // 창 크기가 일정하게 UV를 맞춘 상자 빌딩
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, pos = g.attributes.position, nrm = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(nrm.getY(i)) > 0.5) { uv.setXY(i, 0.01, 0.01); continue; }
      const hor = Math.abs(nrm.getX(i)) > 0.5 ? pos.getZ(i) : pos.getX(i);
      uv.setXY(i, (hor + 100) / 12, (pos.getY(i) + h / 2) / 24);
    }
    g.translate(0, h / 2, 0); g.rotateY(ry); g.translate(x, 0, z); return g;
  };
  { // 모래 언덕: 먼 큰 언덕 + 가까운 작은 언덕
    const parts = [];
    const dune = (x, z, w, h, d, rot) => { const g = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(w, h, d); g.rotateY(rot); g.translate(x, -0.2, z); parts.push(g); };
    let n = 0;
    for (let t = 0; t < 900 && n < 70; t++) {
      const x = CX + (Math.random() - 0.5) * 1300, z = CZ + (Math.random() - 0.5) * 1300, w = 18 + Math.random() * 45;
      if (x < 40 || distToTrack(x, z, 6) < w + 22) continue;
      dune(x, z, w, 3 + Math.random() * 9, w * (0.35 + Math.random() * 0.3), Math.random() * 3); n++;
    }
    scene.add(new THREE.Mesh(mergeGeometries(parts), sandM));
  }
  { // 바위 + 마른 풀
    const RN = 160, rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#a8784a', flatShading: true }), RN);
    const bush = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.8, 0), new THREE.MeshLambertMaterial({ color: '#8f8a4a', flatShading: true }), RN);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    let k = 0;
    for (let t = 0; t < 3000 && k < RN; t++) {
      const x = CX + (Math.random() - 0.5) * 1000, z = CZ + (Math.random() - 0.5) * 1000;
      if (x < 30 || distToTrack(x, z, 6) < 16) continue;
      const sc = 0.6 + Math.random() * 2.4; e.set(Math.random(), Math.random() * 6, Math.random()); q.setFromEuler(e);
      s.set(sc, sc * 0.7, sc); v.set(x, sc * 0.25, z); m.compose(v, q, s); rock.setMatrixAt(k, m);
      v.set(x + 3 + Math.random() * 4, 0.3, z + Math.random() * 4); s.set(1, 0.6, 1); m.compose(v, q, s); bush.setMatrixAt(k, m); k++;
    }
    rock.count = bush.count = k; scene.add(rock, bush);
  }
  { // 마리나: 물, 부두 벽, 산책로, 요트, 건너편 고층 빌딩
    const water = new THREE.Mesh(new THREE.PlaneGeometry(700, 640), new THREE.MeshStandardMaterial({ color: '#1f7fa8', roughness: 0.12, metalness: 0.3 }));
    water.rotation.x = -Math.PI / 2; water.position.set(QUAY - 350, 0.05, -35); scene.add(water);
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(-(QUAY) - (HALF + CURB + 3), 610), new THREE.MeshLambertMaterial({ color: '#efe2c6' }));
    walk.rotation.x = -Math.PI / 2; walk.position.set((QUAY - (HALF + CURB + 3)) / 2, 0.025, -35); scene.add(walk);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 610), new THREE.MeshLambertMaterial({ color: '#d8cfbd' })); edge.position.set(QUAY, 0.3, -35); scene.add(edge);
    const hullM = new THREE.MeshStandardMaterial({ color: '#f7f7f7', roughness: 0.3 }), winM = new THREE.MeshStandardMaterial({ color: '#1d2a38', roughness: 0.15, metalness: 0.5 });
    const deckM = new THREE.MeshLambertMaterial({ color: '#c9a77a' });
    for (let z = -310; z < 250; z += 26) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(26, 0.4, 2), deckM); pier.position.set(QUAY - 13, 0.5, z + 13); scene.add(pier);
      for (const dz of [5, 20]) {
        if (Math.random() < 0.2) continue;
        const L = 14 + Math.random() * 14, g = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.CylinderGeometry(L / 2, L / 2, 3.2, 3, 1), hullM); hull.scale.set(1, 1, 0.22); hull.rotation.y = Math.PI / 2; hull.position.y = 1; g.add(hull);
        const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.45, 1.6, 2.8), hullM); cab.position.set(L * 0.05, 3.2, 0); g.add(cab);
        const gl = new THREE.Mesh(new THREE.BoxGeometry(L * 0.4, 0.6, 2.9), winM); gl.position.set(L * 0.05, 3.3, 0); g.add(gl);
        if (L > 22) { const top = new THREE.Mesh(new THREE.BoxGeometry(L * 0.25, 1.2, 2.4), hullM); top.position.set(-L * 0.02, 4.6, 0); g.add(top); }
        g.position.set(QUAY - 4 - L / 2, 0, z + dz); scene.add(g);
      }
    }
    const parts = [];
    for (let z = -420; z < 380; z += 46) for (const x0 of [-420, -500]) {
      if (Math.random() < 0.25) continue;
      const w = 22 + Math.random() * 18, h = 50 + Math.random() * 120;
      parts.push(tower(x0 + (Math.random() - 0.5) * 20, z + (Math.random() - 0.5) * 10, w, w * (0.7 + Math.random() * 0.4), h));
    }
    scene.add(new THREE.Mesh(mergeGeometries(parts), towerMat));
  }
  const iAt = (zw) => { let bi = 0, bd = Infinity; for (let i = 0; i < N / 3; i++) { const d = Math.abs(P[i].z - zw) + Math.abs(P[i].x) * 0.2; if (d < bd) { bd = d; bi = i; } } return bi; };
  const HZ = -165; // 호텔 아치 위치 (출발 직선 가운데)
  { // 빛나는 호텔: 길 양쪽 건물 + 길 위 다리 + 색이 흐르는 격자 아치
    const i = iAt(HZ), g = new THREE.Group(); g.position.set(P[i].x, 0, P[i].z); g.rotation.y = headingOf(T[i]);
    const parts = [];
    for (const s of [-1, 1]) parts.push(tower(s * 30, 0, 26, 40, 26));
    const geo = mergeGeometries(parts); g.add(new THREE.Mesh(geo, towerMat));
    const white = new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4 });
    const br = new THREE.Mesh(new THREE.BoxGeometry(70, 4, 14), white); br.position.y = 21; g.add(br);
    const brGl = new THREE.Mesh(new THREE.BoxGeometry(70.2, 1.6, 14.2), new THREE.MeshStandardMaterial({ color: '#1d2a38', roughness: 0.1, metalness: 0.6 })); brGl.position.y = 21; g.add(brGl);
    const latt = canvasTex(128, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 7;
      c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w / 2, 0); c.lineTo(w, h / 2); c.lineTo(w / 2, h); c.closePath(); c.stroke();
    }, true);
    const vm = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { map: { value: latt }, t: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float t; varying vec2 vUv; vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0); }'
        + ' void main(){ float a = texture2D(map, vUv*vec2(16.0,9.0)).a; vec3 c = mix(vec3(1.0), hue(fract(vUv.x*0.7+vUv.y*0.4-t*0.07)), 0.8); gl_FragColor = vec4(c, 0.12 + a*0.88); }',
    });
    const vault = new THREE.CylinderGeometry(1, 1, 1, 56, 1, true, Math.PI / 2, Math.PI);
    vault.rotateX(Math.PI / 2); vault.scale(52, 36, 64);
    const v = new THREE.Mesh(vault, vm); v.renderOrder = 2; g.add(v);
    TICK.push((dt) => { vm.uniforms.t.value += dt; });
    scene.add(g);
  }
  { // 출발 직선: 야자수 줄 + 금빛 가로등 + 깃발
    const pal = makePalms(150);
    const lampN = 40, pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 9, 6), gold, lampN);
    const lamp = new THREE.InstancedMesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffe4a0' }), lampN);
    const m = new THREE.Matrix4(); let k = 0;
    for (let i = N - 220; i < N + Math.floor(N * 0.13); i += 9) {
      const j = i % N; const zz = P[j].z; if (Math.abs(zz) < 34 || Math.abs(zz - HZ) < 40) continue;
      for (const s of [-1, 1]) {
        const o = s * (HALF + CURB + 7), x = P[j].x + R[j].x * o, z = P[j].z + R[j].z * o;
        if ((i / 9) % 2 < 1) pal.put(x, z, 1.1 + Math.random() * 0.3);
        else if (k < lampN) { m.makeTranslation(x, 4.5, z); pole.setMatrixAt(k, m); m.makeTranslation(x, 9.2, z); lamp.setMatrixAt(k, m); k++; }
      }
    }
    pole.count = lamp.count = k; scene.add(pole, lamp);
    for (let t = 0; t < 600; t++) { // 산책로와 사막 곳곳 야자수
      const x = t < 300 ? QUAY + 4 + Math.random() * 8 : CX + (Math.random() - 0.5) * 900, z = t < 300 ? -320 + Math.random() * 580 : CZ + (Math.random() - 0.5) * 900;
      if (distToTrack(x, z, 4) < 14 || (t >= 300 && (x < 40 || Math.random() < 0.7))) continue;
      pal.put(x, z);
    }
  }
  { // 가운데 랜드마크: 비틀린 유리 탑 + 금빛 왕관
    let best = [CX, CZ], bd = 0;
    for (let t = 0; t < 600; t++) { const x = CX + (Math.random() - 0.5) * 500, z = CZ + (Math.random() - 0.5) * 500; if (x < 60) continue; const d = distToTrack(x, z, 4); if (d > bd) { bd = d; best = [x, z]; } }
    const [tx, tz] = best, g = new THREE.Group(); g.position.set(tx, 0, tz);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(Math.min(34, bd - 10), 40), new THREE.MeshLambertMaterial({ color: '#efe2c6' }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.04; g.add(plaza);
    const parts = [], FL = 30, FH = 5.2;
    for (let f = 0; f < FL; f++) {
      const s = 1 - (f / FL) * 0.45, w = 20 * s;
      const b = tower(0, 0, w, w, FH - 0.4); b.translate(0, f * FH, 0); b.rotateY(f * 0.055); parts.push(b);
    }
    g.add(new THREE.Mesh(mergeGeometries(parts), towerMat));
    const ringG = []; for (let f = 0; f < FL; f += 3) { const s = 1 - (f / FL) * 0.45, r = new THREE.BoxGeometry(20 * s + 0.6, 0.5, 20 * s + 0.6); r.rotateY(f * 0.055); r.translate(0, f * FH + FH - 0.2, 0); ringG.push(r); }
    g.add(new THREE.Mesh(mergeGeometries(ringG), gold));
    const topY = FL * FH;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(4, 6.5, 10, 8, 1, true), gold); crown.position.y = topY + 5; g.add(crown);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.6, 34, 8), gold); spire.position.y = topY + 27; g.add(spire);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff5a4a' })); beacon.position.y = topY + 44; g.add(beacon);
    scene.add(g);
  }
}

// 새 트랙들이 같이 쓰는 도우미
function widestSpot(margin = 0) { // 트랙 안쪽에서 길과 가장 먼 빈 땅
  let b = [CX, CZ], bd = 0;
  for (let gx = -14; gx <= 14; gx++) for (let gz = -14; gz <= 14; gz++) {
    const x = CX + gx * 14, z = CZ + gz * 14, d = distToTrack(x, z, 6);
    if (d > bd) { bd = d; b = [x, z]; }
  }
  return [b[0], b[1], bd - margin];
}
function clearTrees(x, z, r) {
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const im of scene.userData.trees || []) for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m); v.setFromMatrixPosition(m);
    if (Math.hypot(v.x - x, v.z - z) < r) { m.makeScale(0, 0, 0); im.setMatrixAt(i, m); }
  }
}
// 카메라 둘레에 떠다니는 알갱이 (눈, 불티). 세상에 고정되어 달리면 스쳐 지나간다
function drift({ n, box, top, size, color, opacity, vy, sway, add }) {
  const pos = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * box; pos[i * 3 + 1] = Math.random() * top; pos[i * 3 + 2] = (Math.random() - 0.5) * box; ph[i] = Math.random() * 6.28; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dot = canvasTex(32, 32, (c) => { const gr = c.createRadialGradient(16, 16, 1, 16, 16, 15); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 32, 32); });
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: dot, color, size, transparent: true, opacity, depthWrite: false, fog: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  pts.frustumCulled = false; scene.add(pts);
  let t = 0; const H = box / 2;
  TICK.push((dt) => {
    t += dt; const cx = rig.position.x, cz = rig.position.z, k = g.drawRange.count === Infinity ? n : Math.min(n, g.drawRange.count);
    for (let i = 0; i < k; i++) {
      const o = i * 3; let x = pos[o] + Math.sin(t * 0.9 + ph[i]) * sway * dt, y = pos[o + 1] + vy * (0.7 + (i % 7) * 0.1) * dt, z = pos[o + 2] + Math.cos(t * 0.7 + ph[i]) * sway * dt;
      if (y < 0) y += top; else if (y > top) y -= top;
      while (x - cx > H) x -= box; while (x - cx < -H) x += box;
      while (z - cz > H) z -= box; while (z - cz < -H) z += box;
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    }
    g.attributes.position.needsUpdate = true;
  });
  return pts;
}

// 설원 트랙: 눈 쌓인 나무와 산, 통나무 마을, 얼음 호수, 케이블카, 큰 눈사람, 내리는 눈, 밤에는 오로라
if (TRK.snow) {
  const snowM = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const [vx, vz] = widestSpot();
  const roofG = (w, d, h) => { // 박공지붕
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
  };
  { // 통나무 마을
    const wood = new THREE.MeshLambertMaterial({ color: '#8a5a34' }), winM = new THREE.MeshLambertMaterial({ color: '#ffd88a', emissive: '#ffb347', emissiveIntensity: 0 });
    scene.userData.winMat = winM; clearTrees(vx, vz, 78);
    const W = [], R_ = [], G = [];
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4, r = 16 + i * 4.2, w = 9 + (i % 3) * 2, d = 11 + (i % 4) * 2, h = 4.5 + (i % 2) * 2, ry = a + 0.4;
      const put = (g, list) => { g.rotateY(ry); g.translate(vx + Math.cos(a) * r, 0, vz + Math.sin(a) * r); list.push(g); };
      put(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), W);
      put(roofG(w + 2.4, d + 2, w * 0.62).translate(0, h - 0.2, 0), R_);
      put(new THREE.BoxGeometry(1.1, 4, 1.1).translate(w * 0.25, h + w * 0.42, d * 0.2), W);
      for (const s of [-1, 1]) { put(new THREE.BoxGeometry(w * 0.55, h * 0.36, 0.1).translate(0, h * 0.55, s * (d / 2 + 0.04)), G); put(new THREE.BoxGeometry(0.1, h * 0.36, d * 0.5).translate(s * (w / 2 + 0.04), h * 0.55, 0), G); }
    }
    scene.add(new THREE.Mesh(mergeGeometries(W), wood), new THREE.Mesh(mergeGeometries(R_), snowM), new THREE.Mesh(mergeGeometries(G), winM));
  }
  { // 얼음 호수 + 스케이트 타는 사람들
    let lx = vx, lz = vz, bs = -1;
    for (let a = 0; a < 6.28; a += 0.2) { const x = vx + Math.cos(a) * 112, z = vz + Math.sin(a) * 112, d = distToTrack(x, z, 6); if (d > bs) { bs = d; lx = x; lz = z; } }
    const r = Math.max(14, Math.min(34, bs - 18)); clearTrees(lx, lz, r + 6);
    const ice = canvasTex(256, 256, (c, w, h) => { noise(c, w, h, '#bfe3f2', 0.12, 1500); c.strokeStyle = 'rgba(255,255,255,.7)'; for (let i = 0; i < 40; i++) { c.lineWidth = 0.6 + Math.random(); c.beginPath(); c.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 90, Math.random() * 6, Math.random() * 6 + 1); c.stroke(); } });
    const lake = new THREE.Mesh(new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: ice, roughness: 0.12, metalness: 0.1 })); lake.position.set(lx, 0.07, lz); scene.add(lake);
    const bank = new THREE.Mesh(new THREE.TorusGeometry(r + 0.6, 1.1, 6, 40).rotateX(Math.PI / 2).scale(1, 0.6, 1), snowM); bank.position.set(lx, 0, lz); scene.add(bank);
    const SN = 12, body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.42, 1, 3, 8), new THREE.MeshLambertMaterial({ color: '#fff' }), SN), head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshLambertMaterial({ color: '#f1c7a0' }), SN);
    const col = new THREE.Color(), m = new THREE.Matrix4(); for (let i = 0; i < SN; i++) body.setColorAt(i, col.set(CAR_COL2[i % CAR_COL2.length]));
    body.frustumCulled = head.frustumCulled = false; scene.add(body, head);
    let t = 0; TICK.push((dt) => { t += dt; for (let i = 0; i < SN; i++) { const q = r * (0.3 + 0.55 * ((i * 0.37) % 1)), a = t * (0.25 + (i % 4) * 0.07) * (i % 5 ? 1 : -1) + i, x = lx + Math.cos(a) * q, z = lz + Math.sin(a) * q; m.makeTranslation(x, 1.05, z); body.setMatrixAt(i, m); m.makeTranslation(x, 2.15, z); head.setMatrixAt(i, m); } body.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = true; });
  }
  { // 케이블카: 마을 → 길 위를 지나 → 눈 언덕 꼭대기
    let bx = 0, bz = 0, bs = -1; const D = 470;
    for (let a = 0; a < 6.28; a += 0.1) { const x = vx + Math.cos(a) * D, z = vz + Math.sin(a) * D, d = distToTrack(x, z, 6); if (d > bs) { bs = d; bx = x; bz = z; } }
    const topY = 92, hr = Math.min(150, bs - 32), hill = new THREE.Mesh(new THREE.ConeGeometry(hr, topY, 14, 1), new THREE.MeshLambertMaterial({ color: '#f4f8fc', flatShading: true })); hill.position.set(bx, topY / 2 - 1, bz); scene.add(hill); clearTrees(bx, bz, hr);
    const A = new THREE.Vector3(vx, 12, vz), B = new THREE.Vector3(bx, topY + 9, bz), dir = B.clone().sub(A), len = dir.length(), side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(2.6);
    const steel = new THREE.MeshLambertMaterial({ color: '#4d5a68' }), yaw = Math.atan2(dir.x, dir.z);
    for (const s of [-1, 1]) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([A.clone().addScaledVector(side, s), B.clone().addScaledVector(side, s)]), new THREE.LineBasicMaterial({ color: '#26303a' })));
    for (const f of [0, 0.18, 0.34, 0.5, 0.66, 0.82, 1]) {
      const p = A.clone().addScaledVector(dir, f); if (f > 0 && f < 1 && distToTrack(p.x, p.z, 4) < 17) continue;
      const gy = f > 0.5 ? Math.max(0, topY * (1 - Math.hypot(p.x - bx, p.z - bz) / hr)) : 0, h = p.y - gy;
      const po = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.8, h, 8), steel); po.position.set(p.x, gy + h / 2, p.z); const arm = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.5, 0.7), steel); arm.position.copy(p); arm.rotation.y = yaw; scene.add(po, arm);
    }
    const GN = 14, cab = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 2.3, 2.6).translate(0, -3, 0), new THREE.MeshLambertMaterial({ color: '#fff' }), GN), glass = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3, 0.95, 2.7).translate(0, -2.7, 0), new THREE.MeshStandardMaterial({ color: '#1d2a38', roughness: 0.2 }), GN), rod = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.07, 1.9, 5).translate(0, -0.95, 0), steel, GN);
    const col = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < GN; i++) cab.setColorAt(i, col.set(['#e8402a', '#ffcc00', '#1f8fff'][i % 3]));
    for (const im of [cab, glass, rod]) { im.frustumCulled = false; scene.add(im); }
    let t = 0; TICK.push((dt) => { t = (t + (dt * 7) / len) % 2; for (let i = 0; i < GN; i++) { const u = (t + (i * 2) / GN) % 2, up = u < 1; v.copy(A).addScaledVector(dir, up ? u : 2 - u).addScaledVector(side, up ? 1 : -1); m.compose(v, q, one); cab.setMatrixAt(i, m); glass.setMatrixAt(i, m); rod.setMatrixAt(i, m); } for (const im of [cab, glass, rod]) im.instanceMatrix.needsUpdate = true; });
  }
  { // 큰 눈사람 (출발 직선 오른쪽)
    let i = 0; while (P[i].z > -95) i++;
    const g = new THREE.Group(), o = 27; g.position.set(P[i].x + R[i].x * o, 0, P[i].z + R[i].z * o); g.rotation.y = Math.atan2(-R[i].x - T[i].x * 1.2, -R[i].z - T[i].z * 1.2); clearTrees(g.position.x, g.position.z, 13);
    const add = (geo, c, x, y, z) => { const me_ = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: c })); me_.position.set(x, y, z); g.add(me_); return me_; };
    add(new THREE.SphereGeometry(5.4, 24, 16), '#ffffff', 0, 4.4, 0); add(new THREE.SphereGeometry(3.9, 24, 16), '#ffffff', 0, 11.4, 0); add(new THREE.SphereGeometry(2.8, 24, 16), '#ffffff', 0, 16.8, 0);
    add(new THREE.ConeGeometry(0.5, 3, 10).rotateX(Math.PI / 2), '#ff8a1f', 0, 16.7, 3.9);
    for (const s of [-1, 1]) { add(new THREE.SphereGeometry(0.36, 10, 8), '#1b1f26', s * 1, 17.6, 2.5); const ar = add(new THREE.CylinderGeometry(0.16, 0.24, 7, 6), '#6b4a2b', s * 5.8, 13, 0); ar.rotation.z = -s * 1.05; }
    for (const y of [9.8, 11.4, 13]) add(new THREE.SphereGeometry(0.34, 8, 6), '#1b1f26', 0, y, Math.sqrt(Math.max(0, 15.2 - (y - 11.4) ** 2)) + 0.05);
    add(new THREE.TorusGeometry(2.7, 0.65, 8, 24).rotateX(Math.PI / 2), '#e8402a', 0, 14.5, 0); add(new THREE.BoxGeometry(1.2, 4.6, 0.5), '#e8402a', 1.7, 12.2, 3.6);
    add(new THREE.CylinderGeometry(3, 3, 0.4, 20), '#1b1f26', 0, 19, 0); add(new THREE.CylinderGeometry(1.9, 2.1, 3, 20), '#1b1f26', 0, 20.6, 0); add(new THREE.CylinderGeometry(2.13, 2.13, 0.6, 20), '#e8402a', 0, 19.6, 0);
    scene.add(g);
  }
  // 늘 조금씩 내리는 눈 (함박눈 날씨에는 훨씬 많이)
  const fl = drift({ n: 2600, box: 90, top: 26, size: 0.2, color: '#ffffff', opacity: 0.95, vy: -2.6, sway: 1.6 }); fl.geometry.setDrawRange(0, 420); scene.userData.flakes = fl;
  { // 오로라 (밤에만)
    const g = new THREE.PlaneGeometry(1700, 300, 90, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 0.008) * 90 + Math.sin(p.getX(i) * 0.021) * 30);
    const mt = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float t; varying vec2 vUv; void main(){ float x=vUv.x*40.0; float r=0.55+0.25*sin(x*1.3+t*0.6)+0.2*sin(x*3.1-t*0.9); float a=pow(1.0-vUv.y,1.6)*smoothstep(0.0,0.12,vUv.y)*r*smoothstep(0.0,0.15,vUv.x)*smoothstep(1.0,0.85,vUv.x); vec3 c=mix(vec3(0.15,1.0,0.55),vec3(0.55,0.3,1.0),vUv.y+0.15*sin(x*0.4+t*0.3)); gl_FragColor=vec4(c,a*0.75); }' });
    const au = new THREE.Mesh(g, mt); au.position.set(CX, 480, CZ - 1050); au.visible = false; au.frustumCulled = false; scene.add(au); scene.userData.aurora = au; TICK.push((dt) => { mt.uniforms.t.value += dt; });
  }
}

// 화산 트랙: 가운데 큰 화산(흘러내리는 용암·연기), 용암 강, 검은 바위 기둥, 출발 직선 횃불, 떠오르는 불티
if (TRK.volcano) {
  const lavaTex = canvasTex(256, 256, (c, w, h) => { // 식어 가는 검은 껍질 사이로 비치는 용암
    c.fillStyle = '#ff6a10'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { const x = Math.random() * w, y = Math.random() * h, r = 8 + Math.random() * 22; for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { const g = c.createRadialGradient(x + dx, y + dy, 1, x + dx, y + dy, r); g.addColorStop(0, i % 3 ? 'rgba(255,214,70,.75)' : 'rgba(190,30,5,.8)'); g.addColorStop(1, 'rgba(255,120,20,0)'); c.fillStyle = g; c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2); } }
    for (let i = 0; i < 46; i++) { const x = Math.random() * w, y = Math.random() * h, r = 4 + Math.random() * 13, n = 6 + Math.floor(Math.random() * 3), rs = Array.from({ length: n }, () => r * (0.6 + Math.random() * 0.6)); c.fillStyle = `rgba(52,22,16,${0.55 + Math.random() * 0.35})`; for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { c.beginPath(); rs.forEach((q, k) => c.lineTo(x + dx + Math.cos((k / n) * 6.283) * q, y + dy + Math.sin((k / n) * 6.283) * q)); c.fill(); } }
  }, true);
  const lavaM = new THREE.MeshBasicMaterial({ map: lavaTex, side: THREE.DoubleSide }), rockM = new THREE.MeshLambertMaterial({ color: '#4a4241', flatShading: true });
  TICK.push((dt) => { lavaTex.offset.y = (lavaTex.offset.y - dt * 0.05 + 1) % 1; });
  const [vx, vz, vd] = widestSpot(), VR = Math.min(135, vd - 48), VH_ = VR * 1.02, CR = VR * 0.2;
  // 화산 겉면: 위로 갈수록 가팔라지고 세로로 골이 파임. f: 0 바닥 → 1 꼭대기
  const surf = (a, f, out = 0) => {
    const r = CR + (VR - CR) * Math.pow(1 - f, 1.55), n = (Math.sin(a * 9 + f * 2) * 0.05 + Math.sin(a * 17 - f * 5) * 0.03) * (1 - f * 0.4), q = r * (1 + n) + out;
    return [vx + Math.cos(a) * q, f * VH_ + (f > 0.95 ? Math.sin(a * 5) * 2.4 : 0) + out * 0.6, vz + Math.sin(a) * q];
  };
  {
    const A = 96, F = 16, pos = [], col = [], idx = [], c0 = new THREE.Color(), lo = new THREE.Color('#4b403d'), hi = new THREE.Color('#6d3a2c');
    for (let j = 0; j <= F + 2; j++) for (let i = 0; i <= A; i++) {
      const a = (i / A) * Math.PI * 2; let p;
      if (j <= F) p = surf(a, j / F); else { const q = CR * (j === F + 1 ? 0.8 : 0.62); p = [vx + Math.cos(a) * q, VH_ - (j - F) * 7, vz + Math.sin(a) * q]; }
      pos.push(...p); c0.copy(lo).lerp(hi, Math.min(1, Math.pow(j / F, 1.5))).multiplyScalar(0.85 + 0.3 * Math.abs(Math.sin(i * 1.7 + j * 2.3))); col.push(c0.r, c0.g, c0.b);
    }
    const Q = A + 1; for (let j = 0; j < F + 2; j++) for (let i = 0; i < A; i++) { const o = j * Q + i; idx.push(o, o + Q, o + 1, o + 1, o + Q, o + Q + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true })));
    const pool = new THREE.Mesh(new THREE.CircleGeometry(CR * 0.66, 28).rotateX(-Math.PI / 2), lavaM); pool.position.set(vx, VH_ - 11, vz); scene.add(pool);
  }
  const strip = (pts, vLen) => { // [왼쪽점, 오른쪽점] 목록 → 용암 띠
    const pos = [], uv = [], idx = []; let v = 0;
    pts.forEach(([l, r], i) => { if (i) v += Math.hypot(l[0] - pts[i - 1][0][0], l[1] - pts[i - 1][0][1], l[2] - pts[i - 1][0][2]) / vLen; pos.push(...l, ...r); uv.push(0, v, Math.max(0.3, Math.hypot(l[0] - r[0], l[2] - r[2]) / vLen), v); if (i) { const o = i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); scene.add(new THREE.Mesh(g, lavaM));
  };
  const FA = [0.3, 1.35, 2.5, 3.5, 4.4, 5.5];
  for (const a0 of FA) { // 비탈을 타고 흐르는 용암
    const pts = []; for (let k = 0; k <= 44; k++) { const f = 1 - k / 44, a = a0 + Math.sin(k * 0.24 + a0 * 3) * 0.07, w = (2 + (k / 44) * 5) / (CR + (VR - CR) * Math.pow(1 - f, 1.55)) / 1.6; pts.push([surf(a - w, f, 1.5), surf(a + w, f, 1.5)]); }
    strip(pts, 26);
  }
  { // 화산 둘레 용암 띠
    const pts = []; for (let k = 0; k <= 96; k++) { const a = (k / 96) * Math.PI * 2, i = VR * 0.97, o = VR + 9 + Math.sin(a * 7) * 2.5; pts.push([[vx + Math.cos(a) * i, 0.09, vz + Math.sin(a) * i], [vx + Math.cos(a) * o, 0.09, vz + Math.sin(a) * o]]); } strip(pts, 26);
  }
  const banks = [];
  for (const a0 of [1.35, 3.5, 5.5]) { // 용암 강: 둘레 띠에서 바깥으로. 길과 만나는 곳은 돌로 막고 건너편에서 다시 흐름
    let pts = []; const flush = () => { if (pts.length > 3) strip(pts, 26); pts = []; };
    for (let d = VR + 5; d < 760; d += 7) {
      const a = a0 + Math.sin(d * 0.012 + a0) * 0.16, x = vx + Math.cos(a) * d, z = vz + Math.sin(a) * d, w = 5 + Math.sin(d * 0.05) * 1.3;
      if (distToTrack(x, z, 3) < HALF + CURB + 9 || Math.hypot(x - P[0].x, z - P[0].z) < 62) { flush(); continue; }
      const nx = -Math.sin(a), nz = Math.cos(a); pts.push([[x - nx * w, 0.08, z - nz * w], [x + nx * w, 0.08, z + nz * w]]); banks.push([x - nx * (w + 0.8), z - nz * (w + 0.8)], [x + nx * (w + 0.8), z + nz * (w + 0.8)]);
      const e = distToTrack(x, z, 3); if (e < HALF + CURB + 15) for (let j = -2; j <= 2; j++) { const b = Math.atan2(z - vz, x - vx); banks.push([x + Math.cos(b) * 3 * (pts.length > 3 ? 1 : -1) - Math.sin(b) * j * 2.4, z + Math.sin(b) * 3 * (pts.length > 3 ? 1 : -1) + Math.cos(b) * j * 2.4]); }
    }
    flush();
  }
  { // 길가 용암 웅덩이
    const cg = [], ok = [];
    for (let t = 0; t < 3000 && ok.length < 16; t++) {
      const i = Math.floor(Math.random() * N), sd = Math.random() < 0.5 ? -1 : 1, r = 6 + Math.random() * 7, o = HALF + CURB + 7 + r, x = P[i].x + R[i].x * sd * o, z = P[i].z + R[i].z * sd * o;
      if (distToTrack(x, z, 3) < o - 1.5 || Math.hypot(x - vx, z - vz) < VR + 26 || Math.hypot(x - P[0].x, z - P[0].z) < 110 || ok.some(([a, b]) => Math.hypot(a - x, b - z) < 75) || banks.some(([a, b]) => Math.hypot(a - x, b - z) < r + 6)) continue;
      ok.push([x, z]); const g = new THREE.CircleGeometry(r, 22).rotateX(-Math.PI / 2), u = g.attributes.uv; for (let k = 0; k < u.count; k++) u.setXY(k, u.getX(k) * r / 13, u.getY(k) * r / 13);
      cg.push(g.translate(x, 0.085, z)); for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.283; banks.push([x + Math.cos(a) * (r + 0.4), z + Math.sin(a) * (r + 0.4)]); }
    }
    if (cg.length) scene.add(new THREE.Mesh(mergeGeometries(cg), lavaM));
  }
  { // 강가 돌 + 흩어진 바위 + 육각 바위 기둥 무리
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    const list = banks.filter(([x, z]) => distToTrack(x, z, 4) > HALF + CURB + 4).map(([x, z]) => [x, z, 1 + Math.random() * 1.1]);
    for (let t = 0; t < 2500 && list.length < 900; t++) { const x = CX + (Math.random() - 0.5) * 1100, z = CZ + (Math.random() - 0.5) * 1100; if (distToTrack(x, z, 6) < 17 || Math.hypot(x - vx, z - vz) < VR + 12) continue; list.push([x, z, 0.6 + Math.random() * 2.4]); }
    const rk = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rockM, list.length);
    list.forEach(([x, z, r], i) => { e.set(Math.random() * 3, Math.random() * 6, 0); q.setFromEuler(e); v.set(x, r * 0.3, z); s.set(r, r * 0.75, r); m.compose(v, q, s); rk.setMatrixAt(i, m); }); scene.add(rk);
    const CN = 900, cl = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.5, 1.5, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), CN), col = new THREE.Color(); let k = 0;
    for (let t = 0; t < 3000 && k < CN; t++) {
      const x = CX + (Math.random() - 0.5) * 1000, z = CZ + (Math.random() - 0.5) * 1000, d = distToTrack(x, z, 6); if (d < 26 || d > (t % 3 ? 75 : 200) || Math.hypot(x - vx, z - vz) < VR + 30) continue;
      const top = 7 + Math.random() * 20; q.identity();
      for (let i = -2; i <= 2 && k < CN; i++) for (let j = -2; j <= 2 && k < CN; j++) { const r = Math.hypot(i + j * 0.5, j * 0.87); if (r > 2.1) continue; v.set(x + (i + j * 0.5) * 2.62, 0, z + j * 2.27); s.set(1, top * (1 - r * 0.24) * (0.8 + Math.random() * 0.35), 1); m.compose(v, q, s); cl.setMatrixAt(k, m); cl.setColorAt(k, col.setHSL(0.04, 0.07, 0.2 + Math.random() * 0.1)); k++; }
    }
    cl.count = k; scene.add(cl);
  }
  { // 분화구 연기 (천천히 피어오르는 덩이)
    const SN = 30, sm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({ color: '#6b6266', transparent: true, opacity: 0.62, depthWrite: false }), SN); sm.frustumCulled = false; scene.add(sm);
    const m = new THREE.Matrix4(); let t = 0; TICK.push((dt) => { t += dt; for (let i = 0; i < SN; i++) { const u = (t * 0.03 + i / SN) % 1, r = (CR * 0.5 + u * 48) * Math.min(1, (1 - u) * 5) * Math.min(1, u * 14); m.makeScale(r, r * 0.8, r); m.setPosition(vx + Math.sin(i * 2.4) * CR * 0.4 + u * u * 150, VH_ - 4 + u * 190, vz + Math.cos(i * 1.7) * CR * 0.4 + u * 24); sm.setMatrixAt(i, m); } sm.instanceMatrix.needsUpdate = true; });
  }
  { // 출발 직선 횃불
    const spots = []; for (let i = N - 60; i < N + Math.floor(N * 0.085); i += 17) { const j = i % N; if (Math.abs(P[j].z) < 33 || Math.abs(P[j].x) > 25) continue; for (const sd of [-1, 1]) spots.push([P[j].x + R[j].x * sd * (HALF + CURB + 6), P[j].z + R[j].z * sd * (HALF + CURB + 6)]); }
    const n = spots.length, po = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.6, 5, 6).translate(0, 2.5, 0), rockM, n), bo = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.1, 0.5, 0.9, 8).translate(0, 5.3, 0), rockM, n);
    const f1 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.85, 2.7, 8).translate(0, 1.35, 0), new THREE.MeshBasicMaterial({ color: '#ff7a1a' }), n), f2 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.45, 1.7, 8).translate(0, 0.85, 0), new THREE.MeshBasicMaterial({ color: '#ffe27a', depthTest: true }), n);
    const m = new THREE.Matrix4(); spots.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); po.setMatrixAt(i, m); bo.setMatrixAt(i, m); }); f1.frustumCulled = f2.frustumCulled = false; scene.add(po, bo, f1, f2);
    let t = 0; TICK.push((dt) => { t += dt; spots.forEach(([x, z], i) => { const k = 0.9 + 0.2 * Math.sin(t * 13 + i * 2) + 0.12 * Math.sin(t * 23 + i); m.makeScale(1, k, 1); m.setPosition(x, 5.6, z); f1.setMatrixAt(i, m); m.makeScale(1.25, k * 1.25, 1.25); m.setPosition(x, 5.62, z); f2.setMatrixAt(i, m); }); f1.instanceMatrix.needsUpdate = f2.instanceMatrix.needsUpdate = true; });
  }
  drift({ n: 260, box: 80, top: 20, size: 0.12, color: '#ff8a2a', opacity: 0.95, vy: 1.7, sway: 2, add: true }); // 떠오르는 불티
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
if (!TRK.city && !TRK.coast && !TRK.desert && !TRK.autumn && !TRK.snow && !TRK.volcano && !TRK.forest && !TRK.wind) {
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

// 언덕 위에 놓인 것들을 땅 높이에 맞춰 올리고, 움직이지 않는 것들은 그림자를 드리운다
{
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const o of scene.children) {
    if (o === LAND.mesh || o.userData.noCast || !(o.isMesh || o.isGroup)) continue;
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); v.setFromMatrixPosition(m); if (v.y > 40) continue; const h = LAND.H(v.x, v.z); if (h > 0.1) { m.elements[13] += h - 0.3; o.setMatrixAt(i, m); } }
      o.instanceMatrix.needsUpdate = true;
    } else if (Math.abs(o.position.x) + Math.abs(o.position.z) > 1 && o.position.y < 40) { const h = LAND.H(o.position.x, o.position.z); if (h > 0.1) o.position.y += h - 0.3; }
  }
  let half = 0; for (const p of P) half = Math.max(half, Math.hypot(p.x - CX, p.z - CZ));
  setupShadow(renderer, sun, half + 50); castStatic(scene);
  sun.target.position.set(CX, 0, CZ); scene.add(sun.target);
}

/* ---------------- 차 / 운전석 ---------------- */
const rig = new THREE.Group(); scene.add(rig);
const EYE = 1.15;
let eyeH = EYE;
const ROT = () => innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches;
const VW = () => (ROT() ? innerHeight : innerWidth), VH = () => (ROT() ? innerWidth : innerHeight);
const camera = new THREE.PerspectiveCamera(56, VW() / VH(), 0.05, 2700);
camera.position.set(0, EYE, 0);
camera.rotation.order = 'YXZ';
rig.add(camera);

const cockpit = new THREE.Group(); rig.add(cockpit);
{
  const dark = new THREE.MeshStandardMaterial({ color: '#23272f', roughness: 0.85 });
  const darker = new THREE.MeshStandardMaterial({ color: '#15181d', roughness: 0.9 });
  const paint = glossy(new THREE.MeshStandardMaterial({ color: '#d8261b', roughness: 0.3, metalness: 0.25 }), 0.06, 0.2);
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
  cockpit.userData.parts = { paint, hood, hoodBulge, roof, pillars: cockpit.children.filter((m) => m.geometry?.parameters?.height === 1.05) };
  // 룸미러
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.03), darker);
  mirror.position.set(0.12, 1.44, -0.72); cockpit.add(mirror);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.07), new THREE.MeshBasicMaterial({ color: '#8fa9bf' }));
  glass.position.set(0.12, 1.44, -0.704); cockpit.add(glass); cockpit.userData.glass = glass;
  cockpit.userData.parts.mirror = mirror;
  // 포뮬러 사이드 미러 (좌우 몸통 위 작은 거울: 뒤 화면의 왼쪽 반 / 오른쪽 반)
  cockpit.userData.side = [-1, 1].map((s) => {
    const g = new THREE.Group(); g.position.set(s * 0.45, 0.9, -0.76); g.rotation.y = -s * 0.28;
    const house = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.07), darker); house.position.z = -0.038; g.add(house);
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.03), darker); stalk.position.set(s * 0.04, -0.14, -0.04); g.add(stalk);
    const gg = new THREE.PlaneGeometry(0.175, 0.08), uv = gg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (s < 0 ? 0 : 0.5) + uv.getX(i) * 0.5);
    const gl = new THREE.Mesh(gg, new THREE.MeshBasicMaterial({ color: '#8fa9bf' })); gl.position.z = 0.002; g.add(gl);
    g.userData.glass = gl; g.visible = false; cockpit.add(g); return g;
  });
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

/* ---------------- 룸미러 (진짜 뒤가 보임) ---------------- */
const mirrorRT = new THREE.WebGLRenderTarget(320, 72);
mirrorRT.texture.repeat.x = -1; mirrorRT.texture.offset.x = 1; // 거울이라 좌우 반전
cockpit.userData.glass.material = new THREE.MeshBasicMaterial({ map: mirrorRT.texture });
const mirrorCam = new THREE.PerspectiveCamera(26, 320 / 72, 0.3, 700);
mirrorCam.position.set(0, 1.3, 0.3); mirrorCam.rotation.y = Math.PI;
rig.add(mirrorCam);
for (const g of cockpit.userData.side) g.userData.glass.material = new THREE.MeshBasicMaterial({ map: mirrorRT.texture });

/* ---------------- 차 모형 (5가지 모양) ---------------- */
// 블렌더로 만든 차 모형 (models/car0~4.glb, 만든 코드는 models/*_blender.py). 못 읽으면 예전 코드 모양으로
const CAR_PARTS = await Promise.all([0, 1, 2, 3, 4].map(async (i) => {
  try {
    const gl = await new GLTFLoader().loadAsync(`models/car${i}.glb?v=` + VERSION);
    const out = []; gl.scene.updateMatrixWorld(true);
    gl.scene.traverse((o) => { if (o.isMesh) out.push([o.geometry.clone().applyMatrix4(o.matrixWorld), o.material.name]); });
    return out;
  } catch (e) { console.warn(`차 모형 ${i}을 못 읽음`, e); return null; }
}));
// 차종별 특징: kmh 직선 최고 속도(이 값에서 top을 계산), acc 가속, turn 방향 전환, grip 커브 접지, off 풀밭, rain 빗길, mass 무게(부딪힘)
// 능력치는 10개 트랙 평균 랩이 차끼리 비슷하도록 맞춘 값 (잘 모는 경우 60.1~61.2초). 바꾸면 다시 재 볼 것
const SHAPES = [
  { name: '스포츠카', icon: '🏎️', eye: 1.15, desc: '뭐든 고르게 잘하는 차', st: { kmh: 190, acc: 1.0, turn: 1.0, grip: 1.0, off: 1.0, rain: 1.0, mass: 1.0 } },
  { name: '포뮬러', icon: '🏁', eye: 0.95, desc: '직선에서 압도적으로 빨라요. 실수하면 손해가 크고 빗길에 약해요', st: { kmh: 212, acc: 1.05, turn: 1.04, grip: 0.97, off: 1.03, rain: 0.96, mass: 0.8 } },
  { name: 'SUV', icon: '🚙', eye: 1.5, desc: '직선은 느리지만 풀밭·빗길에 강하고 부딪혀도 끄떡없어요', st: { kmh: 180, acc: 1.0, turn: 0.93, grip: 1.02, off: 1.04, rain: 1.03, mass: 1.5 } },
  { name: '클래식', icon: '🚗', eye: 1.2, desc: '천천히 출발하지만 긴 직선에서 무섭게 빨라져요', st: { kmh: 202, acc: 0.86, turn: 0.94, grip: 1.0, off: 1.05, rain: 1.0, mass: 1.2 } },
  { name: '꼬마차', icon: '🚐', eye: 1.35, desc: '출발이 가장 빠르고 날렵하지만 직선에서 가장 느리고 풀밭에 약해요', st: { kmh: 166, acc: 1.28, turn: 1.1, grip: 1.02, off: 0.75, rain: 0.99, mass: 0.75 } },
];
for (const { st } of SHAPES) { const v = st.kmh / 3.6; st.top = v / 58 / Math.pow(1 - (1.2 + 0.0008 * v * v) / (15 * st.acc), 1 / 1.6); } // physics()의 저항과 가속이 맞서는 속도
const statOf = (shape) => SHAPES[shape]?.st || SHAPES[0].st;
const CAR_COLORS = ['#e8402a', '#22357a', '#04573a', '#ff8700', '#00d2be', '#ff7ac8', '#f4f4f4', '#2b2f36'];
// 공용 재질 (차마다 새로 만들지 않음)
const tireMat = new THREE.MeshLambertMaterial({ color: '#151515' });
const lampMat = new THREE.MeshBasicMaterial({ color: '#fff6c8' });
const tailMat = new THREE.MeshBasicMaterial({ color: '#ff2a1a' });
const chromeMat = new THREE.MeshStandardMaterial({ color: '#d9dee5', roughness: 0.18, metalness: 0.9 });
const rimMat = new THREE.MeshStandardMaterial({ color: '#b9c0c8', roughness: 0.3, metalness: 0.8 });
const trimMat = new THREE.MeshStandardMaterial({ color: '#16191f', roughness: 0.7 });
const glassMat = new THREE.MeshStandardMaterial({ color: '#1e2c3d', roughness: 0.08, metalness: 0.6 });
const whiteMat = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.4 });
const plateMat = new THREE.MeshLambertMaterial({ color: '#f2f2e6' });
glossy(chromeMat, 0.6, 0.35); glossy(rimMat, 0.35, 0.4); glossy(glassMat, 0.22, 0.7);
const SHARED = new Set([tireMat, lampMat, tailMat, chromeMat, rimMat, trimMat, glassMat, whiteMat, plateMat]);
const numTex = {};
function numberTex(n) { // 문짝 번호판
  return (numTex[n] ||= canvasTex(64, 64, (c) => {
    c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 30, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111'; c.font = 'bold 34px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(n), 32, 34);
  }));
}
// 스폰서·팀 스티커 (가상의 이름들: 우리 앱 이름을 스폰서처럼)
const STK = {
  hr: [512, 96, (c, w, h) => { c.font = 'italic 900 64px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 10; c.strokeStyle = '#111'; c.strokeText('HANDLE RACING', w / 2, h / 2 + 2); c.fillStyle = '#fff'; c.fillText('HANDLE RACING', w / 2, h / 2 + 2);
    c.fillStyle = '#e8402a'; c.fillRect(30, h - 12, 120, 8); }],
  jc: [512, 128, (c, w, h) => { c.fillStyle = '#fff'; c.beginPath(); c.roundRect(6, 10, w - 12, h - 20, 24); c.fill();
    c.fillStyle = '#e8402a'; c.beginPath(); c.arc(70, h / 2, 34, 0, Math.PI * 2); c.fill(); c.fillStyle = '#2fae5a'; c.fillRect(64, 20, 12, 22);
    c.fillStyle = '#1d7a3a'; c.font = '900 72px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('제철한입', w / 2 + 40, h / 2 + 4); }],
  kb: [256, 128, (c, w, h) => { c.fillStyle = '#ffd21a'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 64px sans-serif'; c.fillText('깨방', w / 2, 52); c.font = 'bold 22px sans-serif'; c.fillText('BREAK ROOM', w / 2, 102); }],
  rd: [512, 128, (c, w, h) => { c.font = 'italic 900 80px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 10; c.strokeStyle = '#111'; c.strokeText('런닥 RUN', w / 2, h / 2); c.fillStyle = '#7fe0ff'; c.fillText('런닥 RUN', w / 2, h / 2); }],
  bab: [512, 128, (c, w, h) => { c.fillStyle = '#111'; c.beginPath(); c.roundRect(4, 8, w - 8, h - 16, 18); c.fill();
    c.fillStyle = '#fff'; c.font = '900 70px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('오늘의 밥', w / 2, h / 2 + 4); }],
  yut: [512, 128, (c, w, h) => { c.font = '900 84px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 10; c.strokeStyle = '#111'; c.strokeText('윷판', w / 2, h / 2); c.fillStyle = '#fff'; c.fillText('윷판', w / 2, h / 2); }],
  logo: [256, 256, (c, w, h) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(128, 128, 120, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(128, 128, 104, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 14; c.beginPath(); c.arc(128, 128, 78, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.moveTo(50, 128); c.lineTo(206, 128); c.moveTo(128, 128); c.lineTo(128, 206); c.stroke();
    c.fillStyle = '#e8402a'; c.beginPath(); c.arc(128, 128, 22, 0, Math.PI * 2); c.fill(); }],
};
const stkMats = new Map();
function stickerMat(t) {
  if (!stkMats.has(t)) {
    const tex = typeof t === 'string' ? canvasTex(STK[t][0], STK[t][1], STK[t][2]) : t;
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, roughness: 0.35, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    stkMats.set(t, m); SHARED.add(m);
  }
  return stkMats.get(t);
}
const _o = new THREE.Object3D();
const calMat = new THREE.MeshStandardMaterial({ color: '#d8261b', roughness: 0.5 });
const darkMetal = new THREE.MeshStandardMaterial({ color: '#4a4f57', roughness: 0.45, metalness: 0.7 });
const linerMat = new THREE.MeshLambertMaterial({ color: '#0d0f12', side: THREE.DoubleSide });
const bandMat = new THREE.MeshLambertMaterial({ color: '#ffd21a' });
SHARED.add(calMat); SHARED.add(darkMetal); SHARED.add(linerMat); SHARED.add(bandMat);
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 옆모습 선(u = 앞뒤, y = 높이)으로 모양을 만든다. [u, y] = 직선, [u, y, cu, cy] = 곡선(조절점)
function shapeOf(pts, close = true) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => {
    if (i === 0) s.moveTo(p[0], p[1]);
    else if (p.length === 4) s.quadraticCurveTo(p[2], p[3], p[0], p[1]);
    else s.lineTo(p[0], p[1]);
  });
  if (close) s.closePath();
  return s;
}
// 차 몸통 아래쪽: 바퀴 자리를 둥글게 파낸다
function withArches(pts, clr, arches) {
  const s = shapeOf(pts, false);
  const last = pts[pts.length - 1];
  let cur = last[0];
  for (const [wu, R, a] of [...arches].sort((x, y) => y[0] - x[0])) { // 뒤에서 앞으로
    const dy = clr - R, du = Math.sqrt(Math.max(0.0001, a * a - dy * dy));
    if (wu + du < cur) s.lineTo(wu + du, clr);
    s.absarc(wu, R, a, Math.atan2(dy, du), Math.atan2(dy, -du), false);
    cur = wu - du;
  }
  s.lineTo(pts[0][0], clr); s.closePath();
  return s;
}
// 옆모습을 차 폭만큼 밀어내고(둥근 모서리), taper(u, y)로 위·앞뒤를 좁힌다
function extrudeSide(shape, width, { bs = 0.04, bt = 0.05, seg = 3, curve = 12, taper = null } = {}) {
  const d = Math.max(0.005, width - 2 * bt);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bt > 0, bevelThickness: bt, bevelSize: bs, bevelSegments: seg, curveSegments: curve, steps: 1 });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), y = p.getY(i), w = p.getZ(i);
    p.setXYZ(i, -(w - d / 2) * (taper ? taper(u, y) : 1), y, u);
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-4); g.dispose();
  m.computeVertexNormals();
  return m;
}
function taperFn({ u0, u1, endLen = 0.5, endK = 0.15, belt = 0.7, top = 1.2, tk = 0.15 }) {
  return (u, y) => {
    const e = Math.max(0, Math.max(u0 + endLen - u, u - (u1 - endLen)) / endLen);
    return (1 - endK * e * e) * (1 - tk * sstep(belt, top, y));
  };
}
// 앞·뒤 유리: 옆모습의 두 점 사이에 얇은 판
function glassPanel(p1, p2, width, off, taper, inset = 0.05) {
  let du = p2[0] - p1[0], dy = p2[1] - p1[1]; const l = Math.hypot(du, dy); du /= l; dy /= l;
  const nu = -dy, ny = du, a = [p1[0] + du * inset, p1[1] + dy * inset], b = [p2[0] - du * inset, p2[1] - dy * inset];
  const s = shapeOf([[a[0] + nu * off, a[1] + ny * off], [b[0] + nu * off, b[1] + ny * off], [b[0] + nu * (off + 0.012), b[1] + ny * (off + 0.012)], [a[0] + nu * (off + 0.012), a[1] + ny * (off + 0.012)]]);
  return extrudeSide(s, width, { bt: 0, taper });
}
function lathe(pts, seg = 24) {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.deleteAttribute('uv'); return g;
}

// 부품을 모아 재질별로 한 덩어리로 합친다 (차가 많아도 가볍게)
function buildCar(g, color, ghost, shape) {
  const paint = ghost ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.33, depthWrite: false })
    : glossy(new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.25 }), 0.1, 0.65);
  const parts = new Map();
  const add = (geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
    if (ghost && mat !== paint) { if (mat === tireMat || mat === glassMat) mat = paint; else return; }
    _o.position.set(x, y, z); _o.scale.set(sx, sy, sz); _o.rotation.set(rx, ry, rz); _o.updateMatrix();
    const gg = geo.clone().applyMatrix4(_o.matrix);
    if (gg.attributes.uv) gg.deleteAttribute('uv');
    if (!gg.index) { const m = mergeVertices(gg, 1e-5); gg.dispose(); m.computeVertexNormals(); parts.has(mat) || parts.set(mat, []); parts.get(mat).push(m); return; }
    parts.has(mat) || parts.set(mat, []);
    parts.get(mat).push(gg);
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r1, r2, h, n = 16, open = false) => new THREE.CylinderGeometry(r1, r2, h, n, 1, open);
  const ball = new THREE.SphereGeometry(1, 20, 14);
  const sym = (fn) => { fn(-1); fn(1); };
  const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 12);

  // 바퀴: 둥근 타이어 + 휠(바큇살) + 브레이크 원판·캘리퍼 + 가운데 캡
  const wheel = (x, z, R, w, o = {}) => {
    const s = Math.sign(x), rimC = o.rim || rimMat, spokes = o.spokes ?? 5, ri = R * (o.rimK || 0.66);
    add(lathe([[ri, -w / 2], [R - 0.045, -w / 2], [R - 0.012, -w / 2 + 0.02], [R, -w / 2 + 0.06], [R, w / 2 - 0.06], [R - 0.012, w / 2 - 0.02], [R - 0.045, w / 2], [ri, w / 2]], 28), tireMat, x, R, z, 1, 1, 1, 0, 0, Math.PI / 2);
    if (o.white) add(lathe([[ri + 0.01, w / 2 + 0.001], [ri + (R - ri) * 0.55, w / 2 + 0.001]], 28), whiteMat, x, R, z, 1, 1, 1, 0, 0, -s * Math.PI / 2);
    // 휠 통(안쪽)과 얼굴
    add(cyl(ri, ri, w - 0.04, 22, true), darkMetal, x, R, z, 1, 1, 1, 0, 0, Math.PI / 2);
    add(cyl(ri * 0.5, ri * 0.5, 0.02, 18), darkMetal, x - s * 0.05, R, z, 1, 1, 1, 0, 0, Math.PI / 2); // 브레이크 원판
    add(box(0.05, ri * 0.35, ri * 0.28), o.cal || calMat, x - s * (w / 2 - 0.1), R + ri * 0.55, z - ri * 0.3, 1, 1, 1, 0.5, 0, 0);
    const fx = x + s * (w / 2 - 0.035);
    add(lathe([[ri, 0], [ri - 0.02, 0.012], [ri - 0.03, 0.006]], 28), rimC, fx, R, z, 1, 1, 1, 0, 0, -s * Math.PI / 2); // 휠 테두리
    if (o.dish) { add(ball, rimC, fx, R, z, 0.06, ri * 0.92, ri * 0.92); }
    else for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2, len = ri * 0.92;
      add(box(0.022, len, ri * 0.16), rimC, fx - s * 0.01, R + Math.cos(a) * len / 2, z + Math.sin(a) * len / 2, 1, 1, 1, a, 0, 0);
    }
    add(cyl(ri * 0.2, ri * 0.22, 0.04, 14), o.cap || chromeMat, fx + s * 0.005, R, z, 1, 1, 1, 0, 0, Math.PI / 2);
  };
  const liner = (u, R, a, width) => add(cyl(a - 0.02, a - 0.02, width, 22, true), linerMat, 0, R, u, 1, 1, 1, 0, 0, Math.PI / 2);
  const mirror = (x, y, z, s, size = 1) => {
    add(box(0.16 * size, 0.03, 0.06), trimMat, x - s * 0.06, y - 0.02, z);
    add(ball, paint, x + s * 0.03, y + 0.03, z + 0.03, 0.1 * size, 0.065 * size, 0.09 * size);
    add(box(0.012, 0.09 * size, 0.14 * size), glassMat, x + s * 0.03, y + 0.03, z + 0.115 * size);
  };
  const plate = (z, y, s = 1) => { add(box(0.52, 0.12, 0.02), plateMat, 0, y, z); add(box(0.55, 0.14, 0.015), trimMat, 0, y, z - s * 0.006); };
  const num = 1 + Math.floor(Math.random() * 98);
  const decals = []; // [x절대값, y, z, 크기]
  const stickers = []; // { from, dir, w, h, tex, up, sym }

  // 도로 차 공통: 몸통 + 실내(유리) + 옆창 + 앞뒤 유리
  function roadCar(S) {
    const tb = taperFn(S.taper), tc = taperFn(S.ctaper);
    const arches = S.wheels.map(([wu, R]) => [wu, R, R + S.archGap + S.bs]);
    add(extrudeSide(withArches(S.top, S.clr, arches), S.W, { bs: S.bs, bt: S.bt, taper: tb, seg: 4 }), paint);
    for (const [wu, R, a] of arches) liner(wu, R, a - S.bs, S.W * 0.86);
    const cab = extrudeSide(shapeOf(S.cabin), S.CW, { bs: S.cbs, bt: S.cbt, taper: tc, seg: 3 });
    add(cab, S.roofMat || paint);
    for (const w of S.windows) add(extrudeSide(shapeOf(w), S.CW + 0.025, { bt: 0, taper: tc }), glassMat);
    add(glassPanel(S.wsh[0], S.wsh[1], S.CW * 0.84, S.cbs + 0.004, tc), glassMat);
    if (S.rgl) add(glassPanel(S.rgl[0], S.rgl[1], S.CW * 0.8, S.cbs + 0.004, tc), glassMat);
    for (const [wu, R] of S.wheels) for (const s of [-1, 1]) wheel(s * (S.track / 2), wu, R, S.tw, S.wheelOpt);
    return { hx: (u, y) => (S.W / 2) * tb(u, y), cx: (u, y) => (S.CW / 2) * tc(u, y) };
  }
  const seam = (hx, u, y0, y1) => sym((s) => add(box(0.008, y1 - y0, 0.012), trimMat, s * (hx(u, (y0 + y1) / 2) + 0.001), (y0 + y1) / 2, u));
  const handle = (hx, u, y) => sym((s) => add(box(0.02, 0.03, 0.16), chromeMat, s * (hx(u, y) + 0.008), y, u));

  if (CAR_PARTS[shape]) { // ───── 블렌더 모형 ─────
    const M = { paint, carbon: trimMat, tire: tireMat, band: bandMat, rim: darkMetal, cal: calMat, glass: glassMat, helmet: mk1('#ffcc00'), tail: tailMat, dark: linerMat,
      chrome: chromeMat, white: whiteMat, lamp: lampMat, plate: plateMat };
    for (const [geo, k] of CAR_PARTS[shape]) add(geo, M[k] || trimMat);
    const X = [-1, 0, 0], D = [0, -1, 0], F = [0, 0, -1];
    if (shape === 0) stickers.push({ from: [2, 0.5, 0.0], dir: X, w: 0.4, h: 0.4, tex: numberTex(num), sym: 1 });
    if (shape === 3) stickers.push({ from: [2, 0.42, 0.0], dir: X, w: 0.32, h: 0.32, tex: numberTex(num), sym: 1 });
    if (shape === 1) stickers.push(
      { from: [2, 0.4, -0.3], dir: X, w: 0.9, h: 0.2, tex: 'jc', sym: 1 },        // 옆 공기 흡입구
      { from: [2, 0.56, 0.95], dir: X, w: 0.62, h: 0.12, tex: 'hr', sym: 1 },     // 엔진 덮개 옆
      { from: [2, 0.92, 2.22], dir: X, w: 0.5, h: 0.25, tex: 'kb', sym: 1 },      // 뒷날개 옆판
      { from: [2, 0.19, -2.86], dir: X, w: 0.5, h: 0.12, tex: 'rd', sym: 1 },     // 앞날개 옆판
      { from: [0.55, 2, -3.06], dir: D, w: 0.44, h: 0.11, tex: 'bab', up: F, sym: 1 }, // 앞날개 위
      { from: [0, 2, 2.08], dir: D, w: 1.2, h: 0.2, tex: 'hr', up: F },           // 뒷날개 위
      { from: [0, 2, -2.0], dir: D, w: 0.26, h: 0.26, tex: 'logo', up: F },       // 코 위 팀 로고
      { from: [0, 2, -1.3], dir: D, w: 0.4, h: 0.1, tex: 'yut', up: F },          // 코 위
      { from: [2, 0.27, -2.35], dir: X, w: 0.2, h: 0.2, tex: numberTex(num), sym: 1 }, // 번호(코 옆)
    );
  } else if (shape === 1) { // ───── 포뮬러 (예전 코드 모양) ─────
    const noseT = (u, y) => 0.3 + 0.7 * sstep(-2.9, -1.0, u);
    add(extrudeSide(shapeOf([[-2.95, 0.22], [-2.95, 0.3, -2.98, 0.27], [-1.1, 0.6, -2.0, 0.5], [-0.45, 0.66], [-0.45, 0.22]]), 0.62, { bs: 0.03, bt: 0.06, taper: noseT }), paint);
    // 운전석 몸통(모노코크)
    add(extrudeSide(shapeOf([[-0.5, 0.16], [-0.5, 0.66], [-0.2, 0.7], [0.15, 0.62], [0.2, 0.86, 0.1, 0.8], [0.45, 1.1, 0.3, 1.1], [0.62, 1.08], [1.9, 0.62, 1.2, 0.9], [2.15, 0.45], [2.15, 0.16]]), 0.74, { bs: 0.04, bt: 0.08, taper: (u, y) => (1 - 0.45 * sstep(0.6, 1.1, y)) * (1 - 0.35 * sstep(1.0, 2.15, u)) }), paint);
    // 옆 공기 흡입구(사이드포드)
    sym((s) => add(extrudeSide(shapeOf([[-0.45, 0.16], [-0.42, 0.55, -0.48, 0.5], [0.0, 0.6], [1.6, 0.36, 1.0, 0.56], [1.7, 0.16]]), 0.5, { bs: 0.05, bt: 0.07, taper: (u, y) => 0.65 + 0.35 * sstep(0.12, 0.4, y) }), paint, s * 0.6));
    sym((s) => add(ball, trimMat, s * 0.6, 0.42, -0.44, 0.2, 0.1, 0.04));
    // 앞날개 (날개꼴 2단 + 옆판)
    const foil = (c, t) => shapeOf([[0, 0], [c * 0.3, t, c * 0.05, t], [c, t * 0.2, c * 0.7, t * 0.7], [c, 0], [c * 0.3, -t * 0.15, c * 0.7, -t * 0.1], [0, 0, 0.02, -t * 0.1]]);
    add(extrudeSide(foil(0.55, 0.06), 2.05, { bt: 0 }), paint, 0, 0.12, -3.05);
    add(extrudeSide(foil(0.3, 0.04), 1.9, { bt: 0 }), trimMat, 0, 0.2, -2.72, 1, 1, 1, -0.25, 0, 0);
    sym((s) => add(extrudeSide(shapeOf([[-3.08, 0.08], [-3.05, 0.34], [-2.45, 0.32], [-2.4, 0.08]]), 0.025, { bt: 0 }), paint, s * 1.03));
    sym((s) => add(box(0.03, 0.2, 0.04), trimMat, s * 0.2, 0.22, -2.85));
    // 뒷날개
    add(extrudeSide(foil(0.45, 0.06), 1.5, { bt: 0 }), paint, 0, 0.95, 1.95, 1, 1, 1, 0.12, 0, 0);
    add(extrudeSide(foil(0.25, 0.04), 1.5, { bt: 0 }), trimMat, 0, 1.13, 2.02, 1, 1, 1, 0.35, 0, 0);
    sym((s) => add(extrudeSide(shapeOf([[1.85, 0.55], [1.8, 1.25], [2.55, 1.25], [2.55, 0.55]]), 0.025, { bt: 0 }), paint, s * 0.76));
    add(box(0.05, 0.42, 0.08), trimMat, 0, 0.8, 2.2);
    add(box(0.9, 0.12, 0.35), trimMat, 0, 0.18, 2.35); // 디퓨저
    for (let k = -2; k <= 2; k++) add(box(0.015, 0.14, 0.3), trimMat, k * 0.18, 0.22, 2.38);
    add(box(0.12, 0.08, 0.03), tailMat, 0, 0.42, 2.53); // 비 올 때 켜는 뒤 등
    // 헤일로 + 운전자
    add(new THREE.TorusGeometry(0.3, 0.028, 8, 24, Math.PI), trimMat, 0, 0.94, 0.12, 1, 1.25, 1, -Math.PI / 2, 0, 0);
    add(box(0.05, 0.3, 0.05), trimMat, 0, 0.82, -0.25, 1, 1, 1, -0.5, 0, 0);
    add(ball, mk1('#ffcc00'), 0, 0.88, 0.18, 0.17, 0.17, 0.19);
    add(ball, glassMat, 0, 0.9, 0.09, 0.15, 0.06, 0.12);
    add(box(0.42, 0.06, 0.5), trimMat, 0, 0.68, 0.0); // 운전석 구멍 둘레
    // 거울(기둥 위)
    sym((s) => { add(box(0.025, 0.14, 0.025), trimMat, s * 0.42, 0.7, -0.4); add(ball, paint, s * 0.45, 0.8, -0.4, 0.09, 0.05, 0.06); });
    // 서스펜션 팔(앞뒤 위아래)
    const arm = (x0, y0, z0, x1, y1, z1, r = 0.018) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, l = Math.hypot(dx, dy, dz);
      _o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); _o.lookAt(x1, y1, z1);
      const e = _o.rotation.clone();
      add(cyl(r, r, l, 8).rotateX(Math.PI / 2), trimMat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 1, 1, 1, e.x, e.y, e.z);
    };
    for (const [wz, R, tw] of [[-1.62, 0.34, 0.36], [1.5, 0.37, 0.46]]) sym((s) => {
      const hubX = s * (1.0 - tw / 2 - 0.04);
      arm(s * 0.22, 0.3, wz - 0.25, hubX, R - 0.06, wz); arm(s * 0.22, 0.3, wz + 0.25, hubX, R - 0.06, wz);
      arm(s * 0.25, 0.5, wz - 0.2, hubX, R + 0.08, wz); arm(s * 0.25, 0.5, wz + 0.2, hubX, R + 0.08, wz);
      wheel(s * 1.0, wz, R, tw, { rim: trimMat, spokes: 10, cap: calMat, rimK: 0.62 });
    });
    const X = [-1, 0, 0], D = [0, -1, 0], F = [0, 0, -1];
    stickers.push(
      { from: [2, 0.4, 0.55], dir: X, w: 0.9, h: 0.225, tex: 'jc', sym: 1 },      // 옆 공기 흡입구
      { from: [2, 0.86, 1.05], dir: X, w: 0.7, h: 0.13, tex: 'hr', sym: 1 },      // 엔진 덮개 옆
      { from: [2, 0.92, 2.2], dir: X, w: 0.56, h: 0.28, tex: 'kb', sym: 1 },      // 뒷날개 옆판
      { from: [2, 0.21, -2.74], dir: X, w: 0.5, h: 0.125, tex: 'rd', sym: 1 },    // 앞날개 옆판
      { from: [0.55, 2, -2.92], dir: D, w: 0.48, h: 0.12, tex: 'bab', up: F, sym: 1 }, // 앞날개 위
      { from: [0, 2, 2.14], dir: D, w: 1.3, h: 0.24, tex: 'hr', up: F },          // 뒷날개 위
      { from: [0, 2, -2.05], dir: D, w: 0.28, h: 0.28, tex: 'logo', up: F },      // 코 위 팀 로고
      { from: [0, 2, -1.25], dir: D, w: 0.4, h: 0.1, tex: 'yut', up: F },         // 코 위
      { from: [0.8, 0.46, -0.95], dir: X, w: 0.26, h: 0.26, tex: numberTex(num), sym: 1 }, // 번호
    );
  } else if (shape === 2) { // ───── SUV ─────
    const S = {
      W: 2.0, CW: 1.9, bs: 0.06, bt: 0.07, cbs: 0.05, cbt: 0.06, clr: 0.3, archGap: 0.05, track: 1.78, tw: 0.34,
      wheels: [[-1.52, 0.45], [1.48, 0.45]], wheelOpt: { spokes: 6, rimK: 0.62 },
      top: [[-2.28, 0.42], [-2.38, 0.62], [-2.32, 1.02, -2.4, 0.98], [-0.95, 1.14, -1.8, 1.12], [2.18, 1.16], [2.32, 1.0, 2.32, 1.14], [2.33, 0.5], [2.22, 0.4]],
      taper: { u0: -2.38, u1: 2.33, endLen: 0.35, endK: 0.07, belt: 1.0, top: 1.16, tk: 0.03 },
      cabin: [[-1.02, 1.06], [-0.95, 1.12], [-0.38, 1.8], [-0.2, 1.88, -0.32, 1.88], [1.98, 1.88], [2.22, 1.72, 2.22, 1.88], [2.26, 1.12], [2.26, 1.06]],
      ctaper: { u0: -1.02, u1: 2.26, endLen: 0.3, endK: 0.05, belt: 1.12, top: 1.88, tk: 0.1 },
      windows: [[[-0.6, 1.22], [-0.33, 1.74], [0.5, 1.74], [0.5, 1.22]], [[0.62, 1.22], [0.62, 1.74], [1.42, 1.74], [1.42, 1.22]], [[1.54, 1.24], [1.54, 1.74], [2.02, 1.74], [2.1, 1.3]]],
      wsh: [[-0.95, 1.12], [-0.38, 1.8]], rgl: [[2.21, 1.74], [2.25, 1.3]],
    };
    const { hx, cx } = roadCar(S);
    // 바퀴 덮개(검은 펜더)
    for (const [wu, R] of S.wheels) sym((s) => {
      const a = R + S.archGap + S.bs, dy = S.clr - R, a0 = Math.atan2(dy, Math.sqrt(a * a - dy * dy));
      const sh = new THREE.Shape(); sh.absarc(wu, R, a + 0.1, a0 - 0.05, Math.PI - a0 + 0.05, false); sh.absarc(wu, R, a - 0.01, Math.PI - a0 + 0.05, a0 - 0.05, true);
      add(extrudeSide(sh, 0.12, { bt: 0.02, bs: 0.015 }), trimMat, s * (S.W / 2 - 0.02));
    });
    // 앞: 그릴 + 가로 크롬 + 등 + 범퍼 + 아래 보호판
    add(box(1.1, 0.38, 0.06), trimMat, 0, 0.88, -2.36);
    for (let k = 0; k < 4; k++) add(box(1.08, 0.025, 0.03), chromeMat, 0, 0.75 + k * 0.09, -2.39);
    sym((s) => { add(box(0.36, 0.14, 0.06), chromeMat, s * 0.74, 0.95, -2.35); add(box(0.32, 0.1, 0.04), lampMat, s * 0.74, 0.95, -2.385); add(box(0.3, 0.025, 0.03), lampMat, s * 0.74, 0.86, -2.38); });
    add(box(1.96, 0.22, 0.22), trimMat, 0, 0.5, -2.32); add(box(1.0, 0.06, 0.3), darkMetal, 0, 0.36, -2.3);
    sym((s) => add(box(0.18, 0.08, 0.05), lampMat, s * 0.7, 0.5, -2.44));
    plate(-2.45, 0.62);
    // 뒤: 범퍼, 세로 등, 예비 타이어
    add(box(1.96, 0.22, 0.2), trimMat, 0, 0.5, 2.36);
    sym((s) => { add(box(0.1, 0.42, 0.05), tailMat, s * 0.9, 1.15, 2.33); add(box(0.12, 0.44, 0.04), trimMat, s * 0.9, 1.15, 2.315); });
    add(lathe([[0.25, -0.13], [0.4, -0.13], [0.44, -0.08], [0.44, 0.08], [0.4, 0.13], [0.25, 0.13]], 24), tireMat, 0, 1.2, 2.47, 1, 1, 1, Math.PI / 2, 0, 0);
    add(cyl(0.28, 0.28, 0.2, 20), paint, 0, 1.2, 2.5, 1, 1, 1, Math.PI / 2, 0, 0);
    plate(2.45, 0.68, -1);
    // 지붕 짐받이, 발판, 문 틈, 손잡이, 거울, 와이퍼
    sym((s) => { add(box(0.05, 0.05, 2.0), chromeMat, s * 0.72, 1.97, 0.55); for (const z of [-0.35, 0.55, 1.45]) add(box(0.06, 0.07, 0.08), trimMat, s * 0.72, 1.92, z); });
    for (const z of [0.0, 1.0]) add(box(1.44, 0.03, 0.05), chromeMat, 0, 2.0, z);
    sym((s) => add(box(0.18, 0.05, 1.7), darkMetal, s * (S.W / 2 + 0.06), 0.42, 0));
    for (const u of [-0.62, 0.56, 1.48]) seam(hx, u, 0.45, 1.12);
    handle(hx, 0.3, 1.05); handle(hx, 1.25, 1.05);
    sym((s) => mirror(s * (cx(-0.8, 1.25) + 0.12), 1.28, -0.82, s, 1.2));
    add(box(1.2, 0.02, 0.03), trimMat, 0, 1.17, -0.88, 1, 1, 1, 0.3, 0, 0);
  } else if (shape === 3) { // ───── 클래식 ─────
    const S = {
      W: 1.9, CW: 1.56, bs: 0.13, bt: 0.15, cbs: 0.08, cbt: 0.1, clr: 0.2, archGap: 0.04, track: 1.56, tw: 0.25,
      wheels: [[-1.42, 0.36], [1.42, 0.36]], wheelOpt: { dish: true, white: true, rim: chromeMat, rimK: 0.6 },
      top: [[-2.26, 0.34], [-2.2, 0.76, -2.42, 0.7], [-1.2, 0.9, -1.85, 0.94], [1.25, 0.9], [2.3, 0.7, 2.2, 0.94], [2.24, 0.34, 2.42, 0.42]],
      taper: { u0: -2.4, u1: 2.4, endLen: 0.85, endK: 0.32, belt: 0.55, top: 0.92, tk: 0.13 },
      cabin: [[-0.88, 0.82], [-0.82, 0.86], [-0.4, 1.3], [0.0, 1.4, -0.24, 1.4], [0.6, 1.4], [1.1, 1.24, 0.96, 1.4], [1.48, 0.88], [1.5, 0.82]],
      ctaper: { u0: -0.88, u1: 1.5, endLen: 0.4, endK: 0.12, belt: 0.86, top: 1.4, tk: 0.16 },
      windows: [[[-0.5, 0.98], [-0.32, 1.27], [0.42, 1.32], [0.42, 0.98]], [[0.54, 0.98], [0.54, 1.32], [0.86, 1.28], [1.2, 0.98]]],
      wsh: [[-0.82, 0.86], [-0.4, 1.3]], rgl: [[1.1, 1.24], [1.48, 0.88]],
    };
    const { hx, cx } = roadCar(S);
    // 크롬 범퍼 + 범퍼 혹
    add(capsule(0.075, 1.5), chromeMat, 0, 0.4, -2.5, 1, 1, 1, 0, 0, Math.PI / 2);
    add(capsule(0.075, 1.5), chromeMat, 0, 0.42, 2.5, 1, 1, 1, 0, 0, Math.PI / 2);
    sym((s) => { add(ball, chromeMat, s * 0.42, 0.5, -2.55, 0.07, 0.13, 0.07); add(ball, chromeMat, s * 0.42, 0.52, 2.55, 0.07, 0.13, 0.07); });
    // 둥근 전조등(크롬 테) + 계란형 그릴
    sym((s) => { add(new THREE.TorusGeometry(0.12, 0.024, 8, 24), chromeMat, s * 0.56, 0.72, -2.33, 1, 1, 1, 0, s * 0.4, 0); add(ball, lampMat, s * 0.56, 0.72, -2.33, 0.11, 0.11, 0.05, 0, s * 0.4, 0); });
    add(ball, chromeMat, 0, 0.6, -2.44, 0.36, 0.13, 0.06);
    add(ball, trimMat, 0, 0.6, -2.46, 0.31, 0.1, 0.05);
    for (let k = -3; k <= 3; k++) add(box(0.015, 0.17, 0.02), chromeMat, k * 0.075, 0.6, -2.5);
    add(box(0.04, 0.08, 0.22), chromeMat, 0, 1.06, -1.85); // 보닛 장식
    // 옆 크롬 띠, 뒤 지느러미 + 둥근 꼬리등
    sym((s) => add(box(0.02, 0.025, 1.7), chromeMat, s * (hx(0, 0.62) + 0.005), 0.62, 0));
    sym((s) => {
      add(extrudeSide(shapeOf([[1.1, 0.85], [2.2, 1.02, 1.8, 0.9], [2.32, 0.98], [2.3, 0.78]]), 0.07, { bt: 0.02, bs: 0.02 }), paint, s * 0.72);
      add(cyl(0.065, 0.065, 0.05, 16), tailMat, s * 0.72, 0.88, 2.36, 1, 1, 1, Math.PI / 2, 0, 0);
    });
    for (const u of [-0.55, 0.5]) seam(hx, u, 0.32, 0.86);
    handle(hx, 0.3, 0.8);
    sym((s) => { add(cyl(0.012, 0.012, 0.14, 6), chromeMat, s * (cx(-0.6, 1.0) + 0.06), 0.97, -0.62); add(cyl(0.06, 0.06, 0.03, 14), chromeMat, s * (cx(-0.6, 1.0) + 0.07), 1.05, -0.62, 1, 1, 1, Math.PI / 2, 0, 0); });
    plate(-2.56, 0.27); plate(2.5, 0.68, -1);
    decals.push([hx(0.0, 0.62) + 0.004, 0.66, 0.05, 0.42]);
  } else if (shape === 4) { // ───── 꼬마차 ─────
    const S = {
      W: 1.72, CW: 1.62, bs: 0.09, bt: 0.1, cbs: 0.06, cbt: 0.07, clr: 0.16, archGap: 0.04, track: 1.5, tw: 0.24,
      wheels: [[-1.02, 0.3], [1.08, 0.3]], wheelOpt: { dish: true, rim: whiteMat, rimK: 0.62, cap: whiteMat },
      top: [[-1.6, 0.3], [-1.55, 0.8, -1.7, 0.74], [-1.12, 0.95, -1.5, 0.95], [1.56, 0.98], [1.7, 0.82, 1.7, 0.98], [1.68, 0.3]],
      taper: { u0: -1.7, u1: 1.7, endLen: 0.45, endK: 0.14, belt: 0.7, top: 0.98, tk: 0.05 },
      cabin: [[-1.16, 0.9], [-1.12, 0.94], [-0.72, 1.56], [-0.52, 1.66, -0.7, 1.66], [1.4, 1.66], [1.6, 1.5, 1.6, 1.66], [1.64, 0.95], [1.62, 0.9]],
      ctaper: { u0: -1.16, u1: 1.64, endLen: 0.35, endK: 0.06, belt: 0.95, top: 1.66, tk: 0.07 },
      windows: [[[-0.66, 1.06], [-0.66, 1.53], [0.34, 1.56], [0.34, 1.06]], [[0.46, 1.06], [0.46, 1.56], [1.38, 1.56], [1.38, 1.06]]],
      wsh: [[-1.12, 0.94], [-0.72, 1.56]], rgl: [[1.6, 1.48], [1.63, 1.1]], roofMat: paint,
    };
    const { hx, cx } = roadCar(S);
    // 흰 지붕(투톤)
    add(extrudeSide(shapeOf([[-0.66, 1.62], [-0.56, 1.71, -0.66, 1.7], [1.38, 1.71], [1.52, 1.62, 1.52, 1.7]]), S.CW * 0.95, { bt: 0.04, bs: 0.03, taper: taperFn(S.ctaper) }), whiteMat);
    // 큰 둥근 눈(전조등) + 웃는 그릴 + 둥근 범퍼
    sym((s) => { add(new THREE.TorusGeometry(0.15, 0.03, 8, 24), chromeMat, s * 0.52, 0.72, -1.69, 1, 1, 1, 0, s * 0.3, 0); add(ball, lampMat, s * 0.52, 0.72, -1.69, 0.14, 0.14, 0.06, 0, s * 0.3, 0); });
    add(new THREE.TorusGeometry(0.28, 0.025, 8, 20, Math.PI * 0.6), chromeMat, 0, 0.66, -1.71, 1, 1, 1, 0, 0, Math.PI * 1.2);
    add(capsule(0.09, 1.3), trimMat, 0, 0.36, -1.74, 1, 1, 1, 0, 0, Math.PI / 2);
    add(capsule(0.09, 1.3), trimMat, 0, 0.36, 1.8, 1, 1, 1, 0, 0, Math.PI / 2);
    sym((s) => add(cyl(0.08, 0.08, 0.04, 16), tailMat, s * 0.6, 0.78, 1.78, 1, 1, 1, Math.PI / 2, 0, 0));
    for (const u of [-0.7, 0.4]) seam(hx, u, 0.26, 0.94);
    handle(hx, 0.15, 0.86); handle(hx, 1.2, 0.86);
    sym((s) => mirror(s * (cx(-0.9, 1.1) + 0.1), 1.08, -0.92, s, 0.9));
    add(cyl(0.008, 0.004, 0.55, 6), trimMat, 0.55, 1.98, 1.2, 1, 1, 1, -0.3, 0, 0);
    plate(-1.82, 0.44); plate(1.8, 0.56, -1);
  } else { // ───── 스포츠카 ─────
    const S = {
      W: 1.94, CW: 1.6, bs: 0.06, bt: 0.08, cbs: 0.045, cbt: 0.06, clr: 0.13, archGap: 0.04, track: 1.68, tw: 0.3,
      wheels: [[-1.38, 0.35], [1.34, 0.36]], wheelOpt: { spokes: 5, rimK: 0.7 },
      top: [[-2.2, 0.24], [-2.34, 0.4], [-2.24, 0.58, -2.36, 0.56], [-0.9, 0.8, -1.6, 0.74], [-0.7, 0.84], [1.6, 0.9], [2.08, 0.94], [2.28, 0.8, 2.27, 0.92], [2.3, 0.42], [2.14, 0.26]],
      taper: { u0: -2.36, u1: 2.3, endLen: 0.6, endK: 0.2, belt: 0.66, top: 0.94, tk: 0.08 },
      cabin: [[-0.8, 0.78], [-0.74, 0.84], [-0.04, 1.2], [0.24, 1.25, 0.08, 1.25], [0.7, 1.25], [1.0, 1.18, 0.9, 1.25], [1.9, 0.92], [1.9, 0.78]],
      ctaper: { u0: -0.8, u1: 1.9, endLen: 0.5, endK: 0.15, belt: 0.84, top: 1.25, tk: 0.22 },
      windows: [[[-0.5, 0.93], [-0.05, 1.16], [0.62, 1.19], [1.3, 1.0], [1.3, 0.93]]],
      wsh: [[-0.74, 0.84], [-0.04, 1.2]], rgl: [[1.0, 1.18], [1.6, 1.02]],
    };
    const { hx, cx } = roadCar(S);
    // 가운데 줄무늬 두 줄 (몸통 곡면을 따라)
    if (!ghost) sym((s) => {
      add(extrudeSide(withArches(S.top, S.clr + 0.2, []), 0.16, { bs: S.bs, bt: 0, taper: taperFn(S.taper) }), whiteMat, s * 0.17, 0.006);
      add(extrudeSide(shapeOf(S.cabin), 0.16, { bs: S.cbs, bt: 0, taper: taperFn(S.ctaper) }), whiteMat, s * 0.14, 0.006);
    });
    // 앞: 날렵한 전조등, 아래 흡입구, 스플리터
    sym((s) => { add(ball, lampMat, s * 0.66, 0.56, -2.18, 0.28, 0.05, 0.14, -0.25, s * 0.25, 0); add(box(0.36, 0.015, 0.02), lampMat, s * 0.62, 0.49, -2.26, 1, 1, 1, 0, s * 0.3, 0); });
    add(box(1.0, 0.13, 0.08), trimMat, 0, 0.33, -2.31);
    sym((s) => add(box(0.3, 0.12, 0.08), trimMat, s * 0.68, 0.34, -2.25, 1, 1, 1, 0, s * 0.25, 0));
    add(box(1.8, 0.03, 0.3), trimMat, 0, 0.18, -2.22);
    // 보닛 공기구멍
    sym((s) => add(box(0.24, 0.02, 0.4), trimMat, s * 0.3, 0.77, -1.2, 1, 1, 1, -0.1, 0, 0));
    // 옆: 문 뒤 흡입구, 문 틈, 손잡이, 사이드 스커트, 거울
    sym((s) => add(ball, trimMat, s * hx(0.95, 0.6), 0.6, 0.95, 0.04, 0.12, 0.3));
    for (const u of [-0.62, 0.8]) seam(hx, u, 0.3, 0.84);
    handle(hx, 0.62, 0.78);
    sym((s) => add(box(0.06, 0.07, 1.6), trimMat, s * (hx(0, 0.25) + 0.01), 0.24, 0));
    sym((s) => mirror(s * (cx(-0.55, 0.95) + 0.12), 0.95, -0.55, s));
    add(box(1.1, 0.015, 0.025), trimMat, 0, 0.87, -0.7, 1, 1, 1, 0.45, 0, 0); // 와이퍼
    // 뒤: 날개(받침 2개), 가로 꼬리등, 디퓨저, 배기구
    const wingFoil = shapeOf([[0, 0], [0.12, 0.05, 0.02, 0.05], [0.42, 0.01, 0.3, 0.05], [0.42, -0.01], [0.1, -0.015], [0, 0]]);
    add(extrudeSide(wingFoil, 1.8, { bt: 0 }), paint, 0, 1.18, 1.9);
    sym((s) => { add(box(0.03, 0.18, 0.42), trimMat, s * 0.9, 1.15, 2.1); add(box(0.04, 0.26, 0.12), trimMat, s * 0.55, 1.03, 2.05, 1, 1, 1, 0.2, 0, 0); });
    add(box(1.4, 0.035, 0.03), tailMat, 0, 0.82, 2.355);
    sym((s) => add(box(0.3, 0.07, 0.03), tailMat, s * 0.58, 0.74, 2.355));
    add(box(1.4, 0.16, 0.12), trimMat, 0, 0.27, 2.2);
    for (let k = -3; k <= 3; k++) add(box(0.015, 0.16, 0.2), trimMat, k * 0.16, 0.25, 2.24);
    sym((s) => { add(cyl(0.065, 0.065, 0.16, 16, true), chromeMat, s * 0.3, 0.3, 2.26, 1, 1, 1, Math.PI / 2, 0, 0); add(cyl(0.05, 0.05, 0.02, 12), trimMat, s * 0.3, 0.3, 2.3, 1, 1, 1, Math.PI / 2, 0, 0); });
    plate(2.37, 0.5, -1);
    decals.push([hx(0.05, 0.55) + 0.004, 0.55, 0.05, 0.44]);
  }
  function mk1(c) { return ghost ? paint : new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 }); }
  // 재질별로 합치기
  for (const [mat, list] of parts) {
    const geo = mergeGeometries(list, false);
    list.forEach((x) => x.dispose());
    if (!geo) continue;
    g.add(new THREE.Mesh(geo, mat));
  }
  // 스티커: 바깥에서 쏴서 처음 닿은 면에 붙인다
  if (stickers.length && !ghost) {
    const hit = g.children.filter((m) => m.isMesh), rc = new THREE.Raycaster(), M = new THREE.Matrix4(), O = new THREE.Vector3();
    for (const k of stickers) for (const s of k.sym ? [-1, 1] : [1]) {
      rc.set(new THREE.Vector3(k.from[0] * s, k.from[1], k.from[2]), new THREE.Vector3(k.dir[0] * s, k.dir[1], k.dir[2]).normalize());
      const h = rc.intersectObjects(hit, false)[0]; if (!h) continue;
      const n = h.face.normal.clone().normalize();
      const p = new THREE.Mesh(new THREE.PlaneGeometry(k.w, k.h), stickerMat(k.tex));
      p.position.copy(h.point).addScaledVector(n, 0.006);
      M.lookAt(n, O, new THREE.Vector3(...(k.up || [0, 1, 0]))); p.quaternion.setFromRotationMatrix(M);
      g.add(p);
    }
  }
  // 문짝 번호 (양쪽)
  if (decals.length && !ghost) {
    const dm = new THREE.MeshBasicMaterial({ map: numberTex(num), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const [w, y, z, size] of decals) for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(size, size), dm); p.position.set(s * w, y, z); p.rotation.y = s * Math.PI / 2; g.add(p);
    }
  }
}
// 바깥 그룹(위치·방향) 안에 body(쏠림·미끄러짐 각도)를 둔다
// 차 밑 그림자: 가장자리가 흐린 어두운 판 하나 (진짜 그림자보다 훨씬 가벼움)
const shadowMat = new THREE.MeshBasicMaterial({
  color: '#000000', transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  map: canvasTex(128, 128, (c, w, h) => {
    const im = c.createImageData(w, h); // 모서리가 둥근 네모: 가운데는 진하고 가장자리로 갈수록 흐려짐
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = Math.abs((x + 0.5) / w * 2 - 1), v = Math.abs((y + 0.5) / h * 2 - 1), d = Math.pow(u ** 4 + v ** 4, 0.25);
      const a = Math.min(1, Math.max(0, (1 - d) / 0.4)); im.data[(y * w + x) * 4 + 3] = Math.round(255 * a * a * (3 - 2 * a));
    }
    c.putImageData(im, 0, 0);
  }),
});
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const shadowSize = {};
function fitShadow(g, shape) {
  const sh = g.userData.shadow; if (!sh) return;
  if (!shadowSize[shape]) { // 차 모양마다 한 번: 돌리지 않은 상태로 크기를 잰다
    const p = g.position.clone(), r = g.rotation.clone(), b = g.userData.body, br = b.rotation.clone();
    g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); b.rotation.set(0, 0, 0); sh.visible = false; g.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(b).getSize(new THREE.Vector3());
    g.position.copy(p); g.rotation.copy(r); b.rotation.copy(br); sh.visible = true; g.updateMatrixWorld(true);
    shadowSize[shape] = [size.x * 1.5, size.z * 1.2];
  }
  sh.scale.set(shadowSize[shape][0], 1, shadowSize[shape][1]);
}
function makeCarMesh(color, ghost = false, shape = 0, parent = scene) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body); g.userData.body = body;
  buildCar(body, color, ghost, shape);
  if (!ghost) { const sh = new THREE.Mesh(shadowGeo, shadowMat); sh.position.y = 0.075; sh.renderOrder = 1; g.add(sh); g.userData.shadow = sh; fitShadow(g, shape); }
  g.userData.look = color + shape;
  g.visible = false;
  parent.add(g);
  return g;
}
function restyleCar(g, color, shape) {
  if (g.userData.look === color + shape) return;
  const body = g.userData.body;
  for (const m of [...body.children]) { body.remove(m); if (m.geometry && !m.geometry.parameters) m.geometry.dispose(); if (m.material && !SHARED.has(m.material)) m.material.dispose(); }
  buildCar(body, color, false, shape);
  fitShadow(g, shape);
  g.userData.look = color + shape;
}

/* ---------------- 내 차 고르기 / 운전석 모양 ---------------- */
const OLD_COL = { '#1f8fff': '#22357a', '#22b35a': '#04573a', '#ffb300': '#ff8700', '#8a4fd8': '#00d2be' }; // 예전 색 → 새 색
if (OLD_COL[store.get('hr-color', '')]) store.set('hr-color', OLD_COL[store.get('hr-color', '')]);
let myShape = store.get('hr-shape', 0), myColor = store.get('hr-color', '#e8402a');
let viewOut = store.get('hr-view', false); // false: 차 안, true: 차 밖
const myMesh = makeCarMesh(myColor, false, myShape);
let cockLook = '';
function applyCockpit(shape, color) {
  const key = shape + color; if (cockLook === key) return; cockLook = key;
  const P_ = cockpit.userData.parts, open = shape === 1;
  P_.paint.color.set(color);
  eyeH = SHAPES[shape].eye; cockpit.position.y = eyeH - EYE; mirrorCam.position.y = 1.3 + eyeH - EYE;
  P_.roof.visible = P_.mirror.visible = cockpit.userData.glass.visible = !open;
  for (const m of P_.pillars) m.visible = !open;
  for (const g of cockpit.userData.side) g.visible = open;
  P_.hood.scale.set(open ? 0.32 : shape === 2 ? 1.12 : 1, shape === 2 ? 1.6 : 1, shape === 4 ? 0.5 : 1);
  P_.hood.position.z = shape === 4 ? -1.7 : -2.25;
  P_.hoodBulge.visible = shape === 0 || shape === 3;
  P_.hoodBulge.position.z = P_.hood.position.z;
}
applyCockpit(myShape, myColor);

/* ---------------- 날씨 ---------------- */
const WX = [
  { name: '☀️ 맑음', top: '#3f8fe0', bot: '#cfe6fb', fog: [260, 1700], hemi: 0.95, sun: 2.3, sunC: '#fff6e0', mt: '#6c8aa3', cloud: '#bbbbbb' },
  { name: '☁️ 흐림', top: '#7a8796', bot: '#c2c9d1', fog: [200, 1300], hemi: 1.0, sun: 0.55, sunC: '#e8ecf0', mt: '#76838f', cloud: '#7d858d' },
  { name: '🌧️ 비', top: '#46505b', bot: '#8a949f', fog: [80, 650], hemi: 0.85, sun: 0.3, sunC: '#dfe6ee', mt: '#5c6670', cloud: '#5a6168', grip: 0.8, rain: true, road: '#8f949b' },
  { name: '🌫️ 안개', top: '#c3cad0', bot: '#d3d8dd', fog: [20, 210], hemi: 1.0, sun: 0.45, sunC: '#ffffff', mt: '#9aa4ad', cloud: null },
  { name: '🌇 노을', top: '#34478a', bot: '#ff9858', fog: [220, 1500], hemi: 0.8, sun: 2.1, sunC: '#ffa060', mt: '#7a5a78', cloud: '#c06a50', sunPos: [-900, 190, 300] },
  { name: '🌙 밤', top: '#040814', bot: '#18213b', fog: [70, 650], hemi: 0.25, sun: 0.2, sunC: '#9fb4ff', mt: '#1a2236', cloud: '#141a28', night: true, road: '#9aa0aa' },
];
if (TRK.snow) { // 설원: 비 대신 함박눈, 하늘은 더 맑고 차갑게
  Object.assign(WX[0], { bot: '#dcebf9', mt: '#9db4c9' }); Object.assign(WX[1], { bot: '#d3dbe4' });
  Object.assign(WX[2], { name: '🌨️ 함박눈', top: '#8d9bab', bot: '#cdd7e1', fog: [50, 420], hemi: 1.0, rain: false, snow: true, road: '#c4ccd6' });
  Object.assign(WX[5], { hemi: 0.4 });
}
if (TRK.volcano) { // 화산: 붉은 기운이 도는 뿌연 하늘
  Object.assign(WX[0], { name: '🌋 맑음', top: '#4c5f86', bot: '#e0ab8c', mt: '#7a6262', cloud: '#a08a84' }); Object.assign(WX[1], { top: '#5b5254', bot: '#a8948c', mt: '#6a5a58' });
}
glossLand(TRK.snow ? '#c3d0de' : TRK.volcano ? '#4a3430' : TRK.desert ? '#b98d58' : TRK.city ? '#6d7480' : TRK.autumn ? '#a5552a' : '#46643a');
let wx = 0, wGrip = 1, wxRandom = store.get('hr-wxrand', true);
const headL = new THREE.SpotLight('#fff3d0', 0, 160, 0.55, 0.6, 1);
headL.position.set(0, 0.9, -3.6); rig.add(headL); rig.add(headL.target); headL.target.position.set(0, 0, -24);
// 별
const stars = (() => {
  const v = [];
  for (let i = 0; i < 700; i++) { const a = Math.random() * Math.PI * 2, y = 0.12 + Math.random() * 0.88, r = Math.sqrt(1 - y * y); v.push(Math.cos(a) * r * 2100, y * 2100, Math.sin(a) * r * 2100); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, fog: false }));
  p.frustumCulled = false; p.visible = false; scene.add(p); return p;
})();
// 빗줄기
const RAIN_N = 1400, RAIN_BOX = 70, RAIN_H = 36;
const rain = (() => {
  const pos = new Float32Array(RAIN_N * 6);
  for (let i = 0; i < RAIN_N; i++) { pos[i * 6] = (Math.random() - 0.5) * RAIN_BOX; pos[i * 6 + 1] = Math.random() * RAIN_H; pos[i * 6 + 2] = (Math.random() - 0.5) * RAIN_BOX; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#c3d0de', transparent: true, opacity: 0.45, fog: false }));
  m.frustumCulled = false; m.visible = false; scene.add(m); return m;
})();
function rainStep(dt) {
  if (!rain.visible) return;
  const a = rain.geometry.attributes.position.array;
  for (let i = 0; i < RAIN_N; i++) { let y = a[i * 6 + 1] - 34 * dt; if (y < 0) y += RAIN_H; a[i * 6 + 1] = y; }
}
function rainAt(cx, cz) { // 카메라 둘레로 감싸기 (빗줄기는 세상에 고정 → 달리면 스쳐 지나감)
  if (!rain.visible) return;
  const a = rain.geometry.attributes.position.array, H = RAIN_BOX / 2;
  for (let i = 0; i < RAIN_N; i++) {
    const o = i * 6; let x = a[o], z = a[o + 2];
    while (x - cx > H) x -= RAIN_BOX; while (x - cx < -H) x += RAIN_BOX;
    while (z - cz > H) z -= RAIN_BOX; while (z - cz < -H) z += RAIN_BOX;
    a[o] = a[o + 3] = x; a[o + 2] = a[o + 5] = z; a[o + 4] = a[o + 1] + 1.1;
  }
  rain.geometry.attributes.position.needsUpdate = true;
}
function applyWeather(i, party = false) {
  wx = i; const w = WX[i];
  weatherSky(scene.userData.sky, w); glossWeather(w);
  scene.background.set(w.bot); scene.fog.color.set(w.bot); scene.fog.near = w.fog[0]; scene.fog.far = w.fog[1];
  hemi.intensity = w.night && party ? 0.55 : w.hemi; sun.intensity = w.sun; sun.color.set(w.sunC);
  SUN_DIR.set(...(w.sunPos || [-300, 330, 200])).normalize(); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 1300); renderer.shadowMap.needsUpdate = true;
  scene.userData.mtMat.color.set(w.mt);
  scene.userData.roadMat.color.set(w.road || '#ffffff');
  stars.visible = !!w.night; rain.visible = !!w.rain;
  if (scene.userData.flakes) scene.userData.flakes.geometry.setDrawRange(0, w.snow ? 2600 : 420);
  if (scene.userData.aurora) scene.userData.aurora.visible = !!w.night;
  headL.intensity = w.night ? 380 : 0;
  if (scene.userData.winMat) scene.userData.winMat.emissiveIntensity = w.night ? 1 : w.sunPos ? 0.35 : 0;
  wGrip = w.grip || 1;
  shadowMat.opacity = w.night ? 0.5 : 0.45 + 0.37 * Math.min(1, w.sun / 1.6); // 흐리거나 밤이면 옅게
  $('hWx').textContent = w.name;
}
function pickWeather(party = false) {
  // 맑음이 조금 더 자주 나오게
  const i = !wxRandom ? 0 : Math.random() < 0.3 ? 0 : 1 + Math.floor(Math.random() * (WX.length - 1));
  applyWeather(i, party);
  return WX[i];
}

/* ---------------- 골인 지점 관중석 ---------------- */
let crowdExcite = 0;
const crowd = (() => {
  const g = new THREE.Group();
  g.position.set(P[0].x, 0, P[0].z); g.rotation.y = headingOf(T[0]);
  scene.add(g);
  const LEN = 56, X0 = 15.5, STEP = 2.2;
  const concrete = new THREE.MeshLambertMaterial({ color: '#aab2bc' }), roofM = new THREE.MeshLambertMaterial({ color: '#2b3646' });
  const banner = canvasTex(1024, 96, (c, w, h) => {
    c.fillStyle = '#1d2433'; c.fillRect(0, 0, w, h);
    const words = ['달려라!', 'GO GO!', '힘내라!', '🏁', '최고야!', 'FIGHTING!'];
    c.font = 'bold 54px sans-serif'; c.textBaseline = 'middle';
    let x = 20, k = 0; while (x < w) { const t = words[k++ % words.length]; c.fillStyle = k % 2 ? '#ffcc00' : '#ffffff'; c.fillText(t, x, h / 2 + 3); x += c.measureText(t).width + 40; }
  }, true);
  banner.repeat.set(3, 1);
  for (const sd of [-1, 1]) {
    for (let r = 0; r < 3; r++) {
      const h = 0.7 * (r + 1);
      const b = new THREE.Mesh(new THREE.BoxGeometry(STEP, h, LEN), concrete); b.position.set(sd * (X0 + r * STEP), h / 2, 0); g.add(b);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.6, LEN), roofM); back.position.set(sd * (X0 + 3 * STEP - 0.9), 2.8, 0); g.add(back);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(STEP * 3 + 1, 0.25, LEN + 1), roofM); roof.position.set(sd * (X0 + STEP - 0.2), 5.7, 0); roof.rotation.z = sd * -0.08; g.add(roof);
    for (const z of [-LEN / 2, 0, LEN / 2]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(0.25, 5.6, 0.25), roofM); pl.position.set(sd * (X0 - STEP / 2 + 0.2), 2.8, z); g.add(pl); }
    // 글씨 면이 도로 쪽을 보게
    const fb = new THREE.Mesh(new THREE.PlaneGeometry(LEN, 0.9), new THREE.MeshBasicMaterial({ map: banner }));
    fb.position.set(sd * (X0 - STEP / 2 - 0.2), 0.45, 0); fb.rotation.y = sd * -Math.PI / 2; g.add(fb);
  }
  // 사람들
  const spots = [];
  for (const sd of [-1, 1]) for (let r = 0; r < 3; r++) for (let z = -LEN / 2 + 0.8; z < LEN / 2 - 0.5; z += 0.85) {
    if (Math.random() < 0.22) continue;
    spots.push({ x: sd * (X0 + r * STEP + (Math.random() - 0.5) * 0.5), y: 0.7 * (r + 1), z: z + (Math.random() - 0.5) * 0.3, sd, ph: Math.random() * 6.28, sp: 5 + Math.random() * 4, arm: Math.random() < 0.65 });
  }
  const n = spots.length;
  const body = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.75, 0.32), new THREE.MeshLambertMaterial({ color: '#fff' }), n);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 8, 6), new THREE.MeshLambertMaterial({ color: '#fff' }), n);
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.55, 0.11).translate(0, 0.27, 0), new THREE.MeshLambertMaterial({ color: '#fff' }), n);
  const col = new THREE.Color(), shirts = ['#e8402a', '#1f8fff', '#ffcc00', '#22b35a', '#ffffff', '#8a4fd8', '#ff7ac8', '#f07a1a'];
  const skins = ['#f1c8a5', '#d9a27c', '#b77b55', '#f5d6bc'];
  spots.forEach((p, i) => {
    col.set(shirts[i % shirts.length]); body.setColorAt(i, col); arm.setColorAt(i, col);
    col.set(skins[i % skins.length]); head.setColorAt(i, col);
  });
  g.add(body, head, arm);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), v = new THREE.Vector3();
  let t = 0;
  function update(dt) {
    t += dt;
    const amp = 0.04 + crowdExcite * 0.32;
    for (let i = 0; i < n; i++) {
      const p = spots[i];
      const j = Math.max(0, Math.sin(t * p.sp + p.ph)) * amp;
      q.identity();
      v.set(p.x, p.y + 0.375 + j, p.z); m.compose(v, q, one); body.setMatrixAt(i, m);
      v.set(p.x, p.y + 0.93 + j, p.z); m.compose(v, q, one); head.setMatrixAt(i, m);
      if (p.arm || crowdExcite > 0.5) {
        e.set(Math.sin(t * p.sp * 0.8 + p.ph) * 0.5 * (0.3 + crowdExcite), 0, p.sd * (0.35 + Math.sin(t * 3 + p.ph) * 0.25)); q.setFromEuler(e);
        v.set(p.x - p.sd * 0.2, p.y + 0.68 + j, p.z); m.compose(v, q, one);
      } else { v.set(p.x, p.y, p.z); m.compose(v, q, zero); }
      arm.setMatrixAt(i, m);
    }
    body.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = arm.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { update, x: P[0].x, z: P[0].z };
})();
// 차가 결승선 가까이 오면 함성이 커진다
function crowdStep(dt, near) {
  let close = 0;
  for (const c of near) { const d = Math.hypot(c.x - crowd.x, c.z - crowd.z); if (d < 70) close = Math.max(close, (1 - d / 70) * Math.min(1, c.v / 25)); }
  crowdExcite = Math.max(crowdExcite - dt * 0.35, close * 0.7);
  crowd.update(dt);
  let hear = 0;
  for (const c of near) { const d = Math.hypot(c.x - crowd.x, c.z - crowd.z); hear = Math.max(hear, 1 - d / 160); }
  crowdSound(Math.max(0, hear), crowdExcite);
}
const cheer = (v = 1) => { crowdExcite = Math.max(crowdExcite, v); };

/* ---------------- 미니맵 ---------------- */
const mini = $('mini'), miniCtx = mini.getContext('2d');
let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
const msc = 170 / Math.max(maxX - minX, maxZ - minZ);
const mx = (x) => 100 + (x - (minX + maxX) / 2) * msc, mz = (z) => 100 + (z - (minZ + maxZ) / 2) * msc;
const miniBase = document.createElement('canvas'); miniBase.width = miniBase.height = 200;
{
  const c = miniBase.getContext('2d'); c.lineJoin = c.lineCap = 'round';
  c.beginPath(); P.forEach((p, i) => (i ? c.lineTo(mx(p.x), mz(p.z)) : c.moveTo(mx(p.x), mz(p.z)))); c.closePath();
  c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 14; c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 6; c.stroke();
  c.fillStyle = '#111'; c.fillRect(mx(P[0].x) - 6, mz(P[0].z) - 2, 12, 4);
}
function drawMini(dots, mctx = miniCtx) {
  mctx.clearRect(0, 0, 200, 200); mctx.drawImage(miniBase, 0, 0);
  for (const d of dots) {
    mctx.globalAlpha = d.a ?? 1;
    mctx.beginPath(); mctx.arc(mx(d.x), mz(d.z), d.r, 0, Math.PI * 2); mctx.fillStyle = d.c; mctx.fill();
    mctx.lineWidth = 2.5; mctx.strokeStyle = '#fff'; mctx.stroke();
  }
  mctx.globalAlpha = 1;
}

/* ---------------- 입력: 기울기 핸들 ---------------- */
let gotMotion = false, rawAngle = 0, neutral = null, tilt = 0;
let sensDeg = store.get('hr-sens', 35);
let invert = store.get('hr-invert', false);
let levelOn = store.get('hr-level', true);
let autoGas = store.get('hr-auto', false);
let vibOn = store.get('hr-vib', true);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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
addEventListener('keydown', (e) => { keys[e.key] = true; if (e.key === 'Escape') pauseGame(); });
addEventListener('keyup', (e) => { keys[e.key] = false; });

const pedal = { gas: false, brake: false };
function bindPedal(el, key) {
  const ids = new Set();
  const upd = () => { pedal[key] = ids.size > 0; el.classList.toggle('on', pedal[key]); };
  let ticked = false; // 아이폰: 페달을 누르거나 뗄 때 '톡' (화면을 만지는 순간에만 진동 허용)
  el.addEventListener('pointerdown', (e) => { ids.add(e.pointerId); el.setPointerCapture?.(e.pointerId); upd(); unlockAudio(); ticked = tapTick(); });
  el.addEventListener('pointerup', () => { if (!ticked) tapTick(); ticked = false; });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, (e) => { ids.delete(e.pointerId); upd(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPedal($('gas'), 'gas'); bindPedal($('brake'), 'brake');

/* ---------------- 진동 ---------------- */
// 안드로이드: navigator.vibrate. 아이폰은 웹 진동 기능이 없고, 화면을 만지는 순간에만 숨은 스위치로 짧은 '톡'을 낼 수 있다 (iOS 18 이상).
let lastBuzz = 0, iosSw = null;
const canVib = typeof navigator.vibrate === 'function';
function iosTick() {
  try {
    if (!iosSw) {
      const l = document.createElement('label'); l.style.cssText = 'position:fixed;left:-200px;top:0;opacity:0;pointer-events:none';
      const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i);
      document.body.appendChild(l); iosSw = l;
    }
    iosSw.click();
  } catch {}
}
function tapTick() { // 터치 이벤트 안에서 부름. 실제로 '톡'을 시도했으면 true
  if (!vibOn || canVib) return false;
  if (navigator.userActivation && !navigator.userActivation.isActive) return false;
  iosTick(); return true;
}
function buzz(ms, force = false) {
  if (!vibOn) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return; // 화면을 한 번도 안 눌렀으면 브라우저가 막음
  const now = performance.now(), gap = canVib ? ms + 35 : 160;
  if (!force && now - lastBuzz < gap) return;
  lastBuzz = now;
  if (canVib) { try { navigator.vibrate(Math.max(25, ms)); } catch {} return; } // 너무 짧으면 폰이 무시함
  if (!navigator.userActivation || navigator.userActivation.isActive) iosTick(); // 아이폰은 터치 순간에만 됨
}

/* ---------------- 소리 ---------------- */
let ac = null, eng = null, music = null;
const MUSIC_VOL = 0.4;
let musicOn = store.get('hr-music', true);
const mus = (fn, ...a) => { try { music?.[fn](...a); } catch {} };
function unlockAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    eng = { mine: createEngine(ac, ac.destination), near: createEngine(ac, ac.destination) };
    try { music = createMusic(ac); music.volume(musicOn ? MUSIC_VOL : 0); } catch {}
    // 잡음 (관중 함성·빗소리)
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseSrc = () => { const n = ac.createBufferSource(); n.buffer = buf; n.loop = true; n.start(); return n; };
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 850; bp.Q.value = 0.8;
    const crowdG = ac.createGain(); crowdG.gain.value = 0;
    const lfo = ac.createOscillator(), lfoG = ac.createGain(); lfo.frequency.value = 3.3; lfoG.gain.value = 0.35; // 웅성웅성
    const mod = ac.createGain(); mod.gain.value = 0.65;
    lfo.connect(lfoG); lfoG.connect(mod.gain); lfo.start();
    noiseSrc().connect(bp); bp.connect(mod); mod.connect(crowdG); crowdG.connect(ac.destination);
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const rainG = ac.createGain(); rainG.gain.value = 0;
    noiseSrc().connect(hp); hp.connect(rainG); rainG.connect(ac.destination);
    // 바람·노면 소리: 빠를수록 커지고, 길 밖에서는 낮게 우르릉
    const wF = ac.createBiquadFilter(), windG = ac.createGain(); wF.type = 'bandpass'; wF.frequency.value = 400; wF.Q.value = 0.5; windG.gain.value = 0;
    noiseSrc().connect(wF); wF.connect(windG); windG.connect(ac.destination);
    // 타이어 끼익: 고무가 아스팔트에 끌리는 소리 = 잡음을 아주 좁은 대역 여러 개(배음)로 걸러 '끼이익' 음을 만들고,
    // 음높이가 불규칙하게 흔들리고(떨림), 소리 크기가 빠르게 떨리게(드르륵) 한다
    const sqIn = noiseSrc();
    const sqG = ac.createGain(); sqG.gain.value = 0;
    const sqHP = ac.createBiquadFilter(); sqHP.type = 'highpass'; sqHP.frequency.value = 300;
    const flut = ac.createGain(); flut.gain.value = 0.75; // 드르륵 떨림
    const fl = ac.createOscillator(), flG = ac.createGain(); fl.type = 'triangle'; fl.frequency.value = 27; flG.gain.value = 0.25; fl.connect(flG); flG.connect(flut.gain); fl.start();
    sqG.connect(flut); flut.connect(sqHP); sqHP.connect(ac.destination);
    // 느린 불규칙 흔들림 (음높이 ±)
    const wb = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate), wd = wb.getChannelData(0);
    { let a = 0, b = Math.random() * 2 - 1; const seg = Math.floor(ac.sampleRate * 0.11); for (let i = 0; i < wd.length; i++) { if (i % seg === 0) { a = b; b = Math.random() * 2 - 1; } const u = (i % seg) / seg; wd[i] = a + (b - a) * (u * u * (3 - 2 * u)); } }
    const wob = ac.createBufferSource(); wob.buffer = wb; wob.loop = true; const wobG = ac.createGain(); wobG.gain.value = 45; wob.connect(wobG); wob.start();
    const sqF = [];
    for (const [f, q, g] of [[540, 26, 13], [1080, 30, 7], [1620, 34, 3], [2160, 38, 1.2], [800, 3, 0.4]]) {
      const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
      const gg = ac.createGain(); gg.gain.value = g;
      sqIn.connect(b); b.connect(gg); gg.connect(sqG); wobG.connect(b.detune); sqF.push([b, f]);
    }
    Object.assign(eng, { wF, windG, crowdG, bp, rainG, sqG, sqF });
  } catch { ac = null; }
}
function crowdSound(near, excite) {
  if (!eng?.crowdG) return;
  const t = ac.currentTime;
  eng.crowdG.gain.setTargetAtTime(near * (0.03 + excite * 0.16), t, 0.15);
  eng.bp.frequency.setTargetAtTime(700 + excite * 500, t, 0.2);
}
function weatherSound(on) { if (eng?.rainG) eng.rainG.gain.setTargetAtTime(on && WX[wx].rain ? 0.035 : 0, ac.currentTime, 0.3); }
function squealSound(level, v) {
  if (!eng?.sqG) return;
  const t = ac.currentTime;
  const on = level > 0.08 && v > 8;
  eng.sqG.gain.setTargetAtTime(on ? Math.min(0.13, 0.035 + level * 0.11) : 0, t, on ? 0.04 : 0.09);
  const k = 0.9 + Math.min(1, level) * 0.16 + Math.min(1, v / 60) * 0.06; // 세게 미끄러질수록·빠를수록 살짝 높게
  for (const [b, f] of eng.sqF) b.frequency.setTargetAtTime(f * k, t, 0.12);
}
const ENG_VOL = 0.13;
// 소리용 회전수: 변속하면 실제 차처럼 조금만 떨어진다 (계기판 눈금은 rpmOf 그대로)
function revOf(v, st) { const x = (rpmOf(v, st) - 0.3) / 0.7; return gearOf(v, st) === 1 ? 0.06 + 0.94 * x : 0.5 + 0.5 * x; }
let blipT = -1, nearCar = null, nearD = 0;
function engineSound(c, gas, on, rev = null) {
  if (!eng?.mine) return;
  const t = ac.currentTime;
  if (blipT >= 0) return; // 차고에서 소리 들려주는 중
  eng.mine.set(on ? c.shape : 0, on ? rev ?? revOf(c.v, c.st) : 0, gas ? 1 : 0, on ? ENG_VOL * (viewOut ? 1 : 0.85) : 0);
  if (eng.windG) {
    const off = on && Math.abs(c.lat) > HALF + CURB, k = on ? Math.min(1, c.v / 58) : 0;
    eng.windG.gain.setTargetAtTime(off ? 0.12 * Math.min(1, c.v / 15) : 0.05 * k * k, t, 0.15); eng.wF.frequency.setTargetAtTime(off ? 130 : 350 + 500 * k, t, 0.15);
  }
  // 가장 가까운 상대 차: 다가오면 커지고, 지나가면 음이 낮아진다
  let best = null, bd = 45;
  if (on) for (const o of cars) { if (o === c || o.v < 1) continue; const d = Math.hypot(o.x - c.x, o.z - c.z) * (o === nearCar ? 0.8 : 1); if (d < bd) { bd = d; best = o; } }
  if (!best) { eng.near.set(0, 0, 0, 0); nearCar = null; return; }
  const d = Math.hypot(best.x - c.x, best.z - c.z), dv = best === nearCar ? clamp((d - nearD) * 60, -40, 40) : 0; nearCar = best; nearD = d;
  eng.near.set(best.shape || 0, revOf(best.v, best.st), 1, ENG_VOL * 0.6 * (1 - Math.min(1, d / 45)) ** 1.5, clamp(1 - dv / 340, 0.88, 1.12));
}
// 차고에서 차를 고르면 '부웅' 하고 그 차 소리를 들려준다
function engineBlip(shape) {
  if (!eng?.mine) return;
  clearInterval(blipT); const t0 = performance.now();
  blipT = setInterval(() => {
    const t = (performance.now() - t0) / 1000, up = t < 0.55 ? t / 0.55 : t < 0.95 ? 1 - (t - 0.55) / 0.4 * 0.6 : t < 1.6 ? 0.4 + (t - 0.95) / 0.65 * 0.6 : Math.max(0.03, 1 - (t - 1.6) / 0.7);
    if (t > 2.6 || (state !== 'home')) { clearInterval(blipT); blipT = -1; eng.mine.set(shape, 0, 0, 0); return; }
    eng.mine.set(shape, up * 0.92, t < 0.55 || (t > 0.95 && t < 1.6) ? 1 : 0, ENG_VOL * 1.1);
  }, 25);
}
function beep(freq, dur = 0.18, vol = 0.12) {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + dur + 0.02);
}

/* ---------------- 차 물리 ---------------- */
const GRIP = 22;
const GEARS = [0, 11, 20, 29, 38, 47, 99];
const gv = (v, st) => v * 57 / ((st?.kmh || 190) / 3.6); // 차마다 자기 최고 속도에서 6단 끝까지 돈다
function gearOf(v0, st = me.st) { const v = gv(v0, st); let g = 1; while (g < 6 && v > GEARS[g]) g++; return g; }
function rpmOf(v0, st = me.st) { const v = gv(v0, st), g = gearOf(v0, st), lo = GEARS[g - 1], hi = Math.min(GEARS[g], 60); return 0.3 + 0.7 * Math.min(1, (v - lo) / (hi - lo)); }

function newCar(o) {
  return Object.assign({ x: 0, z: 0, h: 0, v: 0, idx: 0, lat: 0, steer: 0, slip: 0, laps: [], half: false,
    crossed: false, lapStart: 0, rollStart: true, done: false, finishT: null, prog: 0, offT: 0, sv: 0, da: 0, lgS: 0, camH: 0, shape: 0 }, o);
}
const me = newCar({ name: '나', color: store.get('hr-color', '#e8402a'), me: true, shape: myShape, st: statOf(myShape) });
let cars = [me];

function placeCar(c, metersBack, lat, rollStart) {
  const k = (N - Math.round(metersBack / SEG) + N) % N;
  c.x = P[k].x + R[k].x * lat; c.z = P[k].z + R[k].z * lat; c.h = headingOf(T[k]);
  Object.assign(c, { v: 0, idx: k, lat, steer: 0, slip: 0, laps: [], half: false, crossed: false, lapStart: 0,
    rollStart, done: false, finishT: null, offT: 0, sv: 0, da: 0, lgS: 0, camH: c.h });
  c.prog = k - N;
}

function nearest(c) {
  let best = Infinity, bi = c.idx;
  for (let d = -40; d <= 40; d++) {
    const i = (c.idx + d + N) % N; const dx = P[i].x - c.x, dz = P[i].z - c.z; const dd = dx * dx + dz * dz;
    if (dd < best) { best = dd; bi = i; }
  }
  if (best > 60 * 60) for (let i = 0; i < N; i++) { const dx = P[i].x - c.x, dz = P[i].z - c.z; const dd = dx * dx + dz * dz; if (dd < best) { best = dd; bi = i; } }
  const prev = c.idx; c.idx = bi;
  c.lat = (c.x - P[bi].x) * R[bi].x + (c.z - P[bi].z) * R[bi].z;
  return { prev, cur: bi };
}

function steerInput() {
  const max = (sensDeg * Math.PI) / 180;
  let s = tilt / max;
  if (Math.abs(tilt) < 0.025) s = 0;
  s = clamp(s, -1, 1);
  return Math.sign(s) * Math.pow(Math.abs(s), 1.25);
}

function physics(c, dt, gasOn, brakeOn, s) {
  const st = c.st || SHAPES[0].st;
  const off = Math.abs(c.lat) > HALF + CURB;
  const vmax = off ? 19 * st.off : 58 * st.top;
  if (gasOn) c.v += 15 * st.acc * Math.max(0, 1 - Math.pow(c.v / vmax, 1.6)) * dt;
  if (brakeOn) c.v -= 30 * dt;
  c.v -= (1.2 + 0.0008 * c.v * c.v) * dt;
  if (off && c.v > vmax) c.v -= 20 * dt;
  c.v = Math.max(0, c.v);
  const ang = (s * 0.6 * st.turn) / (1 + c.v / (9 * st.turn));
  let yaw = (c.v * Math.tan(ang)) / 2.6;
  const grip = (off ? 12 * Math.min(1.3, st.off) : GRIP * st.grip) * (wGrip < 1 ? wGrip * st.rain : 1);
  c.slip = 0;
  if (c.v > 1 && Math.abs(yaw * c.v) > grip) {
    const lim = grip / c.v; c.slip = Math.min(1, (Math.abs(yaw) - lim) / lim);
    yaw = Math.sign(yaw) * lim; c.v -= 8 * c.slip * dt;
  }
  // 커브에서 밀림: 옆으로 쏠리는 힘이 한계에 가까우면 바깥으로 미끄러진다
  const lg = (yaw * c.v) / grip; // -1..1 (오른쪽 커브 +)
  const pre = Math.max(0, Math.abs(lg) - 0.62) / 0.38;
  const k = Math.min(1, dt * 3), sgn = Math.sign(yaw);
  c.sv += (-sgn * (pre * 1.4 + c.slip * 4.5) * Math.min(1, c.v / 18) - c.sv) * k;
  c.da += (sgn * (pre * 0.05 + c.slip * 0.32) - c.da) * Math.min(1, dt * 4); // 차 머리가 안쪽으로 돌아감 (보이는 것만)
  c.lgS += (lg - c.lgS) * Math.min(1, dt * 5);
  c.h -= yaw * dt;
  c.x += -Math.sin(c.h) * c.v * dt + Math.cos(c.h) * c.sv * dt;
  c.z += -Math.cos(c.h) * c.v * dt - Math.sin(c.h) * c.sv * dt;
  const r = nearest(c);
  if (TRK.city && Math.abs(c.lat) > WALL - 1) { // 도심 방호벽: 긁으며 느려지고 차 머리가 길 방향으로
    const o = Math.sign(c.lat) * (WALL - 1), i = c.idx;
    c.x = P[i].x + R[i].x * o; c.z = P[i].z + R[i].z * o; c.lat = o; c.sv = 0;
    c.v *= Math.max(0, 1 - dt * 2.2);
    const dh = Math.atan2(Math.sin(headingOf(T[i]) - c.h), Math.cos(headingOf(T[i]) - c.h)); c.h += dh * Math.min(1, dt * 6);
    c.wallT = 0.25;
  }
  if (TRK.coast && c.x < coastX(c.z) + 1.5) { // 바다로는 못 들어감 (모래사장 끝에서 막힘)
    c.x = coastX(c.z) + 1.5; c.v *= Math.max(0, 1 - dt * 2.5); c.sv = 0; nearest(c);
  }
  if (Math.abs(c.lat) > 30) { // 보이지 않는 벽
    const o = Math.sign(c.lat) * 30, i = c.idx;
    c.x = P[i].x + R[i].x * o; c.z = P[i].z + R[i].z * o; c.v *= 0.5; c.lat = o;
  }
  return r;
}

// 출발선 통과 / 랩 완료 판정. 반환: 'start' | 'lap' | null
function lapCheck(c, prev, cur, t) {
  let ev = null;
  if (cur > N * 0.45 && cur < N * 0.55) c.half = true;
  if (prev > N * 0.9 && cur < N * 0.1) {
    if (!c.crossed) { c.crossed = true; if (c.rollStart) c.lapStart = t; ev = 'start'; }
    else if (c.half) { const lt = t - c.lapStart; c.laps.push(lt); c.lapStart = t; c.half = false; ev = 'lap'; }
  } else if (prev < N * 0.1 && cur > N * 0.9 && c.crossed && !c.laps.length && !c.half) c.crossed = false;
  c.prog = (c.laps.length - (c.crossed ? 0 : 1)) * N + cur;
  return ev;
}

/* ---------------- 컴퓨터 차 ---------------- */
// 코너마다 낼 수 있는 속도를 미리 계산 (브레이크 거리까지 반영)
const VT = new Float32Array(N);
{
  for (let i = 0; i < N; i++) {
    const a = T[(i - 6 + N) % N], b = T[(i + 6) % N];
    const ang = Math.abs(Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z));
    const k = ang / (12 * SEG);
    VT[i] = Math.min(75, Math.sqrt((GRIP * 0.92) / Math.max(k, 1e-5)));
  }
  for (let pass = 0; pass < 2; pass++) for (let i = N - 1; i >= 0; i--) {
    const j = (i + 1) % N; VT[i] = Math.min(VT[i], Math.sqrt(VT[j] * VT[j] + 2 * 20 * SEG));
  }
}
const AI_SET = [
  { name: '번개', color: '#22357a' }, { name: '바람', color: '#f2c230' }, { name: '불꽃', color: '#ff8700' },
  { name: '초록별', color: '#04573a' }, { name: '하늘매', color: '#00d2be' },
  { name: '눈송이', color: '#f4f4f4' }, { name: '그림자', color: '#2b2f36' },
];
const DIFF = [[0.68, 0.76], [0.78, 0.87], [0.88, 0.96]];
const DIFF_NAME = ['쉬움', '보통', '어려움'];
let diff = store.get('hr-diff', 1);
let ais = [];
const aiMeshes = AI_SET.map((a) => makeCarMesh(a.color));
const ghostMesh = makeCarMesh('#7fd4ff', true); ghostMesh.renderOrder = 5;

function aiBrain(skill, base) { return { skill, base, lane: base, hold: 0, think: Math.random() * 0.25, wob: 0, follow: null }; }
function buildAI() {
  const [lo, hi] = DIFF[diff];
  ais = AI_SET.map((a, i) => newCar({ ...a, mesh: aiMeshes[i],
    ai: aiBrain(lo + ((hi - lo) * (i + Math.random() * 0.8)) / AI_SET.length, ((i % 3) - 1) * 2.6) }));
  aiMeshes.forEach((m, i) => { const sh = season?.on ? season.shapes[i] : Math.floor(Math.random() * SHAPES.length); restyleCar(m, AI_SET[i].color, sh); ais[i].shape = sh; ais[i].st = statOf(sh); });
}

function aiControl(c, dt, list) {
  const A = c.ai;
  A.think -= dt;
  if (A.think <= 0) {
    A.think = 0.25;
    A.wob = (Math.random() - 0.5) * 0.06;
    let block = null, bd = Infinity;
    for (const o of list) {
      if (o === c) continue;
      const dm = (o.prog - c.prog) * SEG;
      if (dm > 0 && dm < 14 + c.v * 0.35 && Math.abs(o.lat - c.lat) < 2.6 && dm < bd) { block = o; bd = dm; }
    }
    A.follow = block && bd < 9 ? block : null;
    if (block && block.v < c.v + 3) {
      A.lane = clamp(block.lat > 0 ? block.lat - 3.8 : block.lat + 3.8, -HALF + 1.4, HALF - 1.4); A.hold = 2.5;
    } else if ((A.hold -= 0.25) <= 0) A.lane += (A.base - A.lane) * 0.3;
  }
  const look = Math.max(2, Math.round((7 + c.v * 0.45) / SEG)), j = (c.idx + look) % N;
  const tx = P[j].x + R[j].x * A.lane, tz = P[j].z + R[j].z * A.lane;
  const d = wrap(Math.atan2(-(tx - c.x), -(tz - c.z)) - c.h);
  const s = clamp(-d * 3 + A.wob, -1, 1);
  const cst = c.st || SHAPES[0].st, gEff = cst.grip * (wGrip < 1 ? wGrip * cst.rain : 1);
  let vt = Math.min(58 * cst.top, VT[(c.idx + Math.round((4 + c.v * 0.25) / SEG)) % N] * Math.sqrt(gEff) * (gEff < 1 ? 0.98 : 1)) * A.skill;
  if (c.done) vt = Math.min(vt, 22);
  if (A.follow) vt = Math.min(vt, A.follow.v * 0.97);
  return { gas: c.v < vt - 0.3, brake: c.v > vt + 1.5, s };
}

// 자동 가속용 목표 속도: 컴퓨터 차와 같은 커브 속도표(조금 더 과감하게)
function autoSpeed(c) {
  const cst = c.st || SHAPES[0].st, gEff = cst.grip * (wGrip < 1 ? wGrip * cst.rain : 1);
  return Math.min(58 * cst.top, VT[(c.idx + Math.round((4 + c.v * 0.3) / SEG)) % N] * Math.sqrt(gEff) * 1.03);
}

// 퀄리파잉: 컴퓨터 차는 혼자 한 바퀴를 실제로 달려 본 기록을 쓴다
function aiQualiTime(c) {
  const t0 = newCar({ ai: aiBrain(c.ai.skill, 0), st: c.st });
  placeCar(t0, 60, 0, true);
  const dt = 1 / 60; let t = 0;
  while (t < 180) {
    const k = aiControl(t0, dt, [t0]);
    const { prev, cur } = physics(t0, dt, k.gas, k.brake, k.s);
    t += dt;
    if (lapCheck(t0, prev, cur, t) === 'lap') return t0.laps[0] * (1 + (Math.random() - 0.4) * 0.012);
  }
  return 999;
}

// 부딪힘: 차마다 앞/뒤 원 2개로 간단히
let bumpT = 0;
function collide(list) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (Math.abs(a.x - b.x) > 6 || Math.abs(a.z - b.z) > 6) continue;
    const afx = -Math.sin(a.h), afz = -Math.cos(a.h), bfx = -Math.sin(b.h), bfz = -Math.cos(b.h);
    for (const sa of [-1.05, 1.05]) for (const sb of [-1.05, 1.05]) {
      const ax = a.x + afx * sa, az = a.z + afz * sa, bx = b.x + bfx * sb, bz = b.z + bfz * sb;
      const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
      if (d >= 2.0 || d < 1e-4) continue;
      const ma = a.st?.mass || 1, mb = b.st?.mass || 1, ka = mb / (ma + mb), kb = ma / (ma + mb); // 무거운 차는 덜 밀림
      const push = 2.0 - d, nx = dx / d, nz = dz / d;
      a.x -= nx * push * ka; a.z -= nz * push * ka; b.x += nx * push * kb; b.z += nz * push * kb;
      const back = a.prog < b.prog ? a : b, front = back === a ? b : a;
      if (back.v > front.v) { const dv = back.v - front.v, kf = (back.st?.mass || 1) / ((front.st?.mass || 1) + (back.st?.mass || 1)); back.v -= dv * 0.6 * (1 - kf * 0.5); front.v += dv * 0.5 * kf; }
      if (a.me || b.me) bumpT = 0.2;
      a.bumpT = b.bumpT = 0.2;
    }
  }
}

/* ---------------- 유령 차 ---------------- */
let ghost = null; // { t, p:[x10,z10,h100,...], name, tAt }
let rec = [];
function prepGhost(g) {
  if (!g || !g.p || g.p.length < 30) return null;
  const n = g.p.length / 3, tAt = new Float32Array(N).fill(-1);
  const tmp = newCar({}); tmp.idx = 0;
  for (let s = 0; s < n; s++) {
    tmp.x = g.p[s * 3] / 10; tmp.z = g.p[s * 3 + 1] / 10;
    if (s === 0) { let best = Infinity; for (let i = 0; i < N; i++) { const d = (P[i].x - tmp.x) ** 2 + (P[i].z - tmp.z) ** 2; if (d < best) { best = d; tmp.idx = i; } } }
    else nearest(tmp);
    if (tAt[tmp.idx] < 0) tAt[tmp.idx] = s * 0.1;
  }
  let lastT = 0;
  for (let i = 0; i < N; i++) { if (tAt[i] < 0) tAt[i] = lastT; else lastT = tAt[i]; }
  return { ...g, n, tAt };
}
function ghostPose(g, t) {
  const f = t / 0.1, i = Math.floor(f);
  if (i < 0 || i >= g.n - 1) return null;
  const k = f - i, a = i * 3, b = a + 3, p = g.p;
  let dh = p[b + 2] / 100 - p[a + 2] / 100; dh = wrap(dh);
  return { x: (p[a] + (p[b] - p[a]) * k) / 10, z: (p[a + 1] + (p[b + 1] - p[a + 1]) * k) / 10, h: p[a + 2] / 100 + dh * k };
}
const localGhost = () => store.get('hr-ghost' + TRACK_ID, null);

/* ---------------- 게임 상태 ---------------- */
let state = 'home';     // home | calib | lights | race | paused | done
let mode = 'tt';        // tt(기록 도전) | quali | race
let raceT = 0, wrongT = 0;
const LAPS = 3, RACE_LAPS = 3;
const racing = () => mode === 'race' || mode === 'online'; // 여러 대가 순위를 다투는 모드
let bestLap = store.get('hr-bestlap' + TRACK_ID, null);
let myName = store.get('hr-name', '');
let wins = store.get('hr-wins', 0);
let quali = [];        // [{car, t}]
let gridOrder = [];
let newBestThisRun = false;
const fmt = (t) => { if (t == null || !isFinite(t)) return '--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const FAST = new URLSearchParams(location.search).has('fast');

function showOnly(id) {
  for (const k of ['home', 'calib', 'pause', 'result', 'board', 'party', 'garage', 'online', 'tracks']) $(k).classList.toggle('hide', k !== id);
}
function setMsg(text, ms = 1200, small = false) {
  const m = $('msg'); m.textContent = text; m.classList.toggle('small', small); m.classList.add('on');
  clearTimeout(setMsg.t); setMsg.t = setTimeout(() => m.classList.remove('on'), ms);
}
function trackSvg(i) { // 트랙 모양 작은 지도
  const t = TRACKS[i];
  if (!t.svg) {
    const p = new THREE.CatmullRomCurve3(t.ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal').getSpacedPoints(110), xs = p.map((v) => v.x), zs = p.map((v) => v.z);
    const x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0, k = 88 / Math.max(w, h), f = (v) => `${(6 + (v.x - x0) * k + (88 - w * k) / 2).toFixed(1)},${(6 + (v.z - z0) * k + (88 - h * k) / 2).toFixed(1)}`;
    t.svg = `<svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${p.map(f).join(' ')}" fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/><circle cx="${f({ x: 0, z: 0 }).split(',')[0]}" cy="${f({ x: 0, z: 0 }).split(',')[1]}" r="6.5" fill="#e8402a"/></svg>`;
  }
  return t.svg;
}
function refreshHome() {
  const bits = [];
  bits.push(`<div><small>최고 랩 · ${TRK.name}</small><b>${bestLap ? fmt(bestLap) : '--:--'}</b></div>`);
  bits.push(`<div><small>우승</small><b>${wins}</b></div>`);
  if (season && season.round > 0 && season.round < SEASON_N) bits.push(`<div><small>시즌</small><b>${season.round}/${SEASON_N}</b></div>`);
  $('homeBest').innerHTML = bits.join('');
  $('seasonSub').textContent = season && season.round > 0 && season.round < SEASON_N ? `${season.round}/${SEASON_N}경기 · 내 점수 ${season.pts[ME_KEY]}점` : `${SEASON_N}경기 · 점수 모아 챔피언`;
  for (const b of $('diffSeg').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.d === diff);
  $('trackBtn').innerHTML = `${trackSvg(trackIdx)}<b>${TRK.name}</b><small>${trackIdx + 1}/${TRACKS.length} · 바꾸기</small>`;
}

const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
async function askSensors() {
  let perm = null;
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') perm = DeviceMotionEvent.requestPermission();
  } catch {}
  try {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  } catch {}
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {}
  if (perm) { try { await timeout(perm, 8000); } catch {} }
}

let calibTimer = null;
function calibrate(done, title = '폰을 핸들처럼 똑바로 잡아 주세요') {
  state = 'calib'; showOnly('calib'); $('calibTitle').textContent = title;
  if (music && music.level < 1) mus('set', 0);
  let n = 3; $('count').textContent = n;
  clearInterval(calibTimer);
  calibTimer = setInterval(() => {
    n--;
    if (n > 0) { $('count').textContent = n; return; }
    clearInterval(calibTimer);
    if (gotMotion) { neutral = rawAngle; tilt = 0; }
    showOnly(null); done();
  }, FAST ? 30 : 800);
}

function showDriveUI() {
  $('hud').classList.remove('hide'); $('pedals').classList.remove('hide');
  $('hPos').classList.toggle('hide', !racing());
  $('hDelta').classList.add('hide');
  for (const a of aiMeshes) a.visible = false;
  ghostMesh.visible = false;
}

// ⏱ 기록 도전
function startTT(g) {
  mode = 'tt'; cars = [me]; placeCar(me, 60, 0, true); raceT = 0; rec = []; newBestThisRun = false;
  ghost = prepGhost(g !== undefined ? g : localGhost());
  showDriveUI(); const w = pickWeather();
  calibrate(() => { state = 'race'; mus('hit'); setMsg(ghost ? `${w.name} · 👻 ${ghost.name || '내 최고 기록'} 유령과 달려요` : `${w.name} · 출발선을 지나면 기록 시작`, 2000, true); });
}

// 🏁 리얼 레이싱: 퀄리파잉
function startQuali() {
  mode = 'quali'; const w = pickWeather(); buildAI(); cars = [me]; placeCar(me, 60, 0, true); raceT = 0; rec = []; ghost = null; newBestThisRun = false;
  showDriveUI();
  quali = ais.map((c) => ({ car: c, t: aiQualiTime(c) }));
  calibrate(() => { state = 'race'; mus('hit'); setMsg(`${season?.on ? `시즌 ${season.round + 1}라운드 · ` : ''}${w.name} · 퀄리파잉 · 한 바퀴 기록`, 2000, true); }, '퀄리파잉 · 핸들을 똑바로 잡아 주세요');
}
function qualiDone(t) {
  state = 'done'; mus('finish', false);
  const all = [...quali.filter((q) => !q.car.me), { car: me, t }].sort((a, b) => a.t - b.t);
  quali = all; gridOrder = all.map((q) => q.car);
  const pos = gridOrder.indexOf(me) + 1;
  setMsg('퀄리파잉 끝!', 1000, true);
  setTimeout(() => {
    openResult({
      title: '퀄리파잉 결과', time: fmt(t), sub: `결승 출발 순서 <b>${pos}번째</b>`,
      rows: all.map((q, i) => ({ rk: i + 1, name: q.car.me ? myLabel() : q.car.name, color: q.car.color, val: fmt(q.t), gap: i ? `+${(q.t - all[0].t).toFixed(2)}` : '', me: q.car.me })),
      main: ['🏁 결승 출발', startFinal], alt: season?.on ? null : ['퀄리파잉 다시 하기', startQuali],
    });
  }, FAST ? 0 : 1100);
}

// 🏁 결승
function startFinal() {
  mode = 'race'; raceT = 0; ghost = null;
  cars = gridOrder.slice();
  cars.forEach((c, k) => {
    placeCar(c, 10 + k * 7, k % 2 ? 3.4 : -3.4, false);
    if (c.ai) { c.ai.lane = c.ai.base = c.lat; c.ai.hold = 0; }
  });
  showDriveUI();
  for (const c of cars) if (c.mesh) c.mesh.visible = true;
  calibrate(() => startLights(), '결승 · 핸들을 똑바로 잡아 주세요');
}
function startLights() {
  state = 'lights';
  const L = $('lights'), dots = L.querySelectorAll('i');
  dots.forEach((d) => d.classList.remove('on')); L.classList.remove('hide');
  let n = 0; const stepMs = FAST ? 20 : 750;
  const iv = setInterval(() => {
    if (n < 5) { dots[n].classList.add('on'); beep(440, 0.15); buzz(25, true); n++; return; }
    clearInterval(iv);
    setTimeout(() => {
      dots.forEach((d) => d.classList.remove('on'));
      beep(880, 0.35, 0.15); buzz(90, true);
      state = 'race'; raceT = 0; setMsg('출발!', 900); mus('hit'); if (mode === 'party') partyGo();
      setTimeout(() => L.classList.add('hide'), 700);
    }, FAST ? 10 : 500 + Math.random() * 900);
  }, stepMs);
}

function positionOf(c) {
  let p = 1;
  for (const o of cars) {
    if (o === c) continue;
    if (o.done && (!c.done || o.finishT < c.finishT)) p++;
    else if (!o.done && !c.done && o.prog > c.prog) p++;
  }
  return p;
}
function raceDone() {
  state = 'done';
  const order = cars.map((c) => {
    let t = c.finishT;
    if (!c.done) t = raceT + ((RACE_LAPS * N - c.prog) * SEG) / Math.max(c.v, 25);
    return { c, t };
  }).sort((a, b) => a.t - b.t);
  const pos = order.findIndex((o) => o.c === me) + 1;
  if (pos === 1) { wins++; store.set('hr-wins', wins); }
  mus('finish', pos === 1);
  cheer(1);
  setMsg(pos === 1 ? '🏆 우승!' : `🏁 ${pos}위`, 1400);
  buzz(pos === 1 ? 200 : 80, true);
  const rows = order.map((o, i) => ({ rk: i + 1, name: o.c.me ? myLabel() : o.c.name, color: o.c.color, val: fmt(o.t), gap: i ? `+${(o.t - order[0].t).toFixed(2)}` : '', me: o.c.me }));
  const sub = `${DIFF_NAME[diff]} · ${RACE_LAPS}바퀴 · 최고 랩 ${fmt(Math.min(...me.laps))}`;
  const title = pos === 1 ? '🏆 우승!' : `결승 ${pos}위`;
  const show = season?.on ? () => seasonAfterRace(order.map((o) => o.c), rows, title, sub)
    : () => openResult({ title, time: fmt(me.finishT), sub, rows,
      main: ['퀄리파잉부터 다시', startQuali], alt: ['같은 출발 순서로 결승 다시', startFinal] });
  setTimeout(() => podiumShow(order.slice(0, 3).map((o) => o.c), season?.on ? `${season.round + 1}라운드 포디움` : '포디움', show), FAST ? 0 : 2200);
}

/* ---------------- 시즌 (5경기) ---------------- */
const SEASON_N = 5, POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
const gpName = (t) => (t === 0 ? '봄' : TRACKS[t].name) + ' 그랑프리';
const roundTrack = (r) => (season?.tracks || [0, 2, 1, 3, 4])[r] ?? 0; // 라운드마다 달리는 트랙 (TRACKS 번호). 예전에 시작한 시즌은 예전 순서
const roundName = (r) => gpName(roundTrack(r));
function drawTracks() { // 전체 트랙 중에서 겹치지 않게 5개 뽑기
  const a = TRACKS.map((_, i) => i);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, SEASON_N);
}
let season = store.get('hr-season', null); // { on, round(끝낸 경기 수), shapes[], pts{키:점수}, wins{}, diff }
if (season) season.on = false;
const ME_KEY = '__me';
const keyOf = (c) => (c.me ? ME_KEY : c.name);
function seasonNew() {
  season = { on: true, round: 0, diff, tracks: drawTracks(), shapes: AI_SET.map(() => Math.floor(Math.random() * SHAPES.length)), pts: {}, wins: {} };
  for (const k of [ME_KEY, ...AI_SET.map((a) => a.name)]) { season.pts[k] = 0; season.wins[k] = 0; }
  store.set('hr-season', season);
}
function seasonTable(gain = {}) {
  const all = [{ k: ME_KEY, name: myLabel(), color: myColor, me: true }, ...AI_SET.map((a) => ({ k: a.name, name: a.name, color: a.color }))];
  all.sort((a, b) => (season.pts[b.k] || 0) - (season.pts[a.k] || 0) || (season.wins[b.k] || 0) - (season.wins[a.k] || 0) || (b.me ? 1 : 0) - (a.me ? 1 : 0));
  return all.map((r, i) => ({ rk: i + 1, name: r.name, color: r.color, val: `${season.pts[r.k] || 0}점`, gap: gain[r.k] ? `+${gain[r.k]}` : '', me: r.me, k: r.k }));
}
function seasonHome(resumed = false) { // 홈의 시즌 버튼: 이어 하기 / 새로 시작 (resumed: 트랙을 바꾸느라 새로 열린 뒤)
  if (!season || season.round >= SEASON_N) seasonNew();
  season.on = true; diff = season.diff; store.set('hr-diff', diff); refreshHome();
  if (season.round === 0 && !resumed) return seasonRound();
  const go = async () => { unlockAudio(); await askSensors(); seasonRound(); };
  openResult({ title: season.round ? `🏆 시즌 ${season.round}/${SEASON_N}경기 끝` : '🏆 새 시즌',
    sub: `다음: <b>${season.round + 1}라운드 · ${roundName(season.round)}</b> · ${DIFF_NAME[diff]}<br><small>이번 시즌: ${Array.from({ length: SEASON_N }, (_, r) => (r === season.round ? `<b>${TRACKS[roundTrack(r)].name}</b>` : TRACKS[roundTrack(r)].name)).join(' → ')}</small>`,
    rows2: season.round ? seasonTable() : null, rows2Title: '시즌 순위',
    main: [`▶ ${season.round + 1}라운드 시작`, go], alt: resumed ? null : ['새 시즌 처음부터', () => { seasonNew(); seasonRound(); }] });
  showOnly('result');
}
function seasonRound() {
  season.on = true;
  const t = roundTrack(season.round);
  if (t !== trackIdx) { // 다른 트랙: 그 트랙으로 새로 열고 이어서
    store.set('hr-season', season); store.set('hr-track', t); store.set('hr-resume', 'season');
    showOnly(null); setMsg(`${TRACKS[t].name} 트랙으로 이동 중…`, 3000, true);
    setTimeout(() => location.reload(), 300); return;
  }
  startQuali();
}
function seasonAfterRace(finishOrder, rows, title, sub) {
  const gain = {};
  finishOrder.forEach((c, i) => { const k = keyOf(c); gain[k] = POINTS[i] || 0; season.pts[k] = (season.pts[k] || 0) + gain[k]; });
  const wk = keyOf(finishOrder[0]); season.wins[wk] = (season.wins[wk] || 0) + 1;
  season.round++; store.set('hr-season', season);
  const tbl = seasonTable(gain), myRank = tbl.find((r) => r.me).rk;
  const last = season.round >= SEASON_N;
  const next = () => {
    if (!last) { seasonRound(); return; }
    // 시즌 끝: 종합 순위 위 세 명으로 시상식
    const top = tbl.slice(0, 3).map((r) => (r.me ? me : ais.find((a) => a.name === r.k)));
    const champ = tbl[0];
    if (champ.me) { wins++; store.set('hr-wins', wins); }
    podiumShow(top, '🏆 시즌 챔피언', () => {
      openResult({
        title: champ.me ? '🏆 시즌 챔피언!' : `시즌 종합 ${myRank}위`, time: `${season.pts[ME_KEY]}점`,
        sub: `${SEASON_N}경기 · 챔피언 <b>${esc(champ.name)}</b> (${season.pts[champ.k]}점)`,
        rows2: tbl, rows2Title: '시즌 최종 순위',
        main: ['새 시즌 시작', () => { seasonNew(); seasonRound(); }],
      });
      showOnly('result');
    });
  };
  openResult({ title: `${season.round}라운드 · ${title}`, time: `+${gain[ME_KEY]}점`, sub: `${roundName(season.round - 1)} · ${sub} · 시즌 ${myRank}위`,
    rows, rows2: tbl, rows2Title: `시즌 순위 (${season.round}/${SEASON_N})`,
    main: [last ? '🏆 시즌 시상식' : `▶ ${season.round + 1}라운드 · ${roundName(season.round)}`, next] });
  showOnly('result');
}

/* ---------------- 포디움 ---------------- */
const podium = (() => {
  const ip = 70, g = new THREE.Group();
  g.position.set(P[ip].x, 0, P[ip].z); g.rotation.y = headingOf(T[ip]);
  const blockMat = new THREE.MeshStandardMaterial({ color: '#f2f4f7', roughness: 0.5 });
  const tops = ['#e8b923', '#c7ccd3', '#c0793a'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, metalness: 0.7 }));
  const spots = [[0, 1.7], [-5.2, 1.15], [5.2, 0.7]]; // 1, 2, 3등 [x, 높이]
  spots.forEach(([x, h], i) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(5, h, 6.5), blockMat); b.position.set(x, h / 2, 0); g.add(b);
    const t = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.12, 6.6), tops[i]); t.position.set(x, h + 0.06, 0); g.add(t);
    const sz = Math.min(1.2, h * 0.8);
    const n = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), new THREE.MeshBasicMaterial({ transparent: true, map: canvasTex(128, 128, (c) => {
      c.fillStyle = ['#e8b923', '#9aa3ad', '#c0793a'][i]; c.beginPath(); c.arc(64, 64, 60, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = '900 84px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), 64, 70);
    }) }));
    n.position.set(x, h / 2, 3.26); g.add(n);
  });
  // 뒤 배경판
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 7), new THREE.MeshBasicMaterial({ map: canvasTex(1024, 360, (c, w, h) => {
    c.fillStyle = '#1d2433'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w / 32; x++) for (let y = 0; y < 2; y++) { c.fillStyle = (x + y) % 2 ? '#111' : '#fff'; c.fillRect(x * 32, y * 32, 32, 32); }
    c.fillStyle = '#ffcc00'; c.font = 'italic 900 120px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('HANDLE RACING', w / 2, 175);
    c.fillStyle = '#fff'; c.font = 'bold 54px sans-serif'; c.fillText('★  포디움  ★', w / 2, 292);
  }) }));
  wall.position.set(0, 4.2, -4.5); g.add(wall);
  for (const x of [-10, 10]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 8, 0.4), blockMat); p.position.set(x, 4, -4.5); g.add(p); }
  // 우승 트로피
  const cup = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.32, 0], [0.32, 0.08], [0.1, 0.16], [0.08, 0.5], [0.12, 0.56], [0.34, 0.7], [0.42, 1.05], [0.4, 1.1], [0, 1.0]].map(([x, y]) => new THREE.Vector2(x, y)), 24), tops[0]);
  cup.position.set(0, 1.76, 3.0); g.add(cup);
  // 시상대 조명 (밤에도 잘 보이게)
  for (const x of [-6, 6]) { const L = new THREE.PointLight('#fff4dc', 90, 26, 1.6); L.position.set(x, 7, 7); g.add(L); }
  // 꽃가루
  const CN = 420, conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.12), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), CN);
  const cs = [], col = new THREE.Color(), cc = ['#e8402a', '#ffcc00', '#1f8fff', '#22b35a', '#ffffff', '#ff7ac8', '#ff8700'];
  for (let i = 0; i < CN; i++) { cs.push({ x: 0, y: -1, z: 0, vy: 0, a: 0, sp: 0, ph: 0 }); conf.setColorAt(i, col.set(cc[i % cc.length])); }
  conf.frustumCulled = false; g.add(conf);
  g.visible = false; scene.add(g);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const spawn = (o, top) => { o.x = (Math.random() - 0.5) * 18; o.z = (Math.random() - 0.5) * 9 + 1; o.y = top ? 9 + Math.random() * 8 : Math.random() * 14; o.vy = 1.2 + Math.random() * 1.6; o.a = Math.random() * 6; o.sp = 2 + Math.random() * 5; o.ph = Math.random() * 6; };
  let on = false, t = 0;
  return {
    get on() { return on; },
    start(list) {
      on = true; t = 0; g.visible = true; cockpit.visible = false;
      list.forEach((c, i) => {
        const m = c && (c.me ? myMesh : c.mesh); if (!m) return;
        const [x, h] = spots[i]; v.set(x, h + 0.12, -0.4); g.localToWorld(v);
        m.position.copy(v); m.rotation.y = g.rotation.y + Math.PI + (i === 1 ? -0.25 : i === 2 ? 0.25 : 0);
        if (m.userData.body) m.userData.body.rotation.set(0, 0, 0);
        m.visible = true;
      });
      cs.forEach((o) => spawn(o, false));
    },
    stop() { on = false; g.visible = false; },
    frame(dt) {
      t += dt;
      for (let i = 0; i < CN; i++) {
        const o = cs[i]; o.y -= o.vy * dt; o.a += o.sp * dt; if (o.y < 0.05) spawn(o, true);
        e.set(o.a, o.a * 0.7, o.ph); q.setFromEuler(e); v.set(o.x + Math.sin(t * 1.3 + o.ph) * 0.6, o.y, o.z);
        m4.compose(v, q, one); conf.setMatrixAt(i, m4);
      }
      conf.instanceMatrix.needsUpdate = true;
      // 카메라: 앞에서 천천히 좌우로 돌며 다가간다
      rig.position.copy(g.position); rig.rotation.y = g.rotation.y;
      const a = Math.sin(t * 0.25) * 0.38, d = 17 - Math.min(4, t * 0.6), y = 3.4;
      camera.position.set(Math.sin(a) * d, y, Math.cos(a) * d);
      camera.rotation.set(-Math.atan2(y - 2.0, d), a, 0);
      camera.fov = 50; camera.updateProjectionMatrix();
    },
  };
})();
let podiumNext = null;
function podiumShow(list, title, next) {
  state = 'podium'; podiumNext = next;
  showOnly(null);
  $('hud').classList.add('hide'); $('pedals').classList.add('hide'); $('backBtn').classList.add('hide');
  for (const c of cars) if (c.mesh) c.mesh.visible = false;
  for (const a of aiMeshes) a.visible = false;
  myMesh.visible = false; ghostMesh.visible = false;
  podium.start(list);
  $('podTitle').textContent = title;
  $('podNames').innerHTML = [1, 0, 2].map((i) => (list[i] ? `<div class="pn p${i + 1}"><b>${i + 1}</b><i class="dot" style="background:${list[i].color}"></i>${esc(list[i].me ? myLabel() : list[i].name)}</div>` : '')).join('');
  $('podium').classList.remove('hide');
  cheer(1); buzz(list[0]?.me ? 220 : 60, true);
}
function podiumEnd() {
  if (!podium.on) return;
  podium.stop(); $('podium').classList.add('hide'); state = 'done';
  const n = podiumNext; podiumNext = null; n?.();
}
$('podOk').onclick = podiumEnd;

function ttDone() {
  state = 'done';
  const total = me.laps.reduce((a, b) => a + b, 0); cheer(1); mus('finish', newBestThisRun);
  setMsg('🏁 완주!', 900);
  setTimeout(() => openResult({
    title: '🏁 완주!', time: fmt(total), sub: me.laps.map((t, i) => `${i + 1}랩 ${fmt(t)}`).join(' · '),
    main: ['다시 달리기', () => startTT(ghost ? { t: ghost.t, p: ghost.p, name: ghost.name } : undefined)],
  }), FAST ? 0 : 900);
}

const myLabel = () => (myName || '나');
const tblHtml = (rows) => rows.map((r) => `<div class="row${r.me ? ' me' : ''}"><span class="rk">${r.rk}</span>
    <span class="nm"><i class="dot" style="background:${r.color}"></i>${esc(r.name)}</span><span>${r.val}</span><span class="gap">${r.gap || ''}</span></div>`).join('');
function openResult(o) {
  delete $('resSub').dataset.wait;
  $('resTitle').textContent = o.title; $('resTime').textContent = o.time || '';
  $('resSub').innerHTML = o.sub || '';
  $('resNew').classList.toggle('hide', !newBestThisRun);
  $('resNew').textContent = `🎉 새 최고 랩 ${fmt(bestLap)}!`;
  $('resTable').innerHTML = tblHtml(o.rows || []);
  $('resTable').classList.toggle('hide', !o.rows);
  $('resTable2').innerHTML = tblHtml(o.rows2 || []);
  $('resTable2').classList.toggle('hide', !o.rows2);
  $('resT2h').textContent = o.rows2Title || ''; $('resT2h').classList.toggle('hide', !o.rows2);
  $('resMain').textContent = o.main[0]; $('resMain').onclick = () => { showOnly(null); o.main[1](); };
  $('resAlt').classList.toggle('hide', !o.alt);
  if (o.alt) { $('resAlt').textContent = o.alt[0]; $('resAlt').onclick = () => { showOnly(null); o.alt[1](); }; }
  $('nameRow').classList.toggle('hide', !(newBestThisRun && !myName));
  $('nameIn').value = myName;
  $('rankNote').textContent = '';
  if (newBestThisRun && myName) sendRank();
  showOnly('result');
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- 순위표 ---------------- */
let rankMod = null;
const rank = () => (rankMod ||= import('./rank.js').then((m) => { m.useTrack(TRACK_ID); return m; }));
async function sendRank() {
  const g = localGhost();
  if (!bestLap || !myName) return;
  $('rankNote').textContent = '순위표에 올리는 중…';
  try {
    const r = await rank();
    const pos = await r.submit(myName, Math.round(bestLap * 1000), g ? JSON.stringify(g.p) : null);
    $('rankNote').textContent = pos ? `🏆 한 바퀴 순위표 ${pos}위` : '순위표에 올렸어요';
  } catch { $('rankNote').textContent = '순위표에 연결할 수 없어요 (인터넷 확인)'; }
}
$('nameOk').onclick = () => {
  const n = $('nameIn').value.trim().slice(0, 12);
  if (!n) { $('nameIn').focus(); return; }
  myName = n; store.set('hr-name', n); $('nameRow').classList.add('hide'); sendRank();
};
async function openBoard() {
  showOnly('board'); $('boardList').textContent = '불러오는 중…'; $('boardMe').textContent = '';
  try {
    const r = await rank();
    const { list, me: uid } = await r.board();
    if (!list.length) { $('boardList').textContent = '아직 기록이 없어요. 첫 번째 주인공이 되어 보세요!'; return; }
    $('boardList').innerHTML = list.map((e, i) => `<div class="row${e.uid === uid ? ' me' : ''}"><span class="rk">${i + 1}</span>
      <span class="nm">${esc(e.n)}</span><span>${fmt(e.t / 1000)}</span><button class="gh" data-u="${esc(e.uid)}" data-n="${esc(e.n)}" aria-label="유령과 달리기">👻</button></div>`).join('');
    const mine = list.findIndex((e) => e.uid === uid);
    $('boardMe').textContent = mine >= 0 ? `내 순위 ${mine + 1}위` : (myName ? '' : '기록 도전에서 최고 랩을 내면 이름을 올릴 수 있어요');
    for (const b of $('boardList').querySelectorAll('.gh')) b.onclick = async () => {
      b.textContent = '…';
      try {
        const g = await r.ghostOf(b.dataset.u);
        if (!g) { b.textContent = '없음'; return; }
        await askSensors(); unlockAudio(); showOnly(null);
        startTT({ t: g.t / 1000, p: JSON.parse(g.p), name: b.dataset.n });
      } catch { b.textContent = '⚠️'; }
    };
  } catch { $('boardList').textContent = '순위표에 연결할 수 없어요 (인터넷 확인)'; }
}

/* ---------------- 버튼 ---------------- */
function restoreSolo() {
  const pr = Math.min(devicePixelRatio || 1, 1.75);
  if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); renderer.setSize(VW(), VH(), false); }
  applyCockpit(myShape, myColor); cockpit.userData.glass.visible = myShape !== 1;
  camera.aspect = VW() / VH(); camera.updateProjectionMatrix();
  headL.intensity = WX[wx].night ? 380 : 0; hemi.intensity = WX[wx].hemi;
}
function pauseGame() { if (state !== 'race') return; state = 'paused'; showOnly('pause'); mus('pause', true); }
function goHome() {
  if (podium.on) { podium.stop(); $('podium').classList.add('hide'); }
  if (season) season.on = false;
  onlineLeave();
  state = 'home'; mode = 'tt'; cars = [me]; placeCar(me, 8, 0, true); ghost = null;
  $('hud').classList.add('hide'); $('pedals').classList.add('hide'); $('lights').classList.add('hide');
  for (const a of aiMeshes) a.visible = false; ghostMesh.visible = false;
  $('pv').classList.add('hide'); restoreSolo(); applyWeather(0); mus('stop');
  for (const m of [...pMeshes, ...pAiMeshes]) m.visible = false;
  refreshHome(); showOnly('home');
}
/* ---------------- 차고 (내 차 고르기) ---------------- */
let gar = null;
function carLabel() { $('carBtn').innerHTML = `<i class="dot" style="background:${myColor}"></i><small>내 차</small>${SHAPES[myShape].name}<small>${viewOut ? '차 밖' : '차 안'}</small>`; }
function openGarage() {
  showOnly('garage');
  if (!gar) {
    const cv = $('gPrev'), r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.outputColorSpace = THREE.SRGBColorSpace;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight('#ffffff', '#556070', 1.6));
    const dl = new THREE.DirectionalLight('#ffffff', 1.8); dl.position.set(4, 8, 5); sc.add(dl);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4.2, 40), new THREE.MeshLambertMaterial({ color: '#d9dee6' }));
    floor.rotation.x = -Math.PI / 2; sc.add(floor);
    const cam = new THREE.PerspectiveCamera(30, 2, 0.1, 100); cam.position.set(0, 2.8, 7.6); cam.lookAt(0, 0.6, 0);
    const car = makeCarMesh(myColor, false, myShape, sc); car.visible = true;
    gar = { r, sc, cam, car, t: 0 };
    $('gShapes').innerHTML = SHAPES.map((x, i) => `<button data-i="${i}"><b>${x.icon}</b>${x.name}</button>`).join('');
    $('gColors').innerHTML = CAR_COLORS.map((c) => `<button data-c="${c}" style="background:${c}" aria-label="색"></button>`).join('');
    for (const b of $('gShapes').querySelectorAll('button')) b.onclick = () => { myShape = +b.dataset.i; garageSync(); engineBlip(myShape); };
    for (const b of $('gColors').querySelectorAll('button')) b.onclick = () => { myColor = b.dataset.c; garageSync(); };
    for (const b of $('gView').querySelectorAll('button')) b.onclick = () => { viewOut = b.dataset.v === '1'; garageSync(); };
  }
  garageSync();
  const loop = () => {
    if ($('garage').classList.contains('hide')) return;
    requestAnimationFrame(loop);
    const cv = $('gPrev'), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * gar.r.getPixelRatio())) { gar.r.setSize(w, h, false); gar.cam.aspect = w / h; gar.cam.updateProjectionMatrix(); }
    gar.t += 0.012; gar.car.rotation.y = gar.t;
    gar.r.render(gar.sc, gar.cam);
  };
  loop();
}
// 차고: 능력치 막대 (스포츠카 = 가운데)
const STAT_ROWS = [['최고 속도', 'top', 0.8, 1.24], ['가속', 'acc', 0.72, 1.32], ['방향 전환', 'turn', 0.85, 1.2], ['커브 접지', 'grip', 0.94, 1.06], ['풀밭·빗길', 'offr', 0.8, 1.08]];
function drawStats() {
  const el = $('gStats'); if (!el) return;
  const st = statOf(myShape);
  el.innerHTML = `<p class="g-desc">${SHAPES[myShape].desc}</p>` + STAT_ROWS.map(([n, k, lo, hi]) => {
    const v = k === 'offr' ? (st.off + st.rain) / 2 : st[k];
    const pct = Math.round(Math.max(0.08, Math.min(1, (v - lo) / (hi - lo))) * 100);
    return `<div class="g-stat"><span>${n}${k === 'top' ? ` <small>${st.kmh}</small>` : ''}</span><i><b style="width:${pct}%"></b></i></div>`;
  }).join('');
}
function garageSync() {
  store.set('hr-shape', myShape); store.set('hr-color', myColor); store.set('hr-view', viewOut);
  restyleCar(gar.car, myColor, myShape); restyleCar(myMesh, myColor, myShape);
  me.shape = myShape; me.st = statOf(myShape); drawStats();
  me.color = myColor; applyCockpit(myShape, myColor); cockpit.userData.glass.visible = myShape !== 1;
  for (const b of $('gShapes').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.i === myShape);
  for (const b of $('gColors').querySelectorAll('button')) b.classList.toggle('on', b.dataset.c === myColor);
  for (const b of $('gView').querySelectorAll('button')) b.classList.toggle('on', (b.dataset.v === '1') === viewOut);
  carLabel();
}
$('carBtn').onclick = openGarage;
$('gOk').onclick = () => { showOnly('home'); };
function toggleView() {
  viewOut = !viewOut; store.set('hr-view', viewOut); carLabel();
  setMsg(viewOut ? '🎥 차 밖 시점' : '🎥 차 안 시점', 800, true);
}
$('viewBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleView(); });
addEventListener('keydown', (e) => { if ((e.key === 'v' || e.key === 'V') && state !== 'home') toggleView(); });
const optWx = $('optWx'); optWx.checked = wxRandom;
optWx.onchange = () => { wxRandom = optWx.checked; store.set('hr-wxrand', wxRandom); };
carLabel();

$('ttBtn').onclick = async () => { unlockAudio(); await askSensors(); startTT(); };
$('realBtn').onclick = async () => { unlockAudio(); await askSensors(); if (season) season.on = false; startQuali(); };
$('seasonBtn').onclick = async () => { unlockAudio(); await askSensors(); seasonHome(); };
$('boardBtn').onclick = openBoard;
$('boardClose').onclick = () => showOnly('home');
for (const b of $('diffSeg').querySelectorAll('button')) b.onclick = () => { diff = +b.dataset.d; store.set('hr-diff', diff); refreshHome(); };
$('trackBtn').onclick = () => { // 트랙 고르기: 지도가 있는 판 10개
  $('trackGrid').innerHTML = TRACKS.map((t, i) => `<button data-t="${i}" class="${i === trackIdx ? 'on' : ''}">${trackSvg(i)}<b>${t.name}</b></button>`).join('');
  for (const b of $('trackGrid').querySelectorAll('button')) b.onclick = () => { // 트랙 바꾸기 = 그 트랙으로 새로 열기
    const t = +b.dataset.t; if (t === trackIdx) { showOnly('home'); return; }
    store.set('hr-track', t); if (season) season.on = false;
    setMsg(`${TRACKS[t].name} 트랙으로 이동 중…`, 3000, true); setTimeout(() => location.reload(), 200);
  };
  showOnly('tracks');
};
$('tracksClose').onclick = () => showOnly('home');
document.querySelector('#board h2').textContent = `🏆 한 바퀴 순위표 · ${TRK.name}`;
$('resumeBtn').onclick = () => { showOnly(null); state = 'race'; mus('pause', false); };
$('recenterBtn').onclick = () => calibrate(() => { state = 'race'; mus('pause', false); });
$('quitBtn').onclick = goHome;
$('homeBtn').onclick = goHome;
$('pauseBtn').onclick = pauseGame;
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

const optLevel = $('optLevel'), optAuto = $('optAuto'), optInvert = $('optInvert'), optVib = $('optVib'), sens = $('sens');
optLevel.checked = levelOn; optAuto.checked = autoGas; optInvert.checked = invert; optVib.checked = vibOn; sens.value = sensDeg;
document.body.classList.toggle('auto', autoGas);
const sensLabel = () => { $('sensVal').textContent = sensDeg <= 25 ? '예민' : sensDeg >= 50 ? '둔함' : '보통'; };
sensLabel();
optLevel.onchange = () => { levelOn = optLevel.checked; store.set('hr-level', levelOn); };
optAuto.onchange = () => { autoGas = optAuto.checked; store.set('hr-auto', autoGas); document.body.classList.toggle('auto', autoGas); };
optInvert.onchange = () => { invert = optInvert.checked; store.set('hr-invert', invert); };
const optMusic = $('optMusic'); optMusic.checked = musicOn;
optMusic.onchange = () => { musicOn = optMusic.checked; store.set('hr-music', musicOn); unlockAudio(); mus('volume', musicOn ? MUSIC_VOL : 0); };
optVib.onchange = () => { vibOn = optVib.checked; store.set('hr-vib', vibOn); if (vibOn) buzz(40, true); };
sens.oninput = () => { sensDeg = +sens.value; store.set('hr-sens', sensDeg); sensLabel(); };
if (matchMedia('(pointer: coarse)').matches) $('deskHint').classList.add('hide');
$('ver').textContent = `v${VERSION}`;

function checkRotate() { // 세로로 든 폰이면 화면을 돌려서 가로로 보여 준다
  const r = document.documentElement;
  r.classList.toggle('rot', ROT());
  r.style.setProperty('--rw', innerHeight + 'px'); r.style.setProperty('--rh', innerWidth + 'px');
}

/* ---------------- 도로 복귀 ---------------- */
const AUTO_BACK = 5;
let wrongHold = 0;
function backToRoad(c, auto) {
  nearest(c);
  const i = c.idx;
  c.x = P[i].x; c.z = P[i].z; c.h = headingOf(T[i]); c.v = 0; c.lat = 0; c.offT = 0; c.sv = 0; c.da = 0; c.camH = c.h;
  if (!c.me) return;
  wrongHold = 0; wrongT = 0;
  const f = $('flash'); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
  setMsg(auto ? '자동으로 도로 복귀' : '뿅!', 900, true);
  buzz(40, true);
}
$('backBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'race' && !me.done) backToRoad(me, false); });

/* ---------------- 한 프레임 진행 ---------------- */
function keyboardTilt(dt) {
  const max = (sensDeg * Math.PI) / 180;
  const target = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
  if (target) tilt += (target * max - tilt) * Math.min(1, dt * 6);
  else tilt += (0 - tilt) * Math.min(1, dt * 8);
}

function onMyEvent(ev) {
  if (ev === 'start') { rec = []; if (!racing()) { setMsg('기록 시작!', 800, true); buzz(30, true); } return; }
  if (ev !== 'lap') return;
  const lt = me.laps[me.laps.length - 1];
  buzz(60, true);
  // 최고 랩이면 유령 저장
  if (mode !== 'race' || true) {
    if (bestLap == null || lt < bestLap) {
      bestLap = lt; store.set('hr-bestlap' + TRACK_ID, lt); newBestThisRun = true;
      if (rec.length > 30) store.set('hr-ghost' + TRACK_ID, { t: lt, p: rec.slice() });
    }
  }
  rec = [];
  if (mode === 'quali') { qualiDone(lt); return; }
  if (mode === 'tt') {
    if (me.laps.length >= LAPS) { ttDone(); return; }
    if (me.laps.length + 1 === LAPS) mus('set', 2);
    const d = ghost ? lt - ghost.t : null;
    setMsg(`${me.laps.length + 1}랩 · ${fmt(lt)}${d != null ? (d < 0 ? ` (−${(-d).toFixed(2)})` : ` (+${d.toFixed(2)})`) : ''}`, 1600, true);
  }
  if (mode === 'online') { onlineLap(); return; }
  if (mode === 'race') {
    if (me.laps.length >= RACE_LAPS) { me.done = true; me.finishT = raceT; raceDone(); return; }
    if (me.laps.length + 1 === RACE_LAPS) mus('set', 2);
    setMsg(me.laps.length + 1 === RACE_LAPS ? '마지막 랩!' : `${me.laps.length + 1}랩`, 1200);
  }
}

let myCtl = { gas: false, brake: false };
const coolBrain = aiBrain(0.55, 0);
function step(dt) {
  if (!gotMotion) keyboardTilt(dt);
  const driving = state === 'race' || (state === 'done' && (racing() || mode === 'party'));
  const userDrive = state === 'race' && !me.done;
  const s = steerInput();
  me.steer = s;
  const handGas = !!(pedal.gas || keys.ArrowUp || keys.w), handBrake = !!(pedal.brake || keys.ArrowDown || keys.s);
  // 자동 가속: 앞 커브에 알맞은 속도까지만 밟고, 너무 빠르면 살짝 브레이크 (직접 누르면 그게 먼저)
  const autoOn = userDrive && autoGas && !handGas && !handBrake;
  const avt = autoOn ? autoSpeed(me) : 0;
  let gasOn = userDrive && (handGas || (autoOn && me.v < avt - 0.3));
  let brakeOn = userDrive && (handBrake || (autoOn && me.v > avt + 2.5));
  if (state === 'lights') { myCtl = { gas: !!(pedal.gas || keys.ArrowUp || keys.w), brake: false }; return myCtl; }
  if (!driving) { // 멈춘 상태: 제자리
    if (state === 'home' || state === 'calib') { for (let i = 0; i < 2; i++) physics(me, dt / 2, false, true, 0); }
    myCtl = { gas: false, brake: false }; return myCtl;
  }
  if (mode === 'online' && state === 'race') raceT = Math.max(raceT, onClock() - dt); // 폰이 느려도 시간은 모두 똑같이 흐른다
  const sub = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / sub;
  for (let i = 0; i < sub; i++) {
    for (const c of cars) {
      if (c.remote) continue; // 온라인 상대: 받은 위치로만 움직임
      let ctl;
      if (c.me) {
        if (me.done) { me.ai = me.ai || coolBrain; ctl = aiControl(me, h, mode === 'online' ? [me] : cars); }
        else ctl = { gas: gasOn, brake: brakeOn, s };
      } else if (c.human) {
        if (c.done || state !== 'race') { c.ai = c.ai || aiBrain(0.55, 0); ctl = aiControl(c, h, cars); }
        else ctl = { gas: !!c.pe.pin.g, brake: !!c.pe.pin.b, s: clamp(+c.pe.pin.s || 0, -1, 1) };
      } else ctl = aiControl(c, h, cars);
      c.steer = ctl.s;
      const { prev, cur } = physics(c, h, ctl.gas, ctl.brake, ctl.s);
      const ev = lapCheck(c, prev, cur, raceT + h);
      if (ev === 'lap') cheer(c.done ? 1 : 0.75);
      if (c.human) {
        if (ev === 'lap' && state === 'race') partyLap(c, raceT + h);
        c.offT = state === 'race' && !c.done && Math.abs(c.lat) > HALF + CURB ? c.offT + h : 0;
        if (c.offT > AUTO_BACK) backToRoad(c, true);
      } else if (!c.me) {
        if (ev === 'lap' && mode === 'party' && c.laps.length >= pLaps && !c.done) { c.done = true; c.finishT = raceT + h; }
        if (ev === 'lap' && mode === 'race' && c.laps.length >= RACE_LAPS && !c.done) { c.done = true; c.finishT = raceT + h; }
        c.offT = Math.abs(c.lat) > HALF + CURB ? c.offT + h : 0;
        if (c.offT > 3) backToRoad(c, true);
      } else if (ev && state === 'race') onMyEvent(ev);
    }
    if (cars.length > 1 && mode !== 'online') collide(cars);
    raceT += h;
    if (state !== 'race' && !(state === 'done' && (racing() || mode === 'party'))) break;
  }
  // 유령 기록 (0.1초마다)
  if (!racing() && me.crossed && state === 'race') {
    const lt = raceT - me.lapStart;
    while (rec.length / 3 * 0.1 <= lt) rec.push(Math.round(me.x * 10), Math.round(me.z * 10), Math.round(me.h * 100));
  }
  // 역주행 / 이탈
  const userCtl = state === 'race' && !me.done;
  const dot = -Math.sin(me.h) * T[me.idx].x + -Math.cos(me.h) * T[me.idx].z;
  wrongT = userCtl && me.v > 3 && dot < -0.3 ? wrongT + dt : 0;
  if (wrongT > 1) { setMsg('↩ 반대 방향!', 600, true); wrongT = 0.5; }
  me.offT = userCtl && Math.abs(me.lat) > HALF + CURB ? me.offT + dt : 0;
  wrongHold = userCtl && dot < -0.3 ? wrongHold + dt : 0;
  if (me.offT > AUTO_BACK) backToRoad(me, true);
  myCtl = { gas: gasOn, brake: brakeOn };
  return myCtl;
}

/* ---------------- 여럿이: 큰 화면 + 폰 핸들 ---------------- */
const P_MAX = 8; // 여럿이: 사람+컴퓨터 합쳐 8대, 빈자리는 컴퓨터
const P_COLORS = ['#e8402a', '#22357a', '#04573a', '#ff8700', '#00d2be', '#ff7ac8', '#f4f4f4', '#2b2f36'];
const P_AI = [{ name: '은빛', color: '#b8c0c8' }, { name: '하늘', color: '#6fd0ff' }, { name: '주황', color: '#f07a1a' }, { name: '연두', color: '#a6d84a' },
  { name: '청록', color: '#1fb5a8' }, { name: '갈색', color: '#8a5a3a' }, { name: '남색', color: '#3a4fa8' }];
const pMeshes = P_COLORS.map((c) => makeCarMesh(c));
const pAiMeshes = P_AI.map((a) => makeCarMesh(a.color));
const pCams = P_COLORS.map(() => new THREE.PerspectiveCamera(62, 1, 0.1, 2700));
const topCam = new THREE.PerspectiveCamera(50, 1, 1, 3000);
const pBoxes = [...document.querySelectorAll('#pv .pvbox')];
while (pBoxes.length < P_MAX) { const d = document.createElement('div'); d.className = 'pvbox'; $('pv').insertBefore(d, $('pmini')); pBoxes.push(d); }
const pminiCtx = $('pmini').getContext('2d');
let net = null;
const players = new Map(); // uid → { uid, name, slot, color, link, pin, goSeen, bkSeen, car }
let pLaps = store.get('hr-plaps', 3), pAiN = 0, pFill = store.get('hr-pfill', true);
let pStT = 0;

function setTag(mesh, name, color) {
  if (mesh.userData.tag) { mesh.remove(mesh.userData.tag); mesh.userData.tag.material.map.dispose(); }
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = color; g.beginPath(); if (g.roundRect) g.roundRect(4, 4, 248, 56, 28); else g.rect(4, 4, 248, 56); g.fill();
  g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
  sp.scale.set(2.8, 0.7, 1); sp.position.y = 2.2; sp.renderOrder = 10;
  mesh.add(sp); mesh.userData.tag = sp;
}

async function openParty() {
  state = 'plobby'; mode = 'tt';
  showOnly('party'); pRenderLobby();
  if (net) { pShowCode(); return; }
  $('pQr').textContent = '방 만드는 중…';
  try {
    const m = await import('./net.js');
    net = await m.hostRoom({ onJoin: pJoin, onLeave: pLeave, onInput: pInput, onLink: pLink });
    pShowCode();
  } catch { $('pQr').textContent = '방을 만들 수 없어요 (인터넷·Firebase 규칙 확인)'; }
}
function pShowCode() {
  $('pCode').textContent = net.code;
  const base = location.href.split('#')[0].replace(/[^/]*$/, '');
  const test = new URLSearchParams(location.search).has('test') ? '&test=1' : '';
  const url = `${base}controller.html?room=${net.code}${test}`;
  $('pUrl').textContent = `${base.replace(/^https?:\/\//, '')}controller.html`;
  if (window.qrcode) { const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make(); $('pQr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); }
  else $('pQr').textContent = url;
  window.__partyUrl = url;
}
function pRenderLobby() {
  const list = [...players.values()].sort((a, b) => a.slot - b.slot);
  $('pList').innerHTML = list.length ? list.map((e) => `<div class="pl"><i style="background:${e.color}"></i>${esc(e.name)}
    <span class="lk${e.link === 'relay' ? '' : ' ok'}">${e.link === 'direct' ? '빠른 연결' : e.link === 'test' ? '테스트' : '보통 연결'}</span>
    <button class="kick" data-u="${esc(e.uid)}" aria-label="내보내기">✕</button></div>`).join('')
    : '<div class="empty">아직 아무도 없어요. 폰으로 QR을 찍어 주세요 (최대 8명)</div>';
  for (const b of $('pList').querySelectorAll('.kick')) b.onclick = () => { net?.kick(b.dataset.u); pLeave(b.dataset.u); };
  $('pGo').disabled = !list.length;
  for (const b of $('pLapSeg').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.v === pLaps);
  for (const b of $('pAiSeg').querySelectorAll('button')) b.classList.toggle('on', (b.dataset.v === '1') === pFill);
  $('pAiNote').textContent = list.length ? (pFill ? `사람 ${list.length}명 + 컴퓨터 ${P_MAX - list.length}대 = ${P_MAX}대` : `사람 ${list.length}명만 달려요`) : '';
  for (const b of $('pDiffSeg').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.d === diff);
}
function pJoin(p) {
  let e = players.get(p.uid);
  if (!e) {
    const used = new Set([...players.values()].map((x) => x.slot));
    let slot = 0; while (used.has(slot)) slot++;
    if (slot >= P_MAX) { net.kick(p.uid); return; }
    const usedC = new Set([...players.values()].map((x) => x.color));
    const color = [P_COLORS[slot], ...CAR_COLORS].find((c) => !usedC.has(c));
    e = { uid: p.uid, name: p.name, slot, color, link: 'relay', pin: { s: 0, g: 0, b: 0 }, goSeen: null, bkSeen: null, car: null };
    players.set(p.uid, e);
  } else e.name = p.name;
  net.send(p.uid, { t: 'hi', color: e.color, slot: e.slot });
  pRenderLobby();
}
function pLeave(uid) {
  const e = players.get(uid); if (!e) return;
  players.delete(uid);
  if (e.car) { e.car.mesh.visible = false; cars = cars.filter((c) => c !== e.car); }
  pRenderLobby();
  if (mode === 'party' && !cars.some((c) => c.human)) partyLobby();
}
// 폰에서 고른 색 (다른 사람이 이미 쓰는 색이면 그대로 둔다)
function pColor(e, tell) {
  const want = e.want;
  if (!want || !CAR_COLORS.includes(want) || want === e.color) return;
  const taken = [...players.values()].some((o) => o !== e && o.color === want);
  if (!taken) e.color = want;
  if (tell) { net?.send(e.uid, { t: 'hi', color: e.color, slot: e.slot, taken }); pRenderLobby(); }
}
function pLink(uid, kind) { const e = players.get(uid); if (e) { e.link = kind; pRenderLobby(); } }
function pInput(uid, m) {
  const e = players.get(uid); if (!e || !m || m.t !== 'in') return;
  e.pin = m;
  if (m.col && m.col !== e.want) { e.want = m.col; if (!(mode === 'party' && state !== 'done')) pColor(e, true); }
  if (e.goSeen == null) { e.goSeen = m.go; e.bkSeen = m.bk; return; }
  if (m.go !== e.goSeen) { e.goSeen = m.go; if (state === 'plobby' || (mode === 'party' && state === 'done')) startParty(); }
  if (m.bk !== e.bkSeen) { e.bkSeen = m.bk; if (mode === 'party' && state === 'race' && e.car && !e.car.done) backToRoad(e.car, false); }
}

function startParty() {
  if (!players.size) return;
  mode = 'party'; raceT = 0; ghost = null; newBestThisRun = false;
  for (const m of [...pMeshes, ...pAiMeshes, ...aiMeshes]) m.visible = false;
  for (const e of players.values()) pColor(e, true);
  const humans = [...players.values()].sort(() => Math.random() - 0.5).map((e) => {
    const shape = clamp(Math.round(+e.pin.car || 0), 0, SHAPES.length - 1);
    const c = newCar({ name: e.name, color: e.color, human: true, uid: e.uid, pe: e, mesh: pMeshes[e.slot], shape, st: statOf(shape) });
    restyleCar(c.mesh, e.color, shape);
    e.car = c; setTag(c.mesh, e.name, e.color); return c;
  });
  const [lo, hi] = DIFF[diff], ai = [];
  pAiN = pFill ? Math.max(0, P_MAX - humans.length) : 0;
  for (let i = 0; i < pAiN; i++) { const sh = Math.floor(Math.random() * SHAPES.length); restyleCar(pAiMeshes[i], P_AI[i].color, sh); ai.push(newCar({ ...P_AI[i], mesh: pAiMeshes[i], shape: sh, st: statOf(sh), ai: aiBrain(lo + ((hi - lo) * (i + Math.random() * 0.8)) / Math.max(1, pAiN), 0) })); }
  cars = [...ai, ...humans]; // 컴퓨터 차가 앞에서 출발 → 사람이 따라잡기
  cars.forEach((c, k) => {
    placeCar(c, 10 + k * 7, k % 2 ? 3.4 : -3.4, false);
    if (c.ai) { c.ai.lane = c.ai.base = c.lat; }
    c.bumpT = 0; c.lastGear = 1; c.camH = c.h; c.hz = 0; c.mesh.visible = true;
  });
  cockpit.visible = false;
  showOnly(null); $('hud').classList.add('hide'); $('pedals').classList.add('hide'); $('pv').classList.remove('hide');
  for (const b of pBoxes) b.innerHTML = '<div class="tag"><span class="nm"></span><span class="ps"></span><span class="lp"></span></div><div class="spd"></div><div class="warn"></div><div class="fin"></div>';
  const w = pickWeather(true); mus('stop'); mus('set', 0);
  for (const c of humans) net.send(c.uid, { t: 'calib', wx: w.name });
  state = 'calib';
  setMsg(`${w.name} · 폰을 핸들처럼 똑바로 잡아요`, FAST ? 100 : 2400, true);
  setTimeout(() => { if (mode === 'party' && state === 'calib') startLights(); }, FAST ? 60 : 2600);
}
function partyGo() { for (const c of cars) if (c.human) net?.send(c.uid, { t: 'go' }); }
function partyLap(c, t) {
  if (c.laps.length >= pLaps && !c.done) {
    c.done = true; c.finishT = t; cheer(1);
    net?.send(c.uid, { t: 'bz', ms: 150 });
    if (cars.filter((x) => x.human).every((x) => x.done)) setTimeout(partyDone, FAST ? 0 : 1500);
  } else { net?.send(c.uid, { t: 'bz', ms: 60 }); if (c.laps.length + 1 === pLaps) mus('set', 2); }
}
function partyDone() {
  if (mode !== 'party' || state !== 'race') return;
  mus('finish', true);
  state = 'done';
  const order = cars.map((c) => {
    let t = c.finishT;
    if (!c.done) t = raceT + ((pLaps * N - c.prog) * SEG) / Math.max(c.v, 25);
    return { c, t };
  }).sort((a, b) => a.t - b.t);
  order.forEach((o, i) => { if (o.c.human) net?.send(o.c.uid, { t: 'res', p: i + 1, time: fmt(o.t) }); });
  const win = order[0].c;
  openResult({
    title: win.human ? `🏆 ${win.name} 우승!` : '🏁 결과', time: fmt(order[0].t), sub: `${pLaps}바퀴 · 사람 ${cars.filter((c) => c.human).length}명 · 컴퓨터 ${pAiN}대 · ${DIFF_NAME[diff]}`,
    rows: order.map((o, i) => ({ rk: i + 1, name: o.c.name + (o.c.human ? '' : ' (컴퓨터)'), color: o.c.color, val: fmt(o.t), gap: i ? `+${(o.t - order[0].t).toFixed(2)}` : '', me: o.c.human })),
    main: ['🏁 한 판 더', startParty], alt: ['대기실로', partyLobby],
  });
}
function partyLobby() {
  state = 'plobby'; mode = 'tt';
  $('pv').classList.add('hide'); $('lights').classList.add('hide'); restoreSolo(); mus('stop');
  for (const m of [...pMeshes, ...pAiMeshes]) m.visible = false;
  for (const e of players.values()) { e.car = null; net?.send(e.uid, { t: 'lobby' }); }
  cars = [me]; placeCar(me, 8, 0, true);
  showOnly('party'); pRenderLobby();
}

// 사람 수에 맞춰 화면 나누기: 1 / 2(좌우) / 4(2×2) / 6(3×2) / 8(4×2)
function pLayout(n, W, H) {
  const [cols, rows] = n <= 1 ? [1, 1] : n === 2 ? [2, 1] : n <= 4 ? [2, 2] : n <= 6 ? [3, 2] : [4, 2];
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: Math.round((c * W) / cols), y: Math.round((r * H) / rows), w: Math.round(W / cols), h: Math.round(H / rows) });
  return out;
}
function partyFrame(dt) {
  engineSound(me, false, false); squealSound(0, 0); weatherSound(true);
  myMesh.visible = false; cockpit.visible = false;
  const humans = cars.filter((c) => c.human).sort((a, b) => a.pe.slot - b.pe.slot);
  for (const c of cars) if (c.mesh) poseMesh(c.mesh, c);
  scene.userData.sky.position.set(CX, 0, CZ);
  // 칸이 많으면 화질을 낮춰 버벅임 줄이기
  const pr = humans.length > 4 ? 1 : Math.min(devicePixelRatio || 1, humans.length > 2 ? 1.25 : 1.75);
  if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); renderer.setSize(VW(), VH(), false); }
  const W = VW(), H = VH(), rects = pLayout(humans.length, W, H);
  renderer.setScissorTest(true);
  rainStep(dt);
  crowdStep(dt, humans);
  const glass = cockpit.userData.glass, tagK = humans.length > 4 ? 0.7 : 1;
  for (const c of cars) { const t = c.mesh?.userData.tag; if (t) t.scale.set(2.8 * tagK, 0.7 * tagK, 1); }
  humans.forEach((c, i) => {
    const r = rects[i], cam = pCams[c.pe.slot];
    c.camH += wrap(c.h - c.da * 0.5 - c.camH) * Math.min(1, dt * 5);
    const y = H - r.y - r.h;
    renderer.setViewport(r.x, y, r.w, r.h); renderer.setScissor(r.x, y, r.w, r.h);
    rainAt(c.x, c.z);
    const tag = c.mesh.userData.tag; if (tag) tag.visible = false; // 내 화면에서는 내 이름표 숨김
    if (c.pe.pin.view === 0) { // 차 안
      rig.position.set(c.x, 0, c.z); rig.rotation.y = c.h - c.da * 0.7;
      applyCockpit(c.shape, c.color); cockpit.visible = true; glass.visible = false; c.mesh.visible = false;
      camera.position.set(-c.lgS * 0.05, eyeH, 0); camera.rotation.set(-0.035, c.steer * -0.04 + c.da * 0.25, -c.lgS * 0.018);
      camera.aspect = r.w / r.h; camera.fov = 58 + Math.min(12, c.v * 0.2); camera.updateProjectionMatrix();
      wheelSpin.rotation.z = -c.steer * 0.7;
      drawGauge(Math.round(c.v * 3.6), gearOf(c.v, c.st), rpmOf(c.v, c.st));
      headL.intensity = WX[wx].night ? 380 : 0;
      renderer.render(scene, camera);
      cockpit.visible = false; c.mesh.visible = true; headL.intensity = 0;
    } else {
      const fx = -Math.sin(c.camH), fz = -Math.cos(c.camH), back = 7.5 + c.v * 0.03;
      cam.position.set(c.x - fx * back, 3.0, c.z - fz * back);
      cam.lookAt(c.x + fx * 10, 1.0, c.z + fz * 10);
      cam.aspect = r.w / r.h; cam.fov = 60 + Math.min(10, c.v * 0.15); cam.updateProjectionMatrix();
      renderer.render(scene, cam);
    }
    if (tag) tag.visible = true;
  });
  // 남는 칸에는 위에서 본 화면
  const spare = humans.length > 0 && rects.length > humans.length ? rects[humans.length] : null;
  if (spare) {
    const r = spare, y = H - r.y - r.h; topCam.aspect = r.w / r.h; topCam.position.set(CX, 700, CZ + 50); topCam.lookAt(CX, 0, CZ); topCam.updateProjectionMatrix();
    renderer.setViewport(r.x, y, r.w, r.h); renderer.setScissor(r.x, y, r.w, r.h); renderer.render(scene, topCam);
  }
  renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
  if (!humans.length) renderer.render(scene, camera);

  // 칸마다 이름·순위·속도
  pStT -= dt;
  const slow = pStT <= 0; if (slow) pStT = 1 / 6;
  pBoxes.forEach((b, i) => {
    const c = humans[i];
    if (!c) { b.style.display = 'none'; return; }
    const r = rects[i];
    b.classList.toggle('small', humans.length > 4);
    b.style.display = 'block'; b.style.left = r.x + 'px'; b.style.top = r.y + 'px'; b.style.width = r.w + 'px'; b.style.height = r.h + 'px';
    const pos = positionOf(c), lap = Math.min(c.laps.length + 1, pLaps);
    const dot = -Math.sin(c.h) * T[c.idx].x + -Math.cos(c.h) * T[c.idx].z;
    const wrong = state === 'race' && c.v > 2 && dot < -0.3, off = c.offT > 0.6;
    b.querySelector('.nm').textContent = c.name; b.querySelector('.nm').style.background = c.color;
    b.querySelector('.ps').textContent = `P${pos}/${cars.length}`;
    b.querySelector('.lp').textContent = `랩 ${lap}/${pLaps}`;
    b.querySelector('.spd').innerHTML = `${Math.round(c.v * 3.6)}<small> km/h</small>`;
    const w = b.querySelector('.warn'); w.classList.toggle('on', wrong || off); w.textContent = wrong ? '↩ 반대 방향!' : `풀밭! ${Math.max(1, Math.ceil(AUTO_BACK - c.offT))}초 뒤 자동 복귀`;
    const f = b.querySelector('.fin'); f.classList.toggle('on', c.done); if (c.done) f.textContent = `🏁 ${pos}위`;
    // 폰으로: 상태(초당 6번), 진동
    if (slow) net?.send(c.uid, { t: 'st', p: pos, n: cars.length, lap, laps: pLaps, v: Math.round(c.v * 3.6), off, wrong, state });
    if (state === 'race' && !c.done) {
      const g = gearOf(c.v, c.st), onCurb = !off && Math.abs(c.lat) > HALF && Math.abs(c.lat) <= HALF + CURB;
      let ms = 0;
      if (c.bumpT > 0) { ms = 70; c.bumpT = 0; }
      else if (g !== c.lastGear) ms = 14;
      else if (Math.abs(c.lat) > HALF + CURB && c.v > 3) ms = 28;
      else if (onCurb && c.v > 8) ms = 12;
      c.lastGear = g;
      const now = performance.now();
      if (ms && now - c.hz > (ms >= 60 ? 0 : 90)) { c.hz = now; net?.send(c.uid, { t: 'bz', ms }); }
    }
  });
  // 작은 지도
  const pm = $('pmini');
  pm.style.display = spare ? 'none' : 'block';
  pm.style.top = humans.length > 2 ? 'calc(50% - 55px)' : '6px';
  if (slow) drawMini(cars.map((c) => ({ x: c.x, z: c.z, r: c.human ? 9 : 6, c: c.color })), pminiCtx);
}

$('partyBtn').onclick = () => { unlockAudio(); openParty(); };
$('pGo').onclick = () => startParty();
$('pStop').onclick = () => { if (mode === 'party') partyLobby(); };
$('pClose').onclick = () => { net?.close(); net = null; players.clear(); goHome(); };
for (const b of $('pLapSeg').querySelectorAll('button')) b.onclick = () => { pLaps = +b.dataset.v; store.set('hr-plaps', pLaps); pRenderLobby(); };
for (const b of $('pAiSeg').querySelectorAll('button')) b.onclick = () => { pFill = b.dataset.v === '1'; store.set('hr-pfill', pFill); pRenderLobby(); };
for (const b of $('pDiffSeg').querySelectorAll('button')) b.onclick = () => { diff = +b.dataset.d; store.set('hr-diff', diff); pRenderLobby(); refreshHome(); };
addEventListener('pagehide', () => { try { net?.close(); } catch {} });

/* ---------------- 온라인 대결: 각자 폰으로 ---------------- */
let on = null, onRace = null, onBusy = false, onSendT = 0, onLightsT = null; // on: 방 (online.js), onRace: 지금 달리는 경기 { go, laps, who[] }
const onClock = () => (on && onRace ? (on.now() - onRace.go) / 1000 : 0);
let onLaps = store.get('hr-onlaps', 3);
const ON_ERR = { none: '방을 찾을 수 없어요. 번호를 확인해 주세요', full: '방이 꽉 찼어요 (최대 4명)', closed: '방이 닫혔어요', error: '연결이 끊겼어요. 다시 들어와 주세요', old: '새 버전이 나왔어요. 앱을 닫았다 다시 열어 주세요' };
const onNote = (t) => { $('onNote').textContent = t || ''; };
const onMod = () => import('./online.js?v=' + VERSION);

function onlineOpen(code = '') { // 첫 화면: 이름 + 방 만들기 / 번호로 들어가기
  state = 'plobby'; mode = 'tt'; showOnly('online');
  $('onEntry').classList.remove('hide'); $('onRoom').classList.add('hide');
  $('onName').value = myName; if (code) $('onCode').value = code; onNote('');
}
function onName() {
  const n = $('onName').value.trim().slice(0, 12);
  if (!n) { onNote('이름을 먼저 적어 주세요'); $('onName').focus(); return null; }
  if (n !== myName) { myName = n; store.set('hr-name', n); }
  return n;
}
async function onlineCreate() {
  if (onBusy || !onName()) return;
  onBusy = true; onNote('방 만드는 중…');
  try { const m = await onMod(); const code = await m.create({ track: trackIdx, laps: onLaps }); onBusy = false; await onlineJoin(code); }
  catch { onNote('방을 만들 수 없어요 (인터넷·Firebase 규칙 확인)'); } finally { onBusy = false; }
}
function onlineReload(code, t) { // 방의 트랙으로 새로 열고 다시 들어가기
  if (!TRACKS[t]) { onlineLeave(); onlineOpen(); onNote(ON_ERR.old); return; }
  store.set('hr-track', t); store.set('hr-resume', 'online:' + code);
  setMsg(`${TRACKS[t].name} 트랙으로 이동 중…`, 3000, true); setTimeout(() => location.reload(), 300);
}
async function onlineJoin(code) {
  if (onBusy) return; const n = onName(); if (!n) return;
  if (!/^\d{4}$/.test(code)) { onNote('방 번호 네 자리를 적어 주세요'); return; }
  onBusy = true; onNote('들어가는 중…');
  try {
    const m = await onMod(), meta = await m.peek(code);
    if (!meta) throw new Error('none');
    if (meta.track !== trackIdx) { onlineReload(code, meta.track); return; }
    let r = null, early = false;
    r = await m.join(code, { n, c: myColor, s: myShape, tk: trackIdx }, {
      onRoom: () => { if (r) onlineRoom(); else early = true; }, onCar: onlineCar,
      onGone: (why) => { if (r && on !== r) return; onlineLeave(); goHome(); onlineOpen(); onNote(ON_ERR[why]); },
    });
    if (state !== 'plobby') { r.close(); return; } // 기다리는 사이에 처음으로 나감
    on = r; onRace = null; on.seen = r.meta.race?.go || 0;
    onlineLobby(); if (early) onlineRoom();
  } catch (e) { onNote(ON_ERR[e.message] || '들어갈 수 없어요 (인터넷·Firebase 규칙 확인)'); } finally { onBusy = false; }
}
function onlineLeave() { clearInterval(onLightsT); onRace = null; const r = on; on = null; r?.close(); }

function onlineLobby(ready = false) {
  clearInterval(onLightsT);
  state = 'plobby'; mode = 'tt'; onRace = null; cars = [me]; me.ai = null; placeCar(me, 8, 0, true); ghost = null;
  for (const m of pMeshes) m.visible = false;
  for (const k of ['hud', 'pedals', 'lights', 'backBtn']) $(k).classList.add('hide');
  applyWeather(0); mus('stop');
  showOnly('online'); $('onEntry').classList.add('hide'); $('onRoom').classList.remove('hide'); onNote('');
  on.set({ r: ready ? 'ready' : 'lobby', c: myColor, s: myShape, g: null, f: null, b: null });
  onlineRoom();
}
const ON_ST = { lobby: '준비 전', ready: '준비 완료', race: '달리는 중', done: '결과 보는 중' };
function onlineRoom() { // 방 소식이 바뀔 때마다
  if (!on) return;
  const race = on.meta.race;
  if (state === 'plobby' && on.meta.track !== trackIdx) { const c = on.code; onlineReload(c, on.meta.track); return; }
  if (race && race.go !== on.seen) {
    on.seen = race.go; const who = race.who.split(',');
    if (state === 'plobby' && who.includes(on.uid) && race.go > on.now() - 20000) { onlineStart(race, who); return; }
  }
  if (onRace) { onlineSync(); return; }
  if (state !== 'plobby') return;
  const list = on.order(), host = on.isHost(), mine = on.me.r === 'ready';
  $('onCodeB').textContent = on.code;
  $('onList').innerHTML = list.map((e, i) => `<div class="pl"><i style="background:${CAR_COLORS.includes(e.c) ? e.c : '#888'}"></i>${esc(e.n)}<small>${SHAPES[e.s]?.name || ''}</small>
    <span class="lk${e.r === 'ready' || i === 0 ? ' ok' : ''}">${i === 0 && e.r !== 'race' && e.r !== 'done' ? '방장' : e.tk !== on.meta.track ? '트랙 여는 중' : ON_ST[e.r] || ''}</span></div>`).join('')
    + (list.length < 2 ? '<div class="empty">친구에게 방 번호나 초대 링크를 보내 주세요</div>' : '');
  $('onTrack').innerHTML = '<span>트랙</span>' + TRACKS.map((t, i) => `<button data-v="${i}" class="${i === on.meta.track ? 'on' : ''}"${host ? '' : ' disabled'}>${t.name}</button>`).join('');
  for (const b of $('onTrack').querySelectorAll('button')) b.onclick = () => { if (+b.dataset.v !== on.meta.track) on.setMeta('track', +b.dataset.v); };
  for (const b of $('onLapSeg').querySelectorAll('button')) { b.classList.toggle('on', +b.dataset.v === on.meta.laps); b.disabled = !host; }
  const others = list.filter((e) => e.uid !== on.uid), wait = others.filter((e) => e.r !== 'ready' || e.tk !== on.meta.track).length, go = $('onGo');
  if (host) { go.textContent = !others.length ? '친구를 기다리는 중…' : wait ? `${wait}명 준비 기다리는 중…` : `🏁 출발 (${list.length}명)`; go.disabled = !others.length || !!wait; }
  else { go.textContent = mine ? '✓ 준비 완료 (누르면 취소)' : '준비'; go.disabled = false; }
}
async function onlineGo() {
  if (!on || onBusy) return;
  const r = on, host = on.isHost(); unlockAudio();
  onBusy = true; try { await askSensors(); } finally { onBusy = false; } // 핸들(기울기) 허락은 누를 때만 받을 수 있음
  if (on !== r || state !== 'plobby') return;
  if (!host) { on.set({ r: on.me.r === 'ready' ? 'lobby' : 'ready' }); return; }
  const list = on.order(); if (!on.isHost() || list.length < 2 || list.some((e) => e.uid !== on.uid && (e.r !== 'ready' || e.tk !== on.meta.track))) return;
  const who = list.map((e) => e.uid).sort(() => Math.random() - 0.5).join(',');
  const wxi = !wxRandom ? 0 : Math.random() < 0.3 ? 0 : 1 + Math.floor(Math.random() * (WX.length - 1));
  on.setMeta('race', { go: Math.round(on.now()) + 8500, who, wx: wxi, laps: on.meta.laps }).catch(() => onNote(ON_ERR.error));
}

function onlineStart(race, who) {
  mode = 'online'; onRace = { go: race.go, laps: race.laps, who }; raceT = 0; rec = []; newBestThisRun = false; ghost = null; onSendT = 0;
  me.ai = null; me.color = myColor; let slot = 0;
  cars = who.filter((u) => u === on.uid || on.p[u]).map((u) => {
    if (u === on.uid) return me;
    const e = on.p[u], sh = SHAPES[e.s] ? e.s : 0, color = CAR_COLORS.includes(e.c) ? e.c : '#888888', mesh = pMeshes[slot++];
    restyleCar(mesh, color, sh); setTag(mesh, e.n, color); mesh.visible = true;
    return newCar({ name: e.n, color, shape: sh, st: statOf(sh), remote: true, uid: u, mesh, net: null });
  });
  cars.forEach((c, k) => { placeCar(c, 10 + k * 7, k % 2 ? 3.4 : -3.4, false); c.nP = c.prog; });
  showDriveUI(); for (const c of cars) if (c.mesh) c.mesh.visible = true;
  applyWeather(WX[race.wx] ? race.wx : 0);
  on.set({ r: 'race', g: race.go, f: null, b: null });
  calibrate(onlineLights, '온라인 대결 · 핸들을 똑바로 잡아 주세요');
}
function onlineLights() { // 서버 시계에 맞춰 모두 같은 순간에 출발
  if (mode !== 'online') return;
  state = 'lights';
  const L = $('lights'), dots = [...L.querySelectorAll('i')], first = -(3.6 + 0.6 + (onRace.go % 900) / 1000); let n = 0;
  dots.forEach((d) => d.classList.remove('on')); L.classList.remove('hide');
  clearInterval(onLightsT);
  onLightsT = setInterval(() => {
    const t = onClock();
    if (t < 0) { while (n < 5 && t >= first + n * 0.75) { dots[n++].classList.add('on'); beep(440, 0.15); buzz(25, true); } return; }
    clearInterval(onLightsT); dots.forEach((d) => d.classList.remove('on')); L.classList.add('hide');
    beep(880, 0.35, 0.15); buzz(90, true); state = 'race'; raceT = t; setMsg('출발!', 900); mus('hit');
  }, 16);
}
function onlineCar(uid, a) { // 상대 위치 도착
  if (!onRace || a.length < 5 || !a.every(Number.isFinite)) return;
  const c = cars.find((x) => x.uid === uid); if (!c || a[0] < 0) return;
  if (c.net && a[0] < c.net.t * 1000) return;
  c.net = { t: a[0] / 1000, P: clamp(a[1], -N, N * 20), lat: clamp(a[2], -400, 400), rh: a[3], v: clamp(a[4], 0, 90) };
}
const onAng = (i, f) => { const a = headingOf(T[i]); return a + wrap(headingOf(T[(i + 1) % N]) - a) * f; };
function onlineFrame(dt) {
  if (!on || !onRace) return;
  const t = onClock();
  // 내 위치 보내기 (초당 8번). 멈춰 있거나 잠깐 멈춤이면 속도 0
  if (t > 0 && (onSendT -= dt) <= 0) {
    onSendT = 0.125; const i = me.idx, al = ((me.x - P[i].x) * T[i].x + (me.z - P[i].z) * T[i].z) / SEG;
    on.sendCar([Math.round(t * 1000), (me.prog + al).toFixed(1), me.lat.toFixed(2), wrap(me.h - headingOf(T[i])).toFixed(2), (state === 'race' || state === 'done' ? me.v : 0).toFixed(1)].join(','));
  }
  // 상대 차: 받은 뒤 지난 시간만큼 길을 따라 앞으로 보내고, 어긋난 만큼 부드럽게 맞춘다
  for (const c of cars) {
    if (!c.remote || !c.net) continue;
    const e = c.net, age = clamp(t - e.t, 0, 1.2), to = e.P + (e.v * Math.cos(e.rh) * age) / SEG;
    c.nP += (e.v * Math.cos(e.rh) * (t - e.t < 1.2 ? 1 : 0) * dt) / SEG;
    if (Math.abs(to - c.nP) * SEG > 40) { c.nP = to; c.lat = e.lat; } else c.nP += (to - c.nP) * Math.min(1, dt * 5);
    const k = Math.min(1, dt * 7), pf = ((c.nP % N) + N) % N, i = Math.floor(pf) % N, f = pf - Math.floor(pf), j = (i + 1) % N;
    c.lat += (e.lat - c.lat) * k; c.nh = (c.nh || 0) + wrap(e.rh - (c.nh || 0)) * k; c.v += (e.v - c.v) * k;
    c.x = P[i].x + (P[j].x - P[i].x) * f + R[i].x * c.lat; c.z = P[i].z + (P[j].z - P[i].z) * f + R[i].z * c.lat; c.h = onAng(i, f) + c.nh;
    c.idx = i; c.prog = c.nP;
  }
}
function onlineLap() {
  const n = me.laps.length;
  if (n < onRace.laps) { if (n + 1 === onRace.laps) mus('set', 2); setMsg(n + 1 === onRace.laps ? '마지막 랩!' : `${n + 1}랩`, 1200); return; }
  me.done = true; me.finishT = raceT; mus('finish', true); cheer(1); buzz(120, true); setMsg('🏁 완주!', 1400);
  on.set({ r: 'done', f: Math.round(raceT * 1000), b: Math.round(Math.min(...me.laps) * 1000) });
  const race = onRace;
  setTimeout(() => {
    if (onRace !== race || !on) return;
    if (state !== 'race' && state !== 'paused') return;
    state = 'done'; for (const k of ['hud', 'pedals', 'backBtn']) $(k).classList.add('hide');
    openResult({ title: '🏁 완주!', time: fmt(me.finishT), sub: `온라인 · ${TRK.name} · ${race.laps}바퀴 · 내 최고 랩 ${fmt(Math.min(...me.laps))}`, rows: onlineRows(), main: ['🏁 한 판 더', () => onlineLobby(!on.isHost())], alt: ['대기실로', () => onlineLobby()] });
    onlineSync();
  }, FAST ? 200 : 2200);
}
function onlineRows() {
  const l = cars.map((c) => ({ c, k: c.done ? c.finishT : c.gone ? 1e9 : 1e6 - c.prog })).sort((a, b) => a.k - b.k), t0 = l[0].c.finishT;
  return l.map(({ c }, i) => ({ rk: i + 1, name: c.me ? myLabel() : c.name, color: c.color, me: c.me, val: c.done ? fmt(c.finishT) : c.gone ? '나감' : '달리는 중', gap: i && c.done ? `+${(c.finishT - t0).toFixed(2)}` : '' }));
}
function onlineSync() { // 상대의 완주·나감 반영
  for (const c of cars) {
    if (!c.remote) continue;
    const e = on.p[c.uid], same = e && e.g === onRace.go;
    if (same && e.f && !c.done) { c.done = true; c.finishT = e.f / 1000; if (!me.done) setMsg(`🏁 ${c.name} 완주!`, 1500, true); }
    const gone = !c.done && !same && onClock() > 3; // 끊기거나 대기실로 돌아감
    if (gone && !c.gone && !me.done) setMsg(`${c.name} 님이 나갔어요`, 1600, true);
    c.gone = gone; if (c.mesh) c.mesh.visible = !(gone || !e);
  }
  if (state === 'done') {
    const rows = onlineRows(), my = rows.find((r) => r.me).rk, all = cars.every((c) => c.done || c.gone);
    $('resTable').innerHTML = tblHtml(rows);
    $('resTitle').textContent = my === 1 && cars[0] ? '🏆 우승!' : `🏁 ${my}위`;
    $('resSub').dataset.wait = all ? '' : ' · 다른 사람이 들어오는 중…';
  }
}
$('onBtn').onclick = () => { unlockAudio(); onlineOpen(); };
$('onMake').onclick = onlineCreate;
$('onJoin').onclick = () => onlineJoin($('onCode').value.trim());
$('onGo').onclick = onlineGo;
$('onBack').onclick = $('onOut').onclick = () => goHome();
$('onShare').onclick = async () => {
  const u = new URL(location.href.split(/[?#]/)[0]); u.searchParams.set('on', on.code);
  if (new URLSearchParams(location.search).has('test')) u.searchParams.set('test', 1);
  const text = `🏎️ 핸들 레이싱 온라인 대결! 방 번호 ${on.code}`;
  try { if (navigator.share) { await navigator.share({ title: '핸들 레이싱', text, url: u.href }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text}\n${u.href}`); onNote('초대 링크를 복사했어요'); } catch { onNote(u.href); }
};
for (const b of $('onLapSeg').querySelectorAll('button')) b.onclick = () => { onLaps = +b.dataset.v; store.set('hr-onlaps', onLaps); on?.setMeta('laps', onLaps); };

/* ---------------- 루프 ---------------- */
function poseMesh(m, c) {
  m.position.set(c.x, 0, c.z); m.rotation.y = c.h;
  const b = m.userData.body; if (b) { b.rotation.y = -c.da; b.rotation.z = clamp(c.lgS, -1, 1) * 0.045; }
}
// 타이어 연기 (길 밖에서는 흙먼지·눈가루)
const smoke = makeSmoke(scene), blur = makeSpeedBlur(renderer, scene);
aboveBlur(cockpit); aboveBlur(myMesh);
const DUST = TRK.snow ? '#eef4fa' : TRK.volcano ? '#5d4a44' : TRK.desert ? '#cfa873' : '#a08a62';
function smokeStep(dt) {
  if (state === 'race') for (const c of cars) {
    const off = Math.abs(c.lat) > HALF + CURB, s = off ? (c.v > 8 ? 0.5 : 0) : c.v > 9 ? Math.min(1, Math.max(c.slip * 1.6, (Math.abs(c.lgS) - 0.86) * 4)) : 0;
    if (s <= 0.12 || (!c.me && Math.hypot(c.x - rig.position.x, c.z - rig.position.z) > 120 && mode !== 'party')) { c.smk = 0; continue; }
    c.smk = (c.smk || 0) + dt * (14 + 22 * s);
    const h = c.h - c.da, sx = Math.cos(h), sz = -Math.sin(h), fx = -Math.sin(h), fz = -Math.cos(h);
    while (c.smk > 1) {
      c.smk--; c.smS = -(c.smS || 1); const b = 1.35 + Math.random() * c.v * dt;
      smoke.puff(c.x + sx * 0.8 * c.smS - fx * b, c.z + sz * 0.8 * c.smS - fz * b, fx * c.v * 0.22, fz * c.v * 0.22, off ? DUST : '#eceef0', (0.32 + 0.43 * s) * (WX[wx].rain && !off ? 0.5 : 1));
    }
  }
  smoke.step(dt, WX[wx]);
}
let homeT = 0, last = performance.now(), gaugeT = 0, miniT = 0, deltaT = 0, lastGear = 1, mirrorFlip = 0;
function resize() {
  renderer.setSize(VW(), VH(), false);
  camera.aspect = VW() / VH(); camera.updateProjectionMatrix();
  checkRotate();
}
addEventListener('resize', resize); resize();
placeCar(me, 8, 0, true);
refreshHome();
const resume = store.get('hr-resume', null) || ''; if (resume) store.set('hr-resume', null);
const inviteCode = (new URLSearchParams(location.search).get('on') || '').replace(/\D/g, '').slice(0, 4);
if (resume.startsWith('online:')) { onlineOpen(resume.slice(7)); onlineJoin(resume.slice(7)); }
else if (inviteCode) { onlineOpen(inviteCode); history.replaceState(null, '', location.pathname + (location.search.includes('test') ? '?test=1' : '')); }
if (resume === 'season') seasonHome(true); // 시즌 중 트랙을 바꾸느라 새로 열림

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  for (const f of TICK) f(dt);
  if (scene.userData.sea) { scene.userData.sea.offset.x = (now * 0.0000022) % 1; scene.userData.sea.offset.y = (now * 0.0000013) % 1; }
  const { gas: gasOn, brake: brakeOn } = step(dt);
  if (state === 'home') smoke.clear(); else if (state !== 'paused') smokeStep(dt);
  blur.mesh.visible = false;
  if (podium.on) {
    podium.frame(dt);
    scene.userData.sky.position.copy(rig.position); stars.position.copy(rig.position);
    rainStep(dt); rainAt(rig.position.x, rig.position.z); crowdStep(dt, []);
    renderer.render(scene, camera); return;
  }
  if (mode === 'party') { partyFrame(dt); return; }
  if (mode === 'online') onlineFrame(dt);

  // 내 차 시점 (차 안 / 차 밖)
  const off = Math.abs(me.lat) > HALF + CURB, onCurb = !off && Math.abs(me.lat) > HALF;
  const shake = (off ? 0.02 : onCurb ? 0.008 : 0.003) * Math.min(1, me.v / 20) + (bumpT > 0 ? 0.03 : 0);
  const roll = levelOn && gotMotion ? -tilt : 0;
  me.camH += wrap(me.h - me.da * 0.5 - me.camH) * Math.min(1, dt * 4.5);
  rig.position.set(me.x, 0, me.z);
  const showcase = state === 'home'; // 시작 화면: 내 차를 천천히 돌며 보여 준다
  cockpit.visible = !viewOut && !showcase; myMesh.visible = viewOut || showcase;
  if (showcase) {
    homeT += dt; poseMesh(myMesh, me);
    rig.rotation.y = me.h + 2.3 + Math.sin(homeT * 0.12) * 0.9;
    camera.position.set(-2.9, 1.9, 10.5); camera.rotation.set(-0.1, 0, 0);
    camera.fov = 38;
  } else if (viewOut) {
    poseMesh(myMesh, me);
    rig.rotation.y = me.camH;
    const back = 7.2 + me.v * 0.035, up = 2.7 + (myShape === 2 ? 0.5 : 0);
    camera.position.set(wrap(me.h - me.camH) * -1.5 + (Math.random() - 0.5) * shake, up + (Math.random() - 0.5) * shake, back);
    camera.rotation.set(-0.13, 0, roll * 0.5);
    camera.fov = 60 + Math.min(12, me.v * 0.2);
  } else {
    rig.rotation.y = me.h - me.da * 0.7;
    camera.position.set((Math.random() - 0.5) * shake - me.lgS * 0.05, eyeH + (Math.random() - 0.5) * shake, 0);
    camera.rotation.set(-0.035 + (brakeOn ? 0.012 : 0) - (gasOn ? 0.006 : 0), me.steer * -0.04 + me.da * 0.25, roll - me.lgS * 0.018);
    camera.fov = 56 + Math.min(12, me.v * 0.2);
  }
  camera.updateProjectionMatrix();
  wheelSpin.rotation.z = -tilt * (gotMotion ? 1 : 2.2);
  scene.userData.sky.position.copy(rig.position);
  stars.position.copy(rig.position);
  rainStep(dt); rainAt(me.x, me.z);
  crowdStep(dt, state === 'home' ? [] : [me]);
  weatherSound(state !== 'home' && state !== 'paused');
  squealSound(state === 'race' ? Math.max(me.slip, Math.max(0, Math.abs(me.lgS) - 0.75) * 1.2) : 0, me.v);

  // 다른 차 / 유령
  for (const c of cars) if (c.mesh) poseMesh(c.mesh, c);
  ghostMesh.visible = false;
  if (ghost && mode === 'tt' && me.crossed && state !== 'home') {
    const gp = ghostPose(ghost, raceT - me.lapStart);
    if (gp) { ghostMesh.visible = true; ghostMesh.position.set(gp.x, 0, gp.z); ghostMesh.rotation.y = gp.h; }
  }

  // 진동
  const userCtl = state === 'race' && !me.done;
  if (userCtl) {
    const g = gearOf(me.v);
    if (bumpT > 0) { buzz(70, true); bumpT = 0; }
    else if (g !== lastGear) buzz(14, true);
    else if (off && me.v > 3) buzz(28);
    else if (onCurb && me.v > 8) buzz(12);
    else if (me.slip > 0.35) buzz(10);
    lastGear = g;
  } else bumpT = 0;

  gaugeT -= dt;
  if (gaugeT <= 0) { gaugeT = 1 / 20; drawGauge(Math.round(me.v * 3.6), gearOf(me.v), rpmOf(me.v)); }
  engineSound(me, gasOn, state !== 'home' && state !== 'paused', state === 'lights' ? (gasOn ? 0.62 + 0.05 * Math.sin(now * 0.02) : 0.05) : null);

  if (state !== 'home') {
    const lapN = mode === 'online' ? onRace?.laps || LAPS : mode === 'race' ? RACE_LAPS : LAPS, lapNo = Math.min(me.laps.length + 1, lapN);
    $('hLap').textContent = mode === 'quali' ? '퀄리파잉' : `랩 ${lapNo}/${lapN}`;
    $('hTime').textContent = racing() ? fmt(raceT) : fmt(me.crossed ? raceT - me.lapStart : 0);
    $('hBest').textContent = `최고 랩 ${fmt(bestLap)}`;
    if (racing()) $('hPos').textContent = `P${positionOf(me)}/${cars.length}`;
    deltaT -= dt;
    if (deltaT <= 0) {
      deltaT = 0.25;
      const hd = $('hDelta');
      if (ghost && mode === 'tt' && me.crossed && state === 'race') {
        const d = (raceT - me.lapStart) - ghost.tAt[me.idx];
        hd.classList.remove('hide'); hd.classList.toggle('fast', d < 0); hd.classList.toggle('slow', d >= 0);
        hd.textContent = `👻 ${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
      } else hd.classList.add('hide');
    }
    const showBack = userCtl && (me.offT > 0.6 || wrongHold > 1.2);
    const bb = $('backBtn'); bb.classList.toggle('hide', !showBack);
    if (showBack) {
      const txt = me.offT > 0.6 ? `🔄 도로로 돌아가기 · ${Math.max(1, Math.ceil(AUTO_BACK - me.offT))}` : '🔄 도로로 돌아가기';
      if (bb.textContent !== txt) bb.textContent = txt;
    }
    miniT -= dt;
    if (miniT <= 0) {
      miniT = 1 / 15;
      const dots = cars.filter((c) => !c.me).map((c) => ({ x: c.x, z: c.z, r: 6, c: c.color }));
      if (ghostMesh.visible) dots.push({ x: ghostMesh.position.x, z: ghostMesh.position.z, r: 6, c: '#7fd4ff', a: 0.6 });
      dots.push({ x: me.x, z: me.z, r: 8, c: me.color });
      drawMini(dots);
    }
  }

  // 룸미러 (두 프레임에 한 번)
  if (state !== 'home' && !viewOut && (mirrorFlip ^= 1)) {
    renderer.setRenderTarget(mirrorRT); renderer.render(scene, mirrorCam); renderer.setRenderTarget(null);
  }
  if (state === 'race') blur.set(me.v, viewOut ? 0.22 : 0.06, dt);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// 테스트용
window.__game = { THREE, createEngine, revOf, get eng() { return eng; }, get ac() { return ac; }, smoke, blur, makeCarMesh,
  me, get on() { return on; }, onlineOpen, onlineJoin, onlineCreate, onlineGo,
  get cars() { return cars; }, get state() { return state; }, get mode() { return mode; }, get ghost() { return ghost; },
  get raceT() { return raceT; }, P, T, R, N, VT, ghostMesh, camera, renderer, scene,
  setTilt(t) { tilt = t; }, get music() { return music; }, unlockAudio, setState(s) { state = s; }, applyWeather, toggleView, get viewOut() { return viewOut; }, get wx() { return wx; }, get crowdExcite() { return crowdExcite; }, set wxRandom(v) { wxRandom = v; }, startTT, startQuali, startFinal, goHome, openParty, startParty, players, get net() { return net; },
  // 내 차를 자동 운전으로 sec초 진행 (steerFn 없으면 컴퓨터와 같은 운전)
  sim(sec, steerFn, skill = 0.95) {
    const gm = gotMotion; gotMotion = true; const dt = 1 / 60; let t = 0; const brain = aiBrain(skill, 0);
    const st0 = state;
    while (t < sec && (state === 'race' || state === st0)) {
      if (state !== 'race') break;
      if (steerFn === 'auto' || steerFn === 'full') { me.ai = brain; const k = aiControl(me, dt, cars); me.ai = null; tilt = Math.sign(k.s) * Math.pow(Math.abs(k.s), 0.8) * (sensDeg * Math.PI / 180); pedal.gas = steerFn === 'full'; pedal.brake = false; }
      else if (steerFn) { tilt = steerFn(me) * (sensDeg * Math.PI / 180); pedal.gas = true; }
      else { me.ai = brain; const k = aiControl(me, dt, cars); me.ai = null; tilt = Math.sign(k.s) * Math.pow(Math.abs(k.s), 0.8) * (sensDeg * Math.PI / 180); pedal.gas = k.gas; pedal.brake = k.brake; }
      step(dt); t += dt;
    }
    pedal.gas = pedal.brake = false; gotMotion = gm;
    return { t, state, mode, laps: me.laps.slice(), raceT };
  },
};
