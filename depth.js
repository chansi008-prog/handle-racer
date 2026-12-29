// 배경 입체감: 골이 파인 산맥, 멀수록 햇빛 색으로 물드는 공기, 빛을 받는 구름, 건물·나무 그림자
// 폰에서도 가볍게 돌도록 산맥은 한 번만 만들고, 그림자도 날씨가 바뀔 때 한 번만 그린다
import * as THREE from 'three';

/* ---------- 공기 (안개를 거리·높이·해 방향에 따라 물들이기) ---------- */
export const SUN_DIR = new THREE.Vector3(-0.5, 0.8, 0.3), GLOW = new THREE.Color('#ffffff');
SUN_DIR.clone = () => SUN_DIR; // 모든 재질이 같은 값을 나눠 쓰게 (three는 재질마다 복사한다)
GLOW.clone = () => GLOW;
const HAZE = `vec3 hazeCol(vec3 d, vec3 base){ float s = max(dot(normalize(vec3(d.x,0.0001,d.z)), normalize(vec3(fogSun.x,0.0001,fogSun.z))), 0.0); return mix(base, fogGlow, s*s*s*0.55); }`;
export function patchFog() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogV;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogV = mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; uniform vec3 fogSun; uniform vec3 fogGlow; varying vec3 vFogV;\n ${HAZE}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
    float fogD = length(vFogV); vec3 fogDir = (vec4(vFogV, 0.0) * viewMatrix).xyz;
    float fogK = fogD / fogFar * 1.25;
    float fogF = (1.0 - exp(-fogK * sqrt(fogK))) * mix(1.0, 0.62, smoothstep(0.0, 320.0, fogDir.y + cameraPosition.y));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeCol(fogDir / max(fogD, 0.001), fogColor), fogF);
  #endif`;
  for (const k of ['basic', 'lambert', 'standard', 'physical', 'phong', 'points', 'dashed', 'sprite']) {
    const u = THREE.ShaderLib[k]?.uniforms; if (u) { u.fogSun = { value: SUN_DIR }; u.fogGlow = { value: GLOW }; }
  }
}

