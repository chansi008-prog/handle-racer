import * as THREE from 'three';
const VERSION = '1.9'; // 바꿀 때마다 올리기 (index.html, controller.html, controller.js도 같이)
// 새 버전이 올라왔는데 폰·태블릿이 예전 파일을 기억하고 있으면 한 번 새로 받아온다
fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((j) => {
  if (!j?.v || j.v === VERSION) return;
  const u = new URL(location.href);
  if (u.searchParams.get('u') === j.v) return; // 이미 한 번 시도함
  u.searchParams.set('u', j.v); location.replace(u.toString());
}).catch(() => {});
import { createMusic } from './music.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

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
const hemi = new THREE.HemisphereLight('#dff0ff', '#4a6a2a', 1.15); scene.add(hemi);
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
  scene.userData.roadMat = new THREE.MeshLambertMaterial({ map: tex });
  ribbon(-HALF, HALF, 0.03, 12, scene.userData.roadMat);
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
  const mat = new THREE.MeshLambertMaterial({ color: '#6c8aa3', flatShading: true }); scene.userData.mtMat = mat;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + Math.random() * 0.2, r = 1250 + Math.random() * 250;
    const h = 140 + Math.random() * 200, w = 220 + Math.random() * 200;
    const mt = new THREE.Mesh(new THREE.ConeGeometry(w, h, 5 + (i % 3)), mat);
    mt.position.set(CX + Math.cos(a) * r, h / 2 - 5, CZ + Math.sin(a) * r); mt.rotation.y = Math.random() * 3;
    scene.add(mt);
  }
  const cm = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#bbbbbb', fog: false });
  scene.userData.cloudMat = cm; scene.userData.clouds = [];
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group(); const a = Math.random() * Math.PI * 2, r = 500 + Math.random() * 900;
    for (let j = 0; j < 4; j++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(30 + Math.random() * 25, 10, 8), cm);
      b.position.set(j * 40 - 60, Math.random() * 12, Math.random() * 20); b.scale.y = 0.5; g.add(b);
    }
    g.position.set(CX + Math.cos(a) * r, 260 + Math.random() * 160, CZ + Math.sin(a) * r); scene.add(g); scene.userData.clouds.push(g);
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
let eyeH = EYE;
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
  cockpit.userData.parts = { paint, hood, hoodBulge, roof, pillars: cockpit.children.filter((m) => m.geometry?.parameters?.height === 1.05) };
  // 룸미러
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.03), darker);
  mirror.position.set(0.12, 1.44, -0.72); cockpit.add(mirror);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.07), new THREE.MeshBasicMaterial({ color: '#8fa9bf' }));
  glass.position.set(0.12, 1.44, -0.704); cockpit.add(glass); cockpit.userData.glass = glass;
  cockpit.userData.parts.mirror = mirror;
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

