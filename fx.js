// 화면 효과: 차 도장 광택·주변 반사, 타이어 연기, 속도감 흐림
// 폰에서 가볍게: 반사는 장면을 다시 그리지 않고 계산으로, 흐림은 빠를 때 화면 가장자리만
import * as THREE from 'three';
import { SUN_DIR } from './depth.js?v=4.1';

/* ---------- 광택·반사 ---------- */
const col = (c) => ({ value: new THREE.Color(c) });
const G = { gTop: col('#3f8fe0'), gBot: col('#cfe6fb'), gSunC: col('#fff6e0'), gLand: col('#3b5136'), gRoad: col('#4a4d52'), gSun: { value: SUN_DIR }, gPow: { value: 1 } };
let landC = '#3b5136';
export function glossLand(c) { landC = c; }
export function glossWeather(w) {
  G.gTop.value.set(w.top); G.gBot.value.set(w.bot); G.gSunC.value.set(w.sunC); G.gPow.value = Math.min(1, w.sun / 2) ** 2;
  G.gLand.value.set(landC).multiplyScalar(w.night ? 0.12 : 0.5 + 0.25 * w.sun); G.gRoad.value.set('#4a4d52').multiplyScalar(w.night ? 0.15 : 0.8);
}
// k: 정면에서 비치는 정도, edge: 비스듬할 때 더 비치는 정도
export function glossy(m, k = 0.1, edge = 0.6) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, { gK: { value: k }, gE: { value: edge } });
    s.fragmentShader = `uniform vec3 gTop, gBot, gSunC, gLand, gRoad, gSun; uniform float gPow, gK, gE;
      float gH(vec2 p){ return sin(p.x*0.31 + sin(p.y*0.23)*1.7)*0.5 + sin(p.y*0.47 + p.x*0.19)*0.3 + sin(p.x*1.3 - p.y*1.1)*0.2; }
      ` + s.fragmentShader.replace('#include <opaque_fragment>', `{
        vec3 gV = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz, gN = inverseTransformDirection(normal, viewMatrix);
        vec3 gP = gV + cameraPosition; gV = normalize(gV);
        vec3 r = reflect(gV, gN); float hl = max(length(r.xz), 0.05), up = r.y / hl;
        vec2 hit = gP.xz + r.xz / hl * 16.0;                     // 길가 풍경에 닿는 자리: 달리면 비친 그림이 흘러간다
        float hill = 0.2 + 0.13 * gH(hit);
        vec3 sky = mix(gBot, gTop, 1.0 - exp(-max(r.y, 0.0) * 2.6));
        vec3 land = gLand * (0.8 + 0.35 * gH(hit * 2.3));
        vec3 e = mix(land, sky, smoothstep(hill - 0.05, hill + 0.05, up));
        e = mix(gRoad, e, smoothstep(-0.12, 0.02, up));
        float fr = pow(1.0 - clamp(-dot(gV, gN), 0.0, 1.0), 4.0), a = clamp(gK + gE * fr, 0.0, 1.0);
        outgoingLight = mix(outgoingLight, e, a);
        outgoingLight += gSunC * gPow * pow(max(dot(r, normalize(gSun)), 0.0), 260.0) * 1.6;
      }
      #include <opaque_fragment>`);
  };
  return m;
}