/* ---------- 이어 붙는 무늬 (구름·땅 결 공용) ---------- */
const lat = {};
const rnd = (() => { let s = 20261229; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
function vn(f, x, y) { // 0~1에서 반복되는 부드러운 잡음
  const l = lat[f] ||= Float32Array.from({ length: f * f }, rnd);
  x = (x - Math.floor(x)) * f; y = (y - Math.floor(y)) * f;
  const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = i % f, b = (i + 1) % f, c = (j % f) * f, d = ((j + 1) % f) * f;
  return (l[c + a] * (1 - u) + l[c + b] * u) * (1 - v) + (l[d + a] * (1 - u) + l[d + b] * u) * v;
}
const noiseTex = (() => {
  const n = 256, a = new Float32Array(n * n), d = new Uint8Array(n * n * 4); let lo = 9, hi = -9;
  for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o++) {
    const x = i / n, y = j / n; let v = 0, w = 0.5; for (const f of [4, 8, 16, 32, 64]) { v += vn(f, x, y) * w; w *= 0.55; }
    a[o] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  for (let o = 0; o < n * n; o++) { const v = 255 * (a[o] - lo) / (hi - lo); d[o * 4] = d[o * 4 + 1] = d[o * 4 + 2] = v; d[o * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
})();

/* ---------- 하늘: 해, 해무리, 빛을 받는 구름 ---------- */
export function makeSky() {
  const c = () => ({ value: new THREE.Color() });
  const u = { top: c(), fogColor: c(), lit: c(), shade: c(), fogSun: { value: SUN_DIR }, fogGlow: { value: GLOW }, cov: { value: 0.5 }, disc: { value: 1 }, time: { value: 0 }, N: { value: noiseTex } };
  const m = new THREE.Mesh(new THREE.SphereGeometry(2300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `precision highp float; varying vec3 vD; uniform vec3 top, fogColor, lit, shade, fogSun, fogGlow; uniform float cov, disc, time; uniform sampler2D N;
      ${HAZE}
      float cl(vec2 p){ return texture2D(N, p*0.11 + vec2(time*0.0008, 0.0)).r*0.62 + texture2D(N, mat2(0.8,0.6,-0.6,0.8)*p*0.37 + vec2(time*0.0016, 0.3)).r*0.27 + texture2D(N, p*1.13).r*0.11; }
      void main(){
        vec3 d = normalize(vD), S = normalize(fogSun); float y = max(d.y, 0.0), s = max(dot(d, S), 0.0);
        vec3 c = mix(hazeCol(d, fogColor), top, 1.0 - exp(-y*3.4));
        c += fogGlow * (pow(s, 8.0)*0.16 + pow(s, 90.0)*0.35) * disc;
        if (y > 0.015 && cov < 1.0) {
          vec2 p = d.xz/(y + 0.16)*1.5; float n = cl(p), n2 = cl(p + S.xz*0.28);
          float a = smoothstep(cov, cov + 0.2, n) * smoothstep(0.015, 0.13, y);
          float l = clamp(0.55 + (n - n2)*3.4 - (n - cov)*0.7, 0.0, 1.0);
          vec3 k = mix(shade, lit, l) + fogGlow*pow(s, 10.0)*0.25*disc;
          c = mix(c, mix(hazeCol(d, fogColor), k, smoothstep(0.0, 0.3, y)*0.6 + 0.4), a*0.94);
          c += fogGlow*smoothstep(0.9990, 0.9996, s)*disc*(1.0 - a);
        } else c += fogGlow*smoothstep(0.9990, 0.9996, s)*disc;
        c = clamp(c, 0.0, 1.0);
        gl_FragColor = vec4(mix(pow((c + 0.055)/1.055, vec3(2.4)), c/12.92, step(c, vec3(0.04045))), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = -1; m.frustumCulled = false; return m;
}
const srgb = (u, hex) => u.value.set(hex).convertLinearToSRGB();
export function weatherSky(sky, w) { // 날씨 → 하늘·공기 색
  const u = sky.material.uniforms, sunset = !!w.sunPos;
  srgb(u.top, w.top); srgb(u.fogColor, w.bot);
  srgb({ value: GLOW }, w.night ? '#2a3a66' : sunset ? '#ffc27a' : w.sun > 1 ? '#fff3dc' : w.bot);
  u.disc.value = w.night ? 0 : sunset ? 1 : w.sun > 1 ? 1 : 0;
  const k = w.night ? [0.52, '#2b3656', '#0d1326'] : sunset ? [0.45, '#ffb27a', '#74506f'] : w.rain ? [0.12, '#7d8791', '#4b545e'] : w.snow ? [0.15, '#dfe6ee', '#a4b0bd'] : w.sun < 1 ? [0.22, '#cdd4db', '#8b95a1'] : [0.5, '#ffffff', '#a8bbd3'];
  const cl = w.cl || k; u.cov.value = w.cloud === null ? 2 : cl[0]; srgb(u.lit, cl[1]); srgb(u.shade, cl[2]);
}

/* ---------- 땅 결: 넓은 얼룩 + 잔 요철 (빛을 받아 울퉁불퉁해 보임) ---------- */
export function detail(mat, { amp = 0.5, bump = 0.6, scale = 1 } = {}) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.dN = { value: noiseTex };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix*vec4(transformed,1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform sampler2D dN; float dH(vec2 p){ return texture2D(dN, p).r; }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 dP = (vWp.xz + vWp.y*vec2(0.35,0.6))*${(1 / scale).toFixed(3)}; float dA = dH(dP/410.0), dB = dH(dP/67.0);
        diffuseColor.rgb *= 1.0 + ((dA - 0.5)*0.9 + (dB - 0.5)*0.75)*${amp.toFixed(2)};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float e = 0.012, h0 = dB, hx = dH(dP/67.0 + vec2(e,0.0)), hz = dH(dP/67.0 + vec2(0.0,e)); float f = exp(-length(vViewPosition)*0.0009);
          normal = normalize(normal + (viewMatrix*vec4((h0 - hx), 0.0, (h0 - hz), 0.0)).xyz*${(bump * 7).toFixed(2)}*f); }`);
  };
  mat.customProgramCacheKey = () => `detail${amp}_${bump}_${scale}`;
  return mat;
}

/* ---------- 산맥: 트랙 둘레의 낮은 언덕 → 먼 산 ---------- */
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const ridge = (f, x, y) => { const v = 1 - Math.abs(vn(f, x, y) * 2 - 1); return v * v; };
export function makeTerrain({ P, CX, CZ, dist, mask, th }) {
  const inside = (x, z) => { let c = false; for (let i = 0, j = P.length - 12; i < P.length; j = i, i += 12) { const a = P[i], b = P[j]; if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c; } return c; };
  const S = 4300; // 무늬가 반복되는 크기
  const H = (x, z) => {
    const d = dist(x, z, 14); if (d < th.d0) return 0;
    const m = mask ? mask(x, z) : 1; if (m <= 0 || inside(x, z)) return 0;
    const u = x / S + 0.31, v = z / S + 0.57, wx = u + (vn(16, u, v) - 0.5) * 0.02, wy = v + (vn(16, v, u) - 0.5) * 0.02;
    const low = ss(th.d0, th.d0 + 240, d) * th.hill * (0.25 + vn(32, u, v) * 0.9 + vn(64, v, u) * 0.3);
    const r = ridge(8, wx, wy) * 0.5 + ridge(16, wy, wx) * 0.28 + ridge(32, wx, wy) * 0.15 + ridge(64, wx, wy) * 0.09;
    return m * (low + ss(th.d1, th.d1 + 620, d) * th.mt * (0.12 + Math.pow(r, th.pow || 1.25) * 1.5) + ss(th.d1, th.d1 + 300, d) * (vn(96, u, v) - 0.5) * th.rough);
  };
  const n = 176, Q = n + 1, E = 1950, pos = new Float32Array(Q * Q * 3), h = new Float32Array(Q * Q), col = new Float32Array(Q * Q * 3);
  const w = (i) => { const u = (i / n) * 2 - 1; return E * (0.45 * u + 0.55 * u * u * u); };
  for (let j = 0, o = 0; j <= n; j++) for (let i = 0; i <= n; i++, o++) { const x = CX + w(i), z = CZ + w(j); h[o] = H(x, z); pos.set([x, h[o] > 0.05 ? h[o] : -1.5, z], o * 3); }
  const idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * Q + i, b = a + 1, c = a + Q, d = c + 1; if (h[a] + h[b] + h[c] + h[d] < 0.2) continue; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const C = (k) => new THREE.Color(th[k]), low = C('low'), mid = C('midc'), rock = C('rock'), rock2 = C('rock2'), top = C('top'), c = new THREE.Color(), rc = new THREE.Color();
  const extra = (th.mix || []).map((k) => new THREE.Color(k)), nr = g.attributes.normal;
  const hAt = (i, j) => h[Math.min(n, Math.max(0, j)) * Q + Math.min(n, Math.max(0, i))];
  for (let j = 0, o = 0; j <= n; j++) for (let i = 0; i <= n; i++, o++) {
    const x = pos[o * 3], z = pos[o * 3 + 2], y = h[o], up = nr.getY(o), a = vn(64, x / S, z / S), b = vn(96, z / S, x / S);
    c.copy(low).lerp(mid, ss(6, 60, y + (a - 0.5) * 50));
    if (extra.length) c.lerp(extra[Math.floor((a * 0.6 + b * 0.8) * 9.7) % extra.length], 0.75 * ss(4, 40, y));
    rc.copy(rock).lerp(rock2, ss(0.35, 0.65, 0.5 + 0.5 * Math.sin(y * 0.11 + a * 7))); // 가로 지층
    c.lerp(rc, Math.max(ss(th.cliff, th.cliff - 0.16, up + (b - 0.5) * 0.15), ss(th.tree, th.tree + 60, y + (a - 0.5) * 70)));
    c.lerp(top, ss(th.snow, th.snow + 45, y + (b - 0.5) * 80) * ss(0.45, 0.72, up));
    // 골짜기는 어둡게, 해를 등진 비탈은 그늘지게
    const cell = Math.max(8, w(Math.min(n, i + 1)) - w(i)); let sh = 1;
    for (let k = 1; k < 9; k++) { const t = hAt(Math.round(i - k * 1.25), Math.round(j + k * 0.8)) - y - k * cell * 1.5 * 0.42; if (t > 0) sh = Math.min(sh, 1 - Math.min(0.5, t / 45)); }
    const cav = (hAt(i - 2, j) + hAt(i + 2, j) + hAt(i, j - 2) + hAt(i, j + 2)) / 4 - y;
    c.multiplyScalar(sh * Math.min(1.18, Math.max(0.55, 1 - cav / cell * 0.55))); c.toArray(col, o * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = detail(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp: 0.75, bump: th.bump ?? 1, scale: 1.5 });
  const mesh = new THREE.Mesh(g, mat); mesh.userData.noCast = true; mesh.frustumCulled = false;
  return { mesh, H };
}

/* ---------- 언덕 위 숲 ---------- */
export function makeForest({ CX, CZ, H, dist, colors, round, count = 1500, snow }) {
  const geo = round ? new THREE.IcosahedronGeometry(3.6, 1).scale(1, 1.05, 1).translate(0, 4.6, 0) : new THREE.ConeGeometry(2.7, 10, 6).translate(0, 5.2, 0);
  const p = geo.attributes.position, sh = new Float32Array(p.count * 3); // 위는 밝고 아래는 어둡게
  for (let i = 0; i < p.count; i++) { const k = 0.45 + 0.6 * Math.min(1, Math.max(0, p.getY(i) / 9)); sh.fill(k, i * 3, i * 3 + 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(sh, 3));
  const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: !!round }), count), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
  let k = 0;
  for (let t = 0; t < count * 14 && k < count; t++) {
    const a = Math.random() * Math.PI * 2, r = 330 + Math.pow(Math.random(), 1.3) * 760, x = CX + Math.cos(a) * r, z = CZ + Math.sin(a) * r, y = H(x, z);
    if (y < 1.5 || y > 130 || vn(32, x / 1900, z / 1900) < 0.42) continue;
    if (Math.abs(H(x + 6, z) - y) > 6 || Math.abs(H(x, z + 6) - y) > 6) continue;
    const f = 1 + Math.random() * 1.1 + r * 0.0007; v.set(x, y - 0.8, z); s.set(f, f * (0.85 + Math.random() * 0.4), f); m.compose(v, q, s); im.setMatrixAt(k, m);
    c.set(colors[Math.floor(Math.random() * colors.length)]).offsetHSL(0, 0, (Math.random() - 0.5) * 0.07); if (snow && Math.random() < 0.6) c.lerp(new THREE.Color('#ffffff'), 0.5); im.setColorAt(k, c); k++;
  }
  im.count = k; im.frustumCulled = false; im.userData.noCast = true; return im;
}

/* ---------- 그림자: 움직이지 않는 것들만, 날씨가 바뀔 때 한 번 ---------- */
export function setupShadow(renderer, sun, half) {
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  sun.castShadow = true; const c = sun.shadow.camera; sun.shadow.mapSize.set(2048, 2048);
  c.left = c.bottom = -half; c.right = c.top = half; c.near = 100; c.far = 2600; c.updateProjectionMatrix(); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
}
export function castStatic(root, half, CX, CZ) {
  root.traverse((o) => {
    if (!o.isMesh || o.userData.noCast || o.receiveShadow) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!m || m.isShaderMaterial || (m.transparent && !m.alphaTest) || m.blending === THREE.AdditiveBlending || !m.isMeshLambertMaterial && !m.isMeshStandardMaterial) return;
    o.castShadow = true;
  });
}