/* ---------------- 차 모형 (5가지 모양) ---------------- */
// 차종별 특징: top 최고속도, acc 가속, turn 방향 전환, grip 커브 접지, off 풀밭, rain 빗길, mass 무게(부딪힘)
const SHAPES = [
  { name: '스포츠카', icon: '🏎️', eye: 1.15, desc: '뭐든 고르게 잘하는 차', st: { top: 1.0, acc: 1.0, turn: 1.0, grip: 1.0, off: 1.0, rain: 1.0, mass: 1.0 } },
  { name: '포뮬러', icon: '🏁', eye: 0.95, desc: '가장 빠르고 잘 붙지만 풀밭·빗길에 약해요', st: { top: 1.03, acc: 1.06, turn: 1.05, grip: 1.05, off: 0.7, rain: 0.88, mass: 0.8 } },
  { name: 'SUV', icon: '🚙', eye: 1.5, desc: '느리지만 풀밭·빗길에 강하고 부딪혀도 끄떡없어요', st: { top: 0.96, acc: 0.94, turn: 0.93, grip: 0.97, off: 1.55, rain: 1.12, mass: 1.5 } },
  { name: '클래식', icon: '🚗', eye: 1.2, desc: '천천히 출발하지만 직선 끝 속도가 높아요', st: { top: 1.06, acc: 0.88, turn: 0.95, grip: 0.98, off: 1.0, rain: 1.0, mass: 1.2 } },
  { name: '꼬마차', icon: '🚐', eye: 1.35, desc: '최고 속도는 낮지만 출발이 빠르고 핸들이 날렵해요', st: { top: 0.9, acc: 1.18, turn: 1.18, grip: 1.06, off: 1.1, rain: 1.0, mass: 0.75 } },
];
const statOf = (shape) => SHAPES[shape]?.st || SHAPES[0].st;
const CAR_COLORS = ['#e8402a', '#1f8fff', '#22b35a', '#ffb300', '#8a4fd8', '#ff7ac8', '#f4f4f4', '#2b2f36'];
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
const SHARED = new Set([tireMat, lampMat, tailMat, chromeMat, rimMat, trimMat, glassMat, whiteMat, plateMat]);
const numTex = {};
function numberTex(n) { // 문짝 번호판
  return (numTex[n] ||= canvasTex(64, 64, (c) => {
    c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 30, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111'; c.font = 'bold 34px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(n), 32, 34);
  }));
}
const _o = new THREE.Object3D();
// 부품을 모아 재질별로 한 덩어리로 합친다 (차가 많아도 가볍게)
function buildCar(g, color, ghost, shape) {
  const paint = ghost ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.33, depthWrite: false })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.35 });
  const parts = new Map();
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
    if (ghost && mat !== paint) { if (mat === tireMat || mat === glassMat || mat === trimMat) mat = paint; else return; }
    _o.position.set(x, y, z); _o.scale.set(sx, sy, sz); _o.rotation.set(rx, ry, rz); _o.updateMatrix();
    const gg = geo.clone().applyMatrix4(_o.matrix);
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(gg);
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r1, r2, h, n = 12) => new THREE.CylinderGeometry(r1, r2, h, n);
  const ball = new THREE.SphereGeometry(1, 16, 10);
  const sym = (fn) => { fn(-1); fn(1); };
  // 바퀴: 타이어 + 휠 + 가운데 캡
  const wheel = (x, z, r, w, rimC = rimMat, white = false) => {
    const s = Math.sign(x);
    add(cyl(r, r, w, 18), tireMat, x, r, z, 1, 1, 1, 0, 0, Math.PI / 2);
    add(cyl(r * 0.62, r * 0.62, 0.04, 14), rimC, x + s * (w / 2), r, z, 1, 1, 1, 0, 0, Math.PI / 2);
    if (white) add(cyl(r * 0.82, r * 0.82, 0.03, 18), whiteMat, x + s * (w / 2 - 0.005), r, z, 1, 1, 1, 0, 0, Math.PI / 2);
    add(cyl(r * 0.18, r * 0.18, 0.07, 8), chromeMat, x + s * (w / 2 + 0.02), r, z, 1, 1, 1, 0, 0, Math.PI / 2);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; add(box(0.03, r * 1.05, 0.06), rimC, x + s * (w / 2 + 0.01), r, z, 1, 1, 1, a, 0, 0); }
  };
  const mirrors = (x, y, z) => sym((s) => { add(box(0.22, 0.04, 0.05), paint, s * (x - 0.1), y, z); add(box(0.1, 0.12, 0.16), paint, s * x, y + 0.04, z); add(box(0.02, 0.09, 0.12), glassMat, s * (x + 0.05), y + 0.04, z); });
  const plates = (y, zf, zr) => { add(box(0.5, 0.13, 0.03), plateMat, 0, y, zf); add(box(0.5, 0.13, 0.03), plateMat, 0, y, zr); };
  const num = 1 + Math.floor(Math.random() * 98);
  const decals = [];
  const doorNum = (x, y, z, size = 0.5) => { if (!ghost) decals.push([x, y, z, size]); };

  if (shape === 1) { // 포뮬러
    add(box(0.5, 0.26, 1.7), paint, 0, 0.42, -1.6);                 // 앞코
    add(cyl(0.12, 0.25, 0.6, 10), paint, 0, 0.42, -2.6, 1, 1, 1, Math.PI / 2, 0, 0);
    add(box(0.82, 0.46, 2.3), paint, 0, 0.5, 0.4);                  // 몸통
    sym((s) => add(box(0.42, 0.36, 1.5), paint, s * 0.62, 0.38, 0.55)); // 옆 공기 흡입구
    sym((s) => add(box(0.3, 0.26, 0.05), trimMat, s * 0.62, 0.4, -0.2));
    add(box(0.42, 0.5, 1.2), paint, 0, 0.88, 0.9);                  // 엔진 덮개
    add(box(0.26, 0.24, 0.3), trimMat, 0, 1.08, 0.35);              // 공기 흡입구(머리 위)
    add(box(2.1, 0.05, 0.5), paint, 0, 0.16, -2.55);                // 앞날개
    add(box(2.0, 0.05, 0.25), trimMat, 0, 0.24, -2.45);
    sym((s) => add(box(0.04, 0.3, 0.6), paint, s * 1.05, 0.25, -2.5));
    add(box(1.6, 0.06, 0.42), trimMat, 0, 1.08, 2.05);              // 뒷날개 2단
    add(box(1.6, 0.05, 0.3), paint, 0, 0.96, 2.15);
    sym((s) => add(box(0.05, 0.62, 0.62), paint, s * 0.8, 0.82, 2.05));
    add(box(0.12, 0.5, 0.12), trimMat, 0, 0.78, 1.85);
    // 헤일로(머리 보호대)와 운전자 헬멧
    add(box(0.06, 0.06, 0.6), trimMat, 0, 1.12, -0.25, 1, 1, 1, -0.15, 0, 0);
    sym((s) => add(box(0.05, 0.3, 0.05), trimMat, s * 0.28, 0.95, 0.1));
    add(box(0.6, 0.05, 0.06), trimMat, 0, 1.1, 0.1);
    add(ball, mk1('#ffcc00'), 0, 0.92, 0.12, 0.2, 0.2, 0.22);
    add(box(0.3, 0.07, 0.03), glassMat, 0, 0.94, -0.1);
    // 서스펜션 팔
    for (const [z, x] of [[-1.55, 1.0], [1.45, 1.0]]) sym((s) => { add(box(0.7, 0.03, 0.05), trimMat, s * x * 0.62, 0.42, z - 0.08, 1, 1, 1, 0, 0.15 * s, 0); add(box(0.7, 0.03, 0.05), trimMat, s * x * 0.62, 0.32, z + 0.08, 1, 1, 1, 0, -0.15 * s, 0); });
    sym((s) => add(box(0.06, 0.14, 0.25), trimMat, s * 0.42, 0.98, -0.55)); // 거울
    wheel(-1.0, -1.55, 0.34, 0.38); wheel(1.0, -1.55, 0.34, 0.38);
    wheel(-1.0, 1.45, 0.42, 0.5); wheel(1.0, 1.45, 0.42, 0.5);
    add(box(0.18, 0.12, 0.04), tailMat, 0, 0.6, 2.38);
    doorNum(0, 0.65, -1.3, 0.34);
  } else if (shape === 2) { // SUV
    add(box(2.0, 0.85, 4.4), paint, 0, 0.98, 0);
    add(box(1.86, 0.66, 2.8), glassMat, 0, 1.72, 0.35);            // 유리 실내
    sym((s) => { add(box(0.06, 0.62, 0.12), paint, s * 0.93, 1.72, -1.0); add(box(0.06, 0.62, 0.1), paint, s * 0.93, 1.72, 0.25); add(box(0.06, 0.62, 0.14), paint, s * 0.93, 1.72, 1.72); }); // 기둥
    add(box(1.92, 0.1, 2.9), paint, 0, 2.08, 0.35);                 // 지붕
    sym((s) => add(box(0.06, 0.08, 2.4), chromeMat, s * 0.75, 2.18, 0.35)); // 루프랙
    for (const z of [-0.5, 1.2]) add(box(1.5, 0.04, 0.06), chromeMat, 0, 2.2, z);
    add(box(2.08, 0.28, 0.3), trimMat, 0, 0.55, -2.22); add(box(2.08, 0.28, 0.3), trimMat, 0, 0.55, 2.22); // 범퍼
    add(box(1.2, 0.42, 0.05), trimMat, 0, 1.05, -2.21);             // 그릴
    for (let k = -2; k <= 2; k++) add(box(1.15, 0.03, 0.03), chromeMat, 0, 1.05 + k * 0.08, -2.24);
    sym((s) => { for (const z of [-1.45, 1.45]) add(box(0.14, 0.18, 1.2), trimMat, s * 1.03, 1.0, z); }); // 바퀴 덮개
    sym((s) => add(box(0.18, 0.06, 1.6), chromeMat, s * 1.05, 0.5, 0));  // 발판
    add(cyl(0.42, 0.42, 0.25, 16), tireMat, 0, 1.15, 2.33, 1, 1, 1, Math.PI / 2, 0, 0); // 뒤 스페어 타이어
    add(cyl(0.24, 0.24, 0.27, 12), rimMat, 0, 1.15, 2.33, 1, 1, 1, Math.PI / 2, 0, 0);
    mirrors(1.05, 1.45, -0.95);
    for (const x of [-1.0, 1.0]) for (const z of [-1.45, 1.45]) wheel(x, z, 0.46, 0.38, rimMat);
    sym((s) => add(box(0.36, 0.14, 0.05), lampMat, s * 0.78, 1.15, -2.21)); sym((s) => add(box(0.12, 0.4, 0.05), tailMat, s * 0.9, 1.15, 2.21));
    plates(0.6, -2.38, 2.38);
  } else if (shape === 3) { // 클래식
    add(ball, paint, 0, 0.62, 0, 1.0, 0.42, 2.25);
    add(ball, glassMat, 0, 0.98, 0.3, 0.76, 0.46, 1.08);
    add(ball, paint, 0, 1.08, 0.36, 0.7, 0.36, 0.92);              // 둥근 지붕
    sym((s) => { for (const sz of [-1, 1]) add(ball, paint, s * 0.85, 0.55, sz * 1.38, 0.32, 0.36, 0.64); });
    sym((s) => add(box(0.16, 0.05, 1.5), chromeMat, s * 0.98, 0.32, 0)); // 발판
    for (const z of [-2.18, 2.2]) add(cyl(0.07, 0.07, 1.9, 10), chromeMat, 0, 0.42, z, 1, 1, 1, 0, 0, Math.PI / 2); // 크롬 범퍼
    for (let k = -3; k <= 3; k++) add(box(0.03, 0.32, 0.03), chromeMat, k * 0.07, 0.62, -2.2); // 세로 그릴
    add(box(0.5, 0.04, 0.04), chromeMat, 0, 0.8, -2.15);
    add(box(0.05, 0.12, 0.2), chromeMat, 0, 0.92, -1.85);           // 보닛 장식
    sym((s) => { add(cyl(0.16, 0.16, 0.06, 14), chromeMat, s * 0.58, 0.72, -2.02, 1, 1, 1, Math.PI / 2, 0, 0); add(cyl(0.12, 0.12, 0.07, 14), lampMat, s * 0.58, 0.72, -2.04, 1, 1, 1, Math.PI / 2, 0, 0); });
    sym((s) => add(box(0.06, 0.28, 0.4), paint, s * 0.55, 0.92, 1.95)); // 뒤 지느러미
    sym((s) => add(cyl(0.08, 0.08, 0.05, 10), tailMat, s * 0.55, 0.78, 2.17, 1, 1, 1, Math.PI / 2, 0, 0));
    mirrors(0.9, 0.86, -0.75);
    for (const x of [-0.92, 0.92]) for (const z of [-1.38, 1.38]) wheel(x, z, 0.36, 0.28, chromeMat, true);
    plates(0.42, -2.3, 2.32);
    doorNum(0, 0.68, 0.15, 0.5);
  } else if (shape === 4) { // 꼬마차
    add(box(1.75, 0.8, 3.0), paint, 0, 0.78, 0);
    add(box(1.66, 0.66, 2.1), glassMat, 0, 1.5, 0.22);
    add(box(1.72, 0.1, 2.2), whiteMat, 0, 1.87, 0.22);              // 흰 지붕 (투톤)
    sym((s) => { add(box(0.05, 0.64, 0.1), paint, s * 0.83, 1.5, -0.8); add(box(0.05, 0.64, 0.1), paint, s * 0.83, 1.5, 1.22); });
    add(box(1.8, 0.24, 0.16), trimMat, 0, 0.42, -1.52); add(box(1.8, 0.24, 0.16), trimMat, 0, 0.42, 1.52); // 범퍼
    add(box(0.7, 0.14, 0.04), trimMat, 0, 0.72, -1.51);              // 웃는 그릴
    sym((s) => { add(cyl(0.16, 0.16, 0.05, 14), chromeMat, s * 0.58, 0.9, -1.51, 1, 1, 1, Math.PI / 2, 0, 0); add(cyl(0.12, 0.12, 0.06, 14), lampMat, s * 0.58, 0.9, -1.53, 1, 1, 1, Math.PI / 2, 0, 0); });
    sym((s) => add(box(0.05, 0.1, 2.6), whiteMat, s * 0.88, 0.95, 0)); // 옆 줄무늬
    add(box(0.02, 0.5, 0.02), trimMat, 0.55, 2.15, 1.0);             // 안테나
    sym((s) => add(box(0.18, 0.18, 0.05), tailMat, s * 0.65, 0.95, 1.51));
    mirrors(0.95, 1.25, -0.85);
    for (const x of [-0.88, 0.88]) for (const z of [-1.0, 1.0]) wheel(x, z, 0.32, 0.3, whiteMat);
    plates(0.42, -1.61, 1.61);
  } else { // 스포츠카
    add(box(1.9, 0.48, 4.2), paint, 0, 0.55, 0);
    add(box(1.72, 0.24, 0.8), paint, 0, 0.42, -2.45);               // 앞코
    add(box(1.5, 0.42, 1.8), glassMat, 0, 1.0, 0.25);               // 유리 실내
    add(box(1.42, 0.06, 1.2), paint, 0, 1.23, 0.4);                 // 지붕
    sym((s) => add(box(0.06, 0.4, 0.1), paint, s * 0.74, 1.0, -0.62));
    add(box(1.95, 0.06, 0.45), trimMat, 0, 1.14, 1.95);             // 뒷날개
    sym((s) => { add(box(0.06, 0.3, 0.45), trimMat, s * 0.95, 1.0, 1.95); add(box(0.08, 0.34, 0.08), trimMat, s * 0.6, 0.9, 1.95); });
    add(box(1.8, 0.06, 0.4), trimMat, 0, 0.28, -2.78);              // 앞 스플리터
    add(box(1.7, 0.18, 0.2), trimMat, 0, 0.36, 2.1);                // 디퓨저
    sym((s) => { add(cyl(0.07, 0.07, 0.2, 10), chromeMat, s * 0.35, 0.36, 2.18, 1, 1, 1, Math.PI / 2, 0, 0); }); // 배기구
    sym((s) => add(box(0.04, 0.2, 0.6), trimMat, s * 0.96, 0.6, 0.65)); // 옆 흡입구
    if (!ghost) { add(box(0.36, 0.49, 4.22), whiteMat, 0, 0.555, 0); add(box(0.36, 0.25, 0.82), whiteMat, 0, 0.425, -2.45); add(box(0.36, 0.065, 1.22), whiteMat, 0, 1.235, 0.4); }
    mirrors(0.98, 0.9, -0.55);
    for (const x of [-0.95, 0.95]) for (const z of [-1.4, 1.4]) wheel(x, z, 0.36, 0.3, rimMat);
    sym((s) => add(box(0.44, 0.1, 0.05), lampMat, s * 0.6, 0.48, -2.86)); sym((s) => add(box(0.44, 0.1, 0.05), tailMat, s * 0.6, 0.66, 2.11));
    doorNum(0, 0.6, 0.1, 0.5);
  }
  function mk1(c) { return ghost ? paint : (mk1.m ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 })); }
  // 재질별로 합치기
  for (const [mat, list] of parts) {
    const geo = mergeGeometries(list, false);
    list.forEach((x) => x.dispose());
    if (!geo) continue;
    const m = new THREE.Mesh(geo, mat); g.add(m);
  }
  // 문짝 번호 (양쪽)
  if (decals.length) {
    const dm = new THREE.MeshBasicMaterial({ map: numberTex(num), transparent: true });
    for (const [x, y, z, size] of decals) {
      const w = shape === 1 ? 0.27 : shape === 3 ? 1.01 : 0.965;
      for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(size, size), dm); p.position.set(s * w, y, z); p.rotation.y = s * Math.PI / 2; g.add(p); }
    }
  }
}
// 바깥 그룹(위치·방향) 안에 body(쏠림·미끄러짐 각도)를 둔다
function makeCarMesh(color, ghost = false, shape = 0, parent = scene) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body); g.userData.body = body;
  buildCar(body, color, ghost, shape);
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
  g.userData.look = color + shape;
}

