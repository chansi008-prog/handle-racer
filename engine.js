// 엔진·배기음: 실린더가 터지는 박자를 실제 엔진처럼 하나씩 찍어 만든 소리 (녹음 파일 없음)
// 차마다 실린더 수·박자·회전수·배기통 울림이 다르다
// fire: 엔진 두 바퀴(720도) 동안 폭발하는 자리(0~1)와 세기. 고르지 않을수록 '두구두구' 한다
const even = (n, w = () => 1) => Array.from({ length: n }, (_, i) => [i / n, w(i)]);
export const ENGINES = [
  { // 스포츠카: 6기통. 매끈하게 올라가다 높은 회전에서 카랑카랑
    rpm: [1100, 7600], fire: even(6, (i) => (i % 2 ? 0.82 : 1)), len: 0.0021, hiss: 0.16, drive: 2.2, body: [[190, 1.2, 5], [620, 1.4, 7], [1900, 1.6, 4]], lp: [900, 5200], vol: 1, pops: 0.8 },
  { // 포뮬러: 아주 높은 회전의 V6 + 기어 울음
    rpm: [4200, 12500], fire: even(6, (i) => (i % 3 ? 0.9 : 1)), len: 0.0011, hiss: 0.1, drive: 2.8, body: [[420, 1.1, 5], [1150, 1.5, 6], [2700, 2, 2]], lp: [1300, 5600], vol: 0.85, pops: 0.6, whine: [900, 1700, 0.012] },
  { // SUV: 회전이 낮은 디젤. 묵직하고 걸걸한 소리 + 터보 바람
    rpm: [750, 4300], fire: even(6, (i) => [1, 0.7, 0.9, 0.75, 1, 0.65][i]), len: 0.0042, hiss: 0.42, drive: 1.8, body: [[110, 1, 7], [330, 1.3, 6], [1350, 2.2, 5]], lp: [600, 2500], vol: 1.05, pops: 0, whine: [1500, 2300, 0.006] },
  { // 클래식: 박자가 고르지 않은 V8. 두구두구
    rpm: [650, 5400], fire: [[0, 1], [0.125, 0.55], [0.25, 0.95], [0.36, 0.5], [0.5, 0.75], [0.625, 1], [0.735, 0.6], [0.875, 0.9]], len: 0.0036, hiss: 0.2, drive: 2.6, body: [[95, 1.1, 8], [260, 1.4, 7], [780, 1.6, 4]], lp: [650, 3000], vol: 1.1, pops: 1 },
  { // 꼬마차: 작은 2기통. 통통거리는 가벼운 소리
    rpm: [1200, 6600], fire: [[0, 1], [0.5, 0.86]], len: 0.0024, hiss: 0.14, drive: 1.7, body: [[300, 1.6, 7], [900, 1.8, 6], [2300, 2, 2]], lp: [1100, 3400], vol: 0.9, pops: 0 },
];
const LEVEL = [1.2, 0.55, 3, 1.8, 3]; // 귀에 들리는 크기를 맞추는 값 (재서 맞춤)

function engineBuffer(ac, e) {
  const mid = (e.rpm[0] + e.rpm[1]) / 2, cyc = 120 / mid, K = 24, sr = ac.sampleRate, n = Math.round(K * cyc * sr), b = ac.createBuffer(1, n, sr), d = b.getChannelData(0);
  let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 * 2 - 1;
  const L = Math.ceil(Math.min(cyc, e.len * 14) * sr);
  for (let k = 0; k < K; k++) for (const [at, w] of e.fire) {
    const s0 = Math.round((k + at + rnd() * 0.004) * cyc * sr), a = w * (1 + rnd() * 0.1);
    for (let i = 0; i < L; i++) {
      const t = i / sr / e.len; // 배기 밸브가 열릴 때 '퍽' 하고 나온 뒤 되빨리는 압력
      d[(s0 + i + n) % n] += a * (t * Math.exp(1 - t) - 0.42 * (t / 3) * Math.exp(1 - t / 3) + e.hiss * rnd() * Math.exp(-t / 1.6));
    }
  }
  { let q = d[n - 1]; for (let i = 0; i < n; i++) { const x = d[i]; d[i] = x - 0.86 * q; q = x; } } // 폰 스피커는 저음을 못 내므로 배음을 살린다
  let m = 0, r = 0; for (const x of d) m += x; m /= n; for (const x of d) r += (x - m) ** 2; r = Math.sqrt(r / n);
  for (let i = 0; i < n; i++) d[i] = (d[i] - m) / r * 0.35;
  return b;
}
const curves = {};
const curve = (k) => (curves[k] ||= Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.tanh(x * k + 0.12) - Math.tanh(0.12); }));
const bufs = [];

