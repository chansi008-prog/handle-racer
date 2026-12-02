// 영화 같은 레이싱 음악 — 파일 없이 브라우저에서 직접 합성 (직접 만든 곡이라 저작권 걱정 없음)
// 단계: 0 = 긴장 (출발 대기, 심장 박동), 1 = 레이스, 2 = 마지막 바퀴 (빨라지고 주제 선율)
export function createMusic(ac, dest = ac.destination) {
  const out = ac.createGain(); out.gain.value = 0;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
  out.connect(comp); comp.connect(dest);

  // 공간감 (홀 울림)
  const rev = ac.createConvolver();
  {
    const len = Math.floor(ac.sampleRate * 2.6), b = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    rev.buffer = b;
  }
  const revG = ac.createGain(); revG.gain.value = 0.32; rev.connect(revG); revG.connect(out);
  const dry = ac.createGain(); dry.connect(out);
  const route = (node, wet = 0) => {
    node.connect(dry);
    if (wet) { const g = ac.createGain(); g.gain.value = wet; node.connect(g); g.connect(rev); }
  };
  const noiseBuf = (() => {
    const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  })();
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /* ---- 악기 ---- */
  function env(g, t, a, peak, dur, rel = 0.05) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - rel));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
  }
  function kick(t, v = 1) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(0.9 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(g); route(g, 0.05); o.start(t); o.stop(t + 0.45);
  }
  function boom(t, v = 1) { // 큰북(팀파니) 울림
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.85 * v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(g); route(g, 0.45); o.start(t); o.stop(t + 1.5);
  }
  function noiseHit(t, { f = 1800, type = 'bandpass', q = 0.8, v = 0.4, dur = 0.16, wet = 0.2 } = {}) {
    const n = ac.createBufferSource(); n.buffer = noiseBuf;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(fl); fl.connect(g); route(g, wet); n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.05);
  }
  const snare = (t, v = 1) => { noiseHit(t, { f: 1900, q: 0.7, v: 0.35 * v, dur: 0.2, wet: 0.3 }); const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 190; g.gain.setValueAtTime(0.25 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1); o.connect(g); route(g); o.start(t); o.stop(t + 0.12); };
  const hat = (t, v = 1) => noiseHit(t, { f: 8000, type: 'highpass', q: 0.5, v: 0.09 * v, dur: 0.045, wet: 0 });
  const crash = (t, v = 1) => noiseHit(t, { f: 5000, type: 'highpass', q: 0.3, v: 0.22 * v, dur: 1.8, wet: 0.5 });
  function bass(t, m, dur, cut, v = 1) {
    const o = ac.createOscillator(), s = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; s.type = 'square'; o.frequency.value = mtof(m); s.frequency.value = mtof(m - 12);
    const sg = ac.createGain(); sg.gain.value = 0.5;
    f.type = 'lowpass'; f.Q.value = 7; f.frequency.setValueAtTime(cut * 2.2, t); f.frequency.exponentialRampToValueAtTime(cut, t + dur * 0.8);
    env(g, t, 0.004, 0.2 * v, dur * 0.85, 0.03);
    o.connect(f); s.connect(sg); sg.connect(f); f.connect(g); route(g);
    o.start(t); s.start(t); o.stop(t + dur + 0.1); s.stop(t + dur + 0.1);
  }
  function pad(t, notes, dur, bright, v = 1) { // 현악 같은 깔림
    const f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.frequency.value = bright; f.Q.value = 0.6;
    env(g, t, Math.min(0.7, dur * 0.3), 0.07 * v, dur, 0.6);
    f.connect(g); route(g, 0.55);
    for (const m of notes) for (const d of [-7, 7]) {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = d;
      o.connect(f); o.start(t); o.stop(t + dur + 0.7);
    }
  }
  function lead(t, m, dur, v = 1) { // 금관 같은 주제 선율
    const f = ac.createBiquadFilter(), g = ac.createGain(), vib = ac.createOscillator(), vg = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 2; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(3200, t + 0.08); f.frequency.exponentialRampToValueAtTime(1600, t + dur);
    env(g, t, 0.03, 0.075 * v, dur, 0.12);
    vib.frequency.value = 5.5; vg.gain.value = 9; vib.connect(vg);
    f.connect(g); route(g, 0.4);
    for (const d of [-9, 0, 9]) {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = d;
      vg.connect(o.detune); o.connect(f); o.start(t); o.stop(t + dur + 0.2);
    }
    vib.start(t); vib.stop(t + dur + 0.2);
  }
  function riser(t, dur) {
    const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + dur);
    g.gain.setValueAtTime(0.0001, t + dur + 0.01);
    n.connect(f); f.connect(g); route(g, 0.3); n.start(t); n.stop(t + dur + 0.05);
  }

  /* ---- 곡 (D단조: Dm – B♭ – F – C) ---- */
  const ROOT = [38, 34, 41, 36];
  const CH = [[50, 53, 57, 62], [46, 50, 53, 58], [53, 57, 60, 65], [48, 52, 55, 60]];
  // 주제 선율 (8분음표, 0 = 쉼)
  const THEME = [
    [69, 0, 74, 0, 76, 77, 0, 76], [74, 0, 0, 70, 72, 74, 0, 0],
    [72, 0, 77, 0, 76, 72, 0, 69], [67, 0, 72, 0, 76, 0, 74, 0],
  ];
  const BPM = [116, 128, 138];

  let level = -1, want = -1, step = 0, nextT = 0, timer = null, vol = 0.5, paused = false, switchAt = -1;
  function tick() {
    const ahead = ac.currentTime + 0.18;
    while (nextT < ahead) {
      if (switchAt >= 0 && step >= switchAt) {
        level = want; switchAt = -1;
        crash(nextT); boom(nextT, 0.9);
      }
      if (level >= 0) play(nextT, step);
      nextT += 60 / BPM[Math.max(0, level)] / 4; step++;
    }
  }
  function play(t, n) {
    const s = n % 16, bar = Math.floor(n / 16) % 4, barLen = (60 / BPM[level]) * 4, st = barLen / 16;
    const r = ROOT[bar], ch = CH[bar];
    if (s === 0) pad(t, level === 2 ? ch.concat(ch[0] + 12) : ch, barLen, level === 0 ? 700 : level === 1 ? 1300 : 2400, level === 0 ? 0.8 : 1);
    if (level === 0) {
      if (s % 2 === 0) bass(t, r, st * 1.6, 260, 0.7);
      if (s === 0 || s === 3) kick(t, s === 0 ? 0.9 : 0.55); // 심장 박동
      if (s === 0 && bar === 0) boom(t, 0.6);
      return;
    }
    // 레이스
    const cut = level === 2 ? 1100 + bar * 120 : 500 + bar * 90;
    bass(t, s % 4 === 2 ? r + 12 : r, st * 0.9, cut, level === 2 ? 1.05 : 0.95);
    if (s % 4 === 0) kick(t, 1);
    if (s === 4 || s === 12) snare(t);
    if (level === 2 ? true : s % 2 === 0) hat(t, s % 4 === 2 ? 1.4 : 0.8);
    if (bar === 3 && s >= 12) snare(t, 0.35 + (s - 12) * 0.15); // 마디 끝 몰아치기
    if (s === 0 && bar === 0) { boom(t, 0.7); if (level === 2) crash(t, 0.6); }
    if (level === 2 && s % 2 === 0) { const m = THEME[bar][s / 2]; if (m) lead(t, m, st * 2.6); }
  }

  function fadeTo(v, sec = 0.6) { out.gain.cancelScheduledValues(ac.currentTime); out.gain.setTargetAtTime(Math.max(0.0001, v), ac.currentTime, sec / 3); }
  function ensure() {
    if (timer) return;
    step = 0; nextT = ac.currentTime + 0.08;
    timer = setInterval(tick, 25);
  }
  return {
    // 단계 바꾸기. 레이스 중 올라갈 때는 마디 끝에서 드럼을 몰아치며 넘어간다
    set(l) {
      if (l === want) return;
      want = l;
      if (vol <= 0) return;
      ensure(); paused = false; fadeTo(vol);
      if (level < 0 || l < level) { level = l; switchAt = -1; step = Math.ceil(step / 16) * 16; return; }
      const next = Math.ceil((step + 1) / 16) * 16 + (l === 2 ? 16 : 0);
      switchAt = next;
      if (l === 2) riser(ac.currentTime, (next - step) * (60 / BPM[level] / 4));
    },
    // 출발 신호 순간 쾅
    hit() {
      if (vol <= 0) return;
      const t = ac.currentTime + 0.01; boom(t, 1); crash(t, 0.8); kick(t, 1);
      level = want = 1; switchAt = -1; ensure(); step = 0; nextT = t + 0.05; fadeTo(vol, 0.2);
    },
    // 완주: 장조로 끝나는 마무리
    finish(win) {
      if (vol <= 0 || !timer) return;
      clearInterval(timer); timer = null; level = want = -1; switchAt = -1;
      const t = ac.currentTime + 0.05;
      boom(t, 1); crash(t, 1); kick(t, 1);
      const notes = win ? [50, 54, 57, 62, 66, 69] : [50, 53, 57, 62];
      pad(t, notes, 3.2, 2600, 1.6);
      if (win) { lead(t, 74, 0.5); lead(t + 0.5, 78, 0.5); lead(t + 1.0, 81, 1.8); }
      bass(t, 38, 2.5, 400, 1);
      out.gain.setTargetAtTime(0.0001, t + 3.0, 0.8);
    },
    stop() { if (timer) { clearInterval(timer); timer = null; } level = want = -1; switchAt = -1; fadeTo(0, 0.8); },
    pause(on) { paused = on; if (timer) fadeTo(on ? vol * 0.25 : vol, 0.3); },
    volume(v) { vol = v; if (v <= 0) { if (timer) { clearInterval(timer); timer = null; } level = -1; fadeTo(0, 0.3); } else if (want >= 0) { const w = want; want = -1; this.set(w); } },
    get level() { return level; },
  };
}