/* ---------- 타이어 연기·흙먼지 ---------- */
export function makeSmoke(scene, n = 110) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = (k, name) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
  const A = at(4, 'aP'), B = at(4, 'aC'), far = { value: 1000 };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { far },
    vertexShader: `attribute vec4 aP, aC; varying vec2 vU; varying vec4 vC; uniform float far;
      void main(){ vU = position.xy; vec4 c = viewMatrix * vec4(aP.xyz, 1.0); float d = -c.z; vC = aC; vC.a *= smoothstep(1.5, 5.0, d) * exp(-d / far * 2.0);
        float a = aP.x * 3.0 + aP.z; vec2 p = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy; c.xy += p * aP.w; gl_Position = projectionMatrix * c;
        vec4 q = projectionMatrix * vec4(c.xy, min(c.z + aP.w * 2.2, -0.3), 1.0); gl_Position.z = q.z / q.w * gl_Position.w; }`,
    fragmentShader: `varying vec2 vU; varying vec4 vC;
      void main(){ float r = length(vU), w = sin(vU.x*5.0 + vU.y*3.0)*sin(vU.y*6.0 - vU.x*2.0); float a = smoothstep(1.0, 0.1, r + w*0.13); if (a*vC.a < 0.004) discard;
        gl_FragColor = vec4(vC.rgb * (0.9 + 0.12*vU.y), a*vC.a); #include <colorspace_fragment>
      }`.replace('#include', '\n#include'),
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false; scene.add(mesh);
  const ps = Array.from({ length: n }, () => ({ t: 1, life: 1 })); let next = 0; const c = new THREE.Color();
  return {
    mesh,
    clear() { for (const p of ps) p.t = p.life; mesh.visible = false; },
    puff(x, z, vx, vz, color, a) {
      const p = ps[next]; next = (next + 1) % n; c.set(color);
      Object.assign(p, { x, y: 0.25, z, vx: vx + (Math.random() - 0.5) * 1.6, vz: vz + (Math.random() - 0.5) * 1.6, t: 0, life: 0.8 + Math.random() * 0.6, r: c.r, g: c.g, b: c.b, a });
    },
    step(dt, w) {
      far.value = w.fog[1]; const L = w.night ? 0.16 : Math.min(1, 0.55 + w.sun * 0.2); let k = 0;
      for (const p of ps) {
        if (p.t >= p.life) continue; p.t += dt; const u = Math.min(1, p.t / p.life), dr = Math.max(0, 1 - 2 * dt);
        p.vx *= dr; p.vz *= dr; p.x += p.vx * dt; p.z += p.vz * dt; p.y += (0.5 + u) * dt;
        A.setXYZW(k, p.x, p.y + u * 0.4, p.z, 0.35 + 1.7 * Math.sqrt(u));
        B.setXYZW(k++, p.r * L, p.g * L, p.b * L, p.a * Math.min(1, u * 8) * (1 - u) ** 1.4);
      }
      g.instanceCount = k; mesh.visible = k > 0; A.needsUpdate = B.needsUpdate = true;
    },
  };
}

/* ---------- 속도감 흐림: 화면 가장자리만 바깥으로 번지게 ---------- */
// 장면을 그리는 도중(내 차·운전석을 그리기 직전)에 화면을 복사해 쓰므로 내 차와 핸들은 또렷하다
export function makeSpeedBlur(renderer, scene) {
  const u = { tex: { value: null }, k: { value: 0 }, c: { value: new THREE.Vector2() } }, sz = new THREE.Vector2(), zero = new THREE.Vector2(); let tex = null;
  const m = new THREE.Mesh(new THREE.RingGeometry(0.42, 2.2, 40, 1), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
    vertexShader: 'uniform vec2 c; varying vec2 vS; void main(){ vS = position.xy + c; gl_Position = vec4(vS, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tex; uniform float k; uniform vec2 c; varying vec2 vS;
      void main(){ vec2 d = vS - c; float r = length(d), a = k * smoothstep(0.42, 1.25, r);
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); vec3 s = vec3(0.0);
        for (int i = 0; i < 7; i++) s += texture2D(tex, (vS - d * a * (float(i) + j) / 7.0) * 0.5 + 0.5).rgb;
        gl_FragColor = vec4(s / 7.0, 1.0); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 50; m.visible = false; scene.add(m);
  m.onBeforeRender = () => {
    renderer.getDrawingBufferSize(sz);
    if (!tex || tex.image.width !== sz.x || tex.image.height !== sz.y) { tex?.dispose(); tex = new THREE.FramebufferTexture(sz.x, sz.y); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; u.tex.value = tex; }
    renderer.copyFramebufferToTexture(zero, tex);
  };
  let slow = 0, off = false;
  return {
    mesh: m, get off() { return off; },
    // v: 속도(m/s), y: 소실점 높이. 폰이 버거워하면(1초 넘게 40프레임 아래) 스스로 꺼진다
    set(v, y, dt) {
      const k = Math.min(1, Math.max(0, (v - 26) / 28)); u.k.value = k * 0.17; u.c.value.set(0, y); m.visible = !off && k > 0;
      if (m.visible) { slow = dt > 1 / 40 ? slow + dt : Math.max(0, slow - dt * 2); if (slow > 1.2) { off = true; m.visible = false; } }
    },
  };
}
export const aboveBlur = (o) => o.traverse((x) => { x.renderOrder += 60; }); // 흐림 위에 또렷하게 그릴 것