// 엔진 하나 (내 차, 가까운 상대 차). out: 이어 붙일 곳
export function createEngine(ac, out) {
  let shape = -1, src = null, pk = [], mid = 1, prevR = 0, prevT = 0, popAt = 0;
  const pre = ac.createGain(), ws = ac.createWaveShaper(), hp = ac.createBiquadFilter(), lp = ac.createBiquadFilter(), g = ac.createGain(), wo = ac.createOscillator(), wg = ac.createGain();
  hp.type = 'highpass'; hp.frequency.value = 45; lp.type = 'lowpass'; lp.Q.value = 0.6; g.gain.value = 0; wg.gain.value = 0; wo.type = 'triangle'; wo.start();
  pre.connect(ws); ws.connect(hp);
  for (let i = 0; i < 3; i++) { const f = ac.createBiquadFilter(); f.type = 'peaking'; (i ? pk[i - 1] : hp).connect(f); pk.push(f); }
  pk[2].connect(lp); lp.connect(g); wo.connect(wg); wg.connect(g); g.connect(out);
  function use(s) {
    if (s === shape) return; shape = s; const e = ENGINES[s];
    if (src) { src.stop(); src.disconnect(); }
    src = ac.createBufferSource(); src.buffer = (bufs[s] ||= engineBuffer(ac, e)); src.loop = true; src.connect(pre); src.start();
    hp.frequency.value = [80, 150, 60, 60, 190][s]; // 작은 차일수록 저음이 없다
    mid = (e.rpm[0] + e.rpm[1]) / 2; ws.curve = curve(e.drive);
    e.body.forEach(([f, q, db], i) => { pk[i].frequency.value = f; pk[i].Q.value = q; pk[i].gain.value = db; });
  }
  function pop(vol, when) { // 액셀을 뗄 때 배기통에서 '파바박'
    const n = ac.createBufferSource(), len = Math.round(ac.sampleRate * 0.05), b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / len * 7);
    n.buffer = b; const f = ac.createBiquadFilter(), q = ac.createGain(); f.type = 'lowpass'; f.frequency.value = 900 + Math.random() * 500; q.gain.value = vol; n.connect(f); f.connect(q); q.connect(out); n.start(when);
  }
  return {
    // r: 회전 0~1, th: 액셀 0~1, vol: 크기(0이면 끔), pitch: 도플러
    set(s, r, th, vol, pitch = 1, t = ac.currentTime) {
      if (vol <= 0) { g.gain.setTargetAtTime(0, t, 0.08); prevT = 0; return; }
      use(s); const e = ENGINES[s], rpm = (e.rpm[0] + (e.rpm[1] - e.rpm[0]) * r) * pitch;
      src.playbackRate.setTargetAtTime(rpm / mid, t, 0.045);
      lp.frequency.setTargetAtTime(e.lp[0] + (e.lp[1] - e.lp[0]) * (0.25 * r + 0.75 * th * (0.45 + 0.55 * r)), t, 0.06);
      pre.gain.setTargetAtTime(0.55 + th * 0.45 + r * 0.25, t, 0.06);
      const shift = prevR - r > 0.15; // 변속: 아주 잠깐 힘이 빠진다
      if (shift && th) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(vol * 0.25 * e.vol, t, 0.012); g.gain.setTargetAtTime(vol * e.vol * LEVEL[s], t + 0.07, 0.03); prevR = r; popAt = t + 0.12; if (e.pops && vol > 0.05) pop(vol * 0.9 * e.pops, t + 0.05); }
      else if (t > popAt) g.gain.setTargetAtTime(vol * e.vol * LEVEL[s] * (0.5 + 0.3 * th + 0.2 * r), t, 0.06);
      if (e.whine) { wo.frequency.setTargetAtTime((e.whine[0] + e.whine[1] * r) * pitch, t, 0.05); wg.gain.setTargetAtTime(e.whine[2] / 0.1 * (0.25 + 0.75 * th) * r, t, 0.12); } else wg.gain.setTargetAtTime(0, t, 0.05);
      if (prevT && !th && r > 0.55 && e.pops && vol > 0.05) for (let i = 0; i < 4; i++) pop(vol * e.pops * (0.5 + Math.random() * 0.7), t + 0.08 + i * 0.07 + Math.random() * 0.05);
      prevR = r; prevT = th;
    },
  };
}