/* ---------------- 내 차 고르기 / 운전석 모양 ---------------- */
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
  P_.hood.scale.set(open ? 0.32 : shape === 2 ? 1.12 : 1, shape === 2 ? 1.6 : 1, shape === 4 ? 0.5 : 1);
  P_.hood.position.z = shape === 4 ? -1.7 : -2.25;
  P_.hoodBulge.visible = shape === 0 || shape === 3;
  P_.hoodBulge.position.z = P_.hood.position.z;
}
applyCockpit(myShape, myColor);

/* ---------------- 날씨 ---------------- */
const WX = [
  { name: '☀️ 맑음', top: '#3f8fe0', bot: '#cfe6fb', fog: [260, 1700], hemi: 1.15, sun: 1.6, sunC: '#fff6e0', mt: '#6c8aa3', cloud: '#bbbbbb' },
  { name: '☁️ 흐림', top: '#7a8796', bot: '#c2c9d1', fog: [200, 1300], hemi: 1.0, sun: 0.55, sunC: '#e8ecf0', mt: '#76838f', cloud: '#7d858d' },
  { name: '🌧️ 비', top: '#46505b', bot: '#8a949f', fog: [80, 650], hemi: 0.85, sun: 0.3, sunC: '#dfe6ee', mt: '#5c6670', cloud: '#5a6168', grip: 0.8, rain: true, road: '#8f949b' },
  { name: '🌫️ 안개', top: '#c3cad0', bot: '#d3d8dd', fog: [20, 210], hemi: 1.0, sun: 0.45, sunC: '#ffffff', mt: '#9aa4ad', cloud: null },
  { name: '🌇 노을', top: '#34478a', bot: '#ff9858', fog: [220, 1500], hemi: 0.8, sun: 1.5, sunC: '#ffa060', mt: '#7a5a78', cloud: '#c06a50', sunPos: [-900, 110, 300] },
  { name: '🌙 밤', top: '#040814', bot: '#18213b', fog: [70, 650], hemi: 0.25, sun: 0.2, sunC: '#9fb4ff', mt: '#1a2236', cloud: '#141a28', night: true, road: '#9aa0aa' },
];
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
  const sky = scene.userData.sky.material.uniforms; sky.top.value.set(w.top); sky.bot.value.set(w.bot);
  scene.background.set(w.bot); scene.fog.color.set(w.bot); scene.fog.near = w.fog[0]; scene.fog.far = w.fog[1];
  hemi.intensity = w.night && party ? 0.55 : w.hemi; sun.intensity = w.sun; sun.color.set(w.sunC);
  sun.position.set(...(w.sunPos || [-300, 500, 200]));
  scene.userData.mtMat.color.set(w.mt);
  for (const c of scene.userData.clouds) c.visible = !!w.cloud;
  if (w.cloud) { scene.userData.cloudMat.emissive.set(w.cloud); scene.userData.cloudMat.color.set(w.night ? '#202838' : '#ffffff'); }
  scene.userData.roadMat.color.set(w.road || '#ffffff');
  stars.visible = !!w.night; rain.visible = !!w.rain;
  headL.intensity = w.night ? 380 : 0;
  wGrip = w.grip || 1;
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
  el.addEventListener('pointerdown', (e) => { ids.add(e.pointerId); el.setPointerCapture?.(e.pointerId); upd(); unlockAudio(); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, (e) => { ids.delete(e.pointerId); upd(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPedal($('gas'), 'gas'); bindPedal($('brake'), 'brake');

/* ---------------- 진동 ---------------- */
// 안드로이드: navigator.vibrate. 아이폰은 웹 진동을 막아 두어서, 숨은 스위치를 눌러 짧은 '톡'만 시도한다.
let lastBuzz = 0, iosSw = null;
const canVib = typeof navigator.vibrate === 'function';
function buzz(ms, force = false) {
  if (!vibOn) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return; // 화면을 한 번도 안 눌렀으면 브라우저가 막음
  const now = performance.now(), gap = canVib ? ms + 35 : 160;
  if (!force && now - lastBuzz < gap) return;
  lastBuzz = now;
  if (canVib) { try { navigator.vibrate(ms); } catch {} return; }
  try {
    if (!iosSw) {
      const l = document.createElement('label'); l.style.cssText = 'position:fixed;left:-200px;top:0;opacity:0;pointer-events:none';
      const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i);
      document.body.appendChild(l); iosSw = l;
    }
    iosSw.click();
  } catch {}
}

/* ---------------- 소리 ---------------- */
let ac = null, eng = null, music = null;
const MUSIC_VOL = 0.32;
let musicOn = store.get('hr-music', true);
const mus = (fn, ...a) => { try { music?.[fn](...a); } catch {} };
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
    // 타이어 끼익
    const sq = ac.createOscillator(); sq.type = 'triangle'; sq.frequency.value = 1150;
    const vib = ac.createOscillator(), vibG = ac.createGain(); vib.frequency.value = 11; vibG.gain.value = 70; vib.connect(vibG); vibG.connect(sq.frequency); vib.start();
    const sqF = ac.createBiquadFilter(); sqF.type = 'bandpass'; sqF.frequency.value = 1300; sqF.Q.value = 2;
    const sqG = ac.createGain(); sqG.gain.value = 0;
    sq.connect(sqF); sqF.connect(sqG); sqG.connect(ac.destination); sq.start();
    Object.assign(eng, { crowdG, bp, rainG, sqG, sq });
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
  eng.sqG.gain.setTargetAtTime(level > 0.08 && v > 8 ? Math.min(0.05, level * 0.06) : 0, t, 0.05);
  eng.sq.frequency.setTargetAtTime(1000 + level * 400, t, 0.1);
}
function engineSound(rpm, throttle, on) {
  if (!eng) return;
  const t = ac.currentTime, f = 42 + rpm * 120;
  eng.o1.frequency.setTargetAtTime(f, t, 0.03);
  eng.o2.frequency.setTargetAtTime(f / 2, t, 0.03);
  eng.lp.frequency.setTargetAtTime(500 + throttle * 900 + rpm * 500, t, 0.05);
  eng.gain.gain.setTargetAtTime(on ? 0.05 + throttle * 0.07 : 0, t, 0.08);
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
function gearOf(v) { let g = 1; while (g < 6 && v > GEARS[g]) g++; return g; }
function rpmOf(v) { const g = gearOf(v), lo = GEARS[g - 1], hi = Math.min(GEARS[g], 60); return 0.3 + 0.7 * Math.min(1, (v - lo) / (hi - lo)); }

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
    VT[i] = Math.min(58, Math.sqrt((GRIP * 0.92) / Math.max(k, 1e-5)));
  }
  for (let pass = 0; pass < 2; pass++) for (let i = N - 1; i >= 0; i--) {
    const j = (i + 1) % N; VT[i] = Math.min(VT[i], Math.sqrt(VT[j] * VT[j] + 2 * 20 * SEG));
  }
}
const AI_SET = [
  { name: '번개', color: '#2d6cdf' }, { name: '바람', color: '#f2c230' }, { name: '불꽃', color: '#f07a1a' },
  { name: '초록별', color: '#2fae5a' }, { name: '보라매', color: '#8a4fd8' },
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
  aiMeshes.forEach((m, i) => { const sh = Math.floor(Math.random() * SHAPES.length); restyleCar(m, AI_SET[i].color, sh); ais[i].shape = sh; ais[i].st = statOf(sh); });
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
const localGhost = () => store.get('hr-ghost', null);

/* ---------------- 게임 상태 ---------------- */
let state = 'home';     // home | calib | lights | race | paused | done
let mode = 'tt';        // tt(기록 도전) | quali | race
let raceT = 0, wrongT = 0;
const LAPS = 3, RACE_LAPS = 3;
let bestLap = store.get('hr-bestlap', null);
let myName = store.get('hr-name', '');
let wins = store.get('hr-wins', 0);
let quali = [];        // [{car, t}]
let gridOrder = [];
let newBestThisRun = false;
const fmt = (t) => { if (t == null || !isFinite(t)) return '--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const FAST = new URLSearchParams(location.search).has('fast');

function showOnly(id) {
  for (const k of ['home', 'calib', 'pause', 'result', 'board', 'party', 'garage']) $(k).classList.toggle('hide', k !== id);
}
function setMsg(text, ms = 1200, small = false) {
  const m = $('msg'); m.textContent = text; m.classList.toggle('small', small); m.classList.add('on');
  clearTimeout(setMsg.t); setMsg.t = setTimeout(() => m.classList.remove('on'), ms);
}
function refreshHome() {
  const bits = [];
  if (bestLap) bits.push(`최고 랩 <b>${fmt(bestLap)}</b>`);
  if (wins) bits.push(`리얼 레이싱 우승 <b>${wins}</b>회`);
  $('homeBest').innerHTML = bits.join(' · ');
  for (const b of $('diffSeg').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.d === diff);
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
  $('hPos').classList.toggle('hide', mode !== 'race');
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
  calibrate(() => { state = 'race'; mus('hit'); setMsg(`${w.name} · 퀄리파잉 · 한 바퀴 기록`, 2000, true); }, '퀄리파잉 · 핸들을 똑바로 잡아 주세요');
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
      main: ['🏁 결승 출발', startFinal], alt: ['퀄리파잉 다시 하기', startQuali],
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
  setTimeout(() => {
    openResult({
      title: pos === 1 ? '🏆 우승!' : `결승 ${pos}위`, time: fmt(me.finishT),
      sub: `${DIFF_NAME[diff]} · ${RACE_LAPS}바퀴 · 최고 랩 ${fmt(Math.min(...me.laps))}`,
      rows: order.map((o, i) => ({ rk: i + 1, name: o.c.me ? myLabel() : o.c.name, color: o.c.color, val: fmt(o.t), gap: i ? `+${(o.t - order[0].t).toFixed(2)}` : '', me: o.c.me })),
      main: ['퀄리파잉부터 다시', startQuali], alt: ['같은 출발 순서로 결승 다시', startFinal],
    });
  }, FAST ? 0 : 1500);
}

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
function openResult(o) {
  $('resTitle').textContent = o.title; $('resTime').textContent = o.time || '';
  $('resSub').innerHTML = o.sub || '';
  $('resNew').classList.toggle('hide', !newBestThisRun);
  $('resNew').textContent = `🎉 새 최고 랩 ${fmt(bestLap)}!`;
  $('resTable').innerHTML = (o.rows || []).map((r) => `<div class="row${r.me ? ' me' : ''}"><span class="rk">${r.rk}</span>
    <span class="nm"><i class="dot" style="background:${r.color}"></i>${esc(r.name)}</span><span>${r.val}</span><span class="gap">${r.gap || ''}</span></div>`).join('');
  $('resTable').classList.toggle('hide', !o.rows);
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
const rank = () => (rankMod ||= import('./rank.js'));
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
  if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false); }
  applyCockpit(myShape, myColor); cockpit.userData.glass.visible = myShape !== 1;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  headL.intensity = WX[wx].night ? 380 : 0; hemi.intensity = WX[wx].hemi;
}
function pauseGame() { if (state !== 'race') return; state = 'paused'; showOnly('pause'); mus('pause', true); }
function goHome() {
  state = 'home'; mode = 'tt'; cars = [me]; placeCar(me, 8, 0, true); ghost = null;
  $('hud').classList.add('hide'); $('pedals').classList.add('hide'); $('lights').classList.add('hide');
  for (const a of aiMeshes) a.visible = false; ghostMesh.visible = false;
  $('pv').classList.add('hide'); restoreSolo(); applyWeather(0); mus('stop');
  for (const m of [...pMeshes, ...pAiMeshes]) m.visible = false;
  refreshHome(); showOnly('home');
}
/* ---------------- 차고 (내 차 고르기) ---------------- */
let gar = null;
function carLabel() { $('carBtn').innerHTML = `<i class="dot" style="background:${myColor}"></i>${SHAPES[myShape].icon} 내 차 · ${SHAPES[myShape].name} · ${viewOut ? '차 밖 시점' : '차 안 시점'}`; }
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
    for (const b of $('gShapes').querySelectorAll('button')) b.onclick = () => { myShape = +b.dataset.i; garageSync(); };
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
const STAT_ROWS = [['최고 속도', 'top', 0.88, 1.08], ['가속', 'acc', 0.8, 1.2], ['방향 전환', 'turn', 0.85, 1.2], ['커브 접지', 'grip', 0.88, 1.12], ['풀밭·빗길', 'offr', 0.75, 1.35]];
function drawStats() {
  const el = $('gStats'); if (!el) return;
  const st = statOf(myShape);
  el.innerHTML = `<p class="g-desc">${SHAPES[myShape].desc}</p>` + STAT_ROWS.map(([n, k, lo, hi]) => {
    const v = k === 'offr' ? (st.off + st.rain) / 2 : st[k];
    const pct = Math.round(Math.max(0.08, Math.min(1, (v - lo) / (hi - lo))) * 100);
    return `<div class="g-stat"><span>${n}</span><i><b style="width:${pct}%"></b></i></div>`;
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
$('realBtn').onclick = async () => { unlockAudio(); await askSensors(); startQuali(); };
$('boardBtn').onclick = openBoard;
$('boardClose').onclick = () => showOnly('home');
for (const b of $('diffSeg').querySelectorAll('button')) b.onclick = () => { diff = +b.dataset.d; store.set('hr-diff', diff); refreshHome(); };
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
$('ver').textContent = `버전 ${VERSION}`;

function checkRotate() {
  const portrait = innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches;
  $('rotate').classList.toggle('hide', !portrait);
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
  if (ev === 'start') { rec = []; if (mode !== 'race') { setMsg('기록 시작!', 800, true); buzz(30, true); } return; }
  if (ev !== 'lap') return;
  const lt = me.laps[me.laps.length - 1];
  buzz(60, true);
  // 최고 랩이면 유령 저장
  if (mode !== 'race' || true) {
    if (bestLap == null || lt < bestLap) {
      bestLap = lt; store.set('hr-bestlap', lt); newBestThisRun = true;
      if (rec.length > 30) store.set('hr-ghost', { t: lt, p: rec.slice() });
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
  const driving = state === 'race' || (state === 'done' && (mode === 'race' || mode === 'party'));
  const userDrive = state === 'race' && !me.done;
  const s = steerInput();
  me.steer = s;
  let gasOn = userDrive && !!(pedal.gas || keys.ArrowUp || keys.w || (autoGas && !pedal.brake && !keys.ArrowDown));
  let brakeOn = userDrive && !!(pedal.brake || keys.ArrowDown || keys.s);
  if (state === 'lights') { myCtl = { gas: !!(pedal.gas || keys.ArrowUp || keys.w), brake: false }; return myCtl; }
  if (!driving) { // 멈춘 상태: 제자리
    if (state === 'home' || state === 'calib') { for (let i = 0; i < 2; i++) physics(me, dt / 2, false, true, 0); }
    myCtl = { gas: false, brake: false }; return myCtl;
  }
  const sub = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / sub;
  for (let i = 0; i < sub; i++) {
    for (const c of cars) {
      let ctl;
      if (c.me) {
        if (me.done) { me.ai = me.ai || coolBrain; ctl = aiControl(me, h, cars); }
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
    if (cars.length > 1) collide(cars);
    raceT += h;
    if (state !== 'race' && !(state === 'done' && (mode === 'race' || mode === 'party'))) break;
  }
  // 유령 기록 (0.1초마다)
  if (mode !== 'race' && me.crossed && state === 'race') {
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
const P_COLORS = ['#e8402a', '#1f8fff', '#22b35a', '#ffb300', '#8a4fd8', '#ff7ac8', '#f4f4f4', '#2b2f36'];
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
  engineSound(0, 0, false); squealSound(0, 0); weatherSound(true);
  myMesh.visible = false; cockpit.visible = false;
  const humans = cars.filter((c) => c.human).sort((a, b) => a.pe.slot - b.pe.slot);
  for (const c of cars) if (c.mesh) poseMesh(c.mesh, c);
  scene.userData.sky.position.set(CX, 0, CZ);
  // 칸이 많으면 화질을 낮춰 버벅임 줄이기
  const pr = humans.length > 4 ? 1 : Math.min(devicePixelRatio || 1, humans.length > 2 ? 1.25 : 1.75);
  if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false); }
  const W = innerWidth, H = innerHeight, rects = pLayout(humans.length, W, H);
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
      drawGauge(Math.round(c.v * 3.6), gearOf(c.v), rpmOf(c.v));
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
    const r = spare, y = H - r.y - r.h; topCam.aspect = r.w / r.h; topCam.position.set(CX, 520, CZ + 40); topCam.lookAt(CX, 0, CZ); topCam.updateProjectionMatrix();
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
      const g = gearOf(c.v), onCurb = !off && Math.abs(c.lat) > HALF && Math.abs(c.lat) <= HALF + CURB;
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

/* ---------------- 루프 ---------------- */
function poseMesh(m, c) {
  m.position.set(c.x, 0, c.z); m.rotation.y = c.h;
  const b = m.userData.body; if (b) { b.rotation.y = -c.da; b.rotation.z = clamp(c.lgS, -1, 1) * 0.045; }
}
let last = performance.now(), gaugeT = 0, miniT = 0, deltaT = 0, lastGear = 1, mirrorFlip = 0;
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  checkRotate();
}
addEventListener('resize', resize); resize();
placeCar(me, 8, 0, true);
refreshHome();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const { gas: gasOn, brake: brakeOn } = step(dt);
  if (mode === 'party') { partyFrame(dt); return; }

  // 내 차 시점 (차 안 / 차 밖)
  const off = Math.abs(me.lat) > HALF + CURB, onCurb = !off && Math.abs(me.lat) > HALF;
  const shake = (off ? 0.02 : onCurb ? 0.008 : 0.003) * Math.min(1, me.v / 20) + (bumpT > 0 ? 0.03 : 0);
  const roll = levelOn && gotMotion ? -tilt : 0;
  me.camH += wrap(me.h - me.da * 0.5 - me.camH) * Math.min(1, dt * 4.5);
  rig.position.set(me.x, 0, me.z);
  cockpit.visible = !viewOut; myMesh.visible = viewOut;
  if (viewOut) {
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
  engineSound(rpmOf(me.v) + (state === 'lights' && gasOn ? 0.5 : 0), gasOn ? 1 : 0, state !== 'home' && state !== 'paused');

  if (state !== 'home') {
    const lapNo = Math.min(me.laps.length + 1, mode === 'race' ? RACE_LAPS : LAPS);
    $('hLap').textContent = mode === 'quali' ? '퀄리파잉' : `랩 ${lapNo}/${mode === 'race' ? RACE_LAPS : LAPS}`;
    $('hTime').textContent = mode === 'race' ? fmt(raceT) : fmt(me.crossed ? raceT - me.lapStart : 0);
    $('hBest').textContent = `최고 랩 ${fmt(bestLap)}`;
    if (mode === 'race') $('hPos').textContent = `P${positionOf(me)}/${cars.length}`;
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
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// 테스트용
window.__game = {
  me, get cars() { return cars; }, get state() { return state; }, get mode() { return mode; }, get ghost() { return ghost; },
  get raceT() { return raceT; }, P, T, R, N, VT, ghostMesh, camera, renderer, scene,
  setTilt(t) { tilt = t; }, get music() { return music; }, unlockAudio, setState(s) { state = s; }, applyWeather, toggleView, get viewOut() { return viewOut; }, get wx() { return wx; }, get crowdExcite() { return crowdExcite; }, set wxRandom(v) { wxRandom = v; }, startTT, startQuali, startFinal, goHome, openParty, startParty, players, get net() { return net; },
  // 내 차를 자동 운전으로 sec초 진행 (steerFn 없으면 컴퓨터와 같은 운전)
  sim(sec, steerFn, skill = 0.95) {
    const gm = gotMotion; gotMotion = true; const dt = 1 / 60; let t = 0; const brain = aiBrain(skill, 0);
    const st0 = state;
    while (t < sec && (state === 'race' || state === st0)) {
      if (state !== 'race') break;
      if (steerFn) { tilt = steerFn(me) * (sensDeg * Math.PI / 180); pedal.gas = true; }
      else { me.ai = brain; const k = aiControl(me, dt, cars); me.ai = null; tilt = Math.sign(k.s) * Math.pow(Math.abs(k.s), 0.8) * (sensDeg * Math.PI / 180); pedal.gas = k.gas; pedal.brake = k.brake; }
      step(dt); t += dt;
    }
    pedal.gas = pedal.brake = false; gotMotion = gm;
    return { t, state, mode, laps: me.laps.slice(), raceT };
  },
};
