// 박진감 있는 레이싱 음악 5곡 — 파일 없이 브라우저에서 직접 합성 (직접 만든 곡이라 저작권 걱정 없음)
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

  function pluck(t, m, dur, v = 1) { // 짧게 튕기는 신스 (아르페지오)
    const f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 4; f.frequency.setValueAtTime(3800, t); f.frequency.exponentialRampToValueAtTime(700, t + dur);
    env(g, t, 0.004, 0.06 * v, dur * 0.6, dur * 0.4);
    f.connect(g); route(g, 0.28);
    for (const [type, d] of [['square', -6], ['sawtooth', 6]]) {
      const o = ac.createOscillator(); o.type = type; o.frequency.value = mtof(m); o.detune.value = d;
      o.connect(f); o.start(t); o.stop(t + dur + 0.1);
    }
  }

  /* ---- 곡 5개: 경주마다 하나를 골라 튼다 (모두 직접 만든 곡) ---- */
  const SONGS = [
    { // 영화 (D단조: Dm – B♭ – F – C)
      bpm: [116, 128, 138], groove: 'epic', root: [38, 34, 41, 36],
      ch: [[50, 53, 57, 62], [46, 50, 53, 58], [53, 57, 60, 65], [48, 52, 55, 60]],
      theme: [[69, 0, 74, 0, 76, 77, 0, 76], [74, 0, 0, 70, 72, 74, 0, 0], [72, 0, 77, 0, 76, 72, 0, 69], [67, 0, 72, 0, 76, 0, 74, 0]],
    },
    { // 질주 (E단조: Em – C – G – D) 옥타브로 튀는 베이스, 쿵쿵 네 박
      bpm: [124, 142, 154], groove: 'pump', root: [40, 36, 43, 38],
      ch: [[52, 55, 59, 64], [48, 52, 55, 60], [55, 59, 62, 67], [50, 54, 57, 62]],
      theme: [[76, 0, 79, 0, 83, 0, 81, 79], [76, 0, 0, 72, 76, 79, 0, 0], [74, 0, 79, 0, 83, 0, 86, 0], [81, 0, 78, 0, 74, 76, 78, 0]],
    },
    { // 천둥 (A단조: Am – G – F – E) 말발굽 베이스, 록 드럼
      bpm: [112, 134, 148], groove: 'rock', root: [33, 31, 29, 28],
      ch: [[57, 60, 64, 69], [55, 59, 62, 67], [53, 57, 60, 65], [52, 56, 59, 64]],
      theme: [[81, 0, 0, 76, 81, 83, 84, 0], [83, 0, 79, 0, 74, 0, 79, 0], [77, 0, 81, 0, 84, 0, 81, 77], [76, 0, 80, 0, 83, 0, 80, 0]],
    },
    { // 네온 (C단조: Cm – A♭ – E♭ – B♭) 16분 아르페지오
      bpm: [118, 132, 144], groove: 'synth', root: [36, 32, 39, 34],
      ch: [[48, 51, 55, 60], [44, 48, 51, 56], [51, 55, 58, 63], [46, 50, 53, 58]],
      theme: [[72, 0, 75, 0, 79, 0, 77, 75], [72, 0, 0, 68, 72, 75, 0, 0], [70, 0, 75, 0, 79, 0, 82, 0], [77, 0, 74, 0, 70, 72, 74, 0]],
    },
    { // 폭풍 (F#단조: F#m – D – A – E) 빠른 브레이크비트
      bpm: [128, 152, 170], groove: 'break', root: [42, 38, 33, 40],
      ch: [[54, 57, 61, 66], [50, 54, 57, 62], [57, 61, 64, 69], [52, 56, 59, 64]],
      theme: [[78, 0, 81, 0, 85, 0, 83, 81], [78, 0, 0, 74, 78, 81, 0, 0], [76, 0, 81, 0, 85, 0, 88, 0], [83, 0, 80, 0, 76, 78, 80, 0]],
    },
  ];
  let song = SONGS[0], lastSong = -1;
  let forced = -1;
  function pickSong() { let i; if (forced >= 0) { i = forced; forced = -1; lastSong = i; song = SONGS[i]; return; } do { i = Math.floor(Math.random() * SONGS.length); } while (i === lastSong && SONGS.length > 1); lastSong = i; song = SONGS[i]; }
  const BPM = (l) => song.bpm[Math.max(0, l)];

  let level = -1, want = -1, step = 0, nextT = 0, timer = null, vol = 0.5, paused = false, switchAt = -1;
  function tick() {
    const ahead = ac.currentTime + 0.18;
    while (nextT < ahead) {
      if (switchAt >= 0 && step >= switchAt) {
        level = want; switchAt = -1;
        crash(nextT); boom(nextT, 0.9);
      }
      if (level >= 0) play(nextT, step);
      nextT += 60 / BPM(level) / 4; step++;
    }
  }
  function play(t, n) {
    const s = n % 16, bar = Math.floor(n / 16) % 4, barLen = (60 / BPM(level)) * 4, st = barLen / 16;
    const r = song.root[bar], ch = song.ch[bar], top = level === 2, gr = song.groove;
    if (s === 0) pad(t, top ? ch.concat(ch[0] + 12) : ch, barLen, level === 0 ? 700 : level === 1 ? 1300 : 2400, level === 0 ? 0.8 : gr === 'epic' ? 1 : 0.7);
    if (level === 0) { // 출발 대기: 심장 박동 (모든 곡 같은 틀)
      if (s % 2 === 0) bass(t, r, st * 1.6, 260, 0.7);
      if (s === 0 || s === 3) kick(t, s === 0 ? 0.9 : 0.55);
      if (s === 0 && bar === 0) boom(t, 0.6);
      return;
    }
    const cut = top ? 1100 + bar * 120 : 500 + bar * 90;
    const melody = () => { if (top && s % 2 === 0) { const m = song.theme[bar][s / 2]; if (m) lead(t, m, st * 2.6); } };
    if (gr === 'epic') {
      bass(t, s % 4 === 2 ? r + 12 : r, st * 0.9, cut, top ? 1.05 : 0.95);
      if (s % 4 === 0) kick(t, 1);
      if (s === 4 || s === 12) snare(t);
      if (top ? true : s % 2 === 0) hat(t, s % 4 === 2 ? 1.4 : 0.8);
      if (bar === 3 && s >= 12) snare(t, 0.35 + (s - 12) * 0.15);
      if (s === 0 && bar === 0) { boom(t, 0.7); if (top) crash(t, 0.6); }
    } else if (gr === 'pump') {
      if (s % 2 === 0) bass(t, s % 4 === 2 ? r + 12 : r, st * 1.7, cut + 300, 1);
      if (s % 4 === 0) kick(t, 1.05);
      if (s === 4 || s === 12) { snare(t, 0.9); noiseHit(t, { f: 1200, q: 1.2, v: 0.25, dur: 0.12, wet: 0.2 }); }
      if (s % 4 === 2) noiseHit(t, { f: 7000, type: 'highpass', q: 0.4, v: 0.11, dur: 0.16, wet: 0.05 }); // 열린 하이햇
      else if (top) hat(t, 0.8);
      if (top && s % 2 === 1) pluck(t, ch[(s >> 1) % 4] + 12, st * 0.9, 0.7);
      if (s === 0 && bar === 0) crash(t, top ? 0.7 : 0.4);
      if (bar === 3 && s >= 8 && s % 2 === 0) snare(t, 0.3 + (s - 8) * 0.1);
    } else if (gr === 'rock') {
      if (s % 4 !== 1) bass(t, s % 8 === 6 ? r + 7 : r, st * 0.8, cut + 200, 1.05); // 따-다닥
      if (s === 0 || s === 8 || s === 10 || (top && (s === 14 || s === 15))) kick(t, 1);
      if (s === 4 || s === 12) snare(t, 1.1);
      if (s % 2 === 0) hat(t, s % 4 === 0 ? 1.2 : 0.8);
      if (s === 0 && (top || bar === 0)) crash(t, top ? 0.55 : 0.4);
      if (s === 0) pad(t, [ch[0] - 12, ch[0] - 5, ch[0]], st * 6, 1800, 0.9); // 파워 코드
      if (bar === 3 && s >= 12) snare(t, 0.4 + (s - 12) * 0.15);
    } else if (gr === 'synth') {
      pluck(t, ch[[0, 1, 2, 3, 2, 1][s % 6] % 4] + (s % 8 < 4 ? 12 : 24), st * 1.1, top ? 0.9 : 0.6);
      if (s % 2 === 0) bass(t, r, st * 1.6, cut, 0.9);
      if (s % 4 === 0) kick(t, 1);
      if (s === 4 || s === 12) { snare(t, 0.8); noiseHit(t, { f: 1500, q: 0.9, v: 0.3, dur: 0.18, wet: 0.4 }); }
      if (s % 4 === 2) hat(t, 1.3); else if (top) hat(t, 0.6);
      if (s === 0 && bar === 0) { boom(t, 0.5); crash(t, 0.4); }
    } else { // break
      if (s === 0 || s === 8) bass(t, r, st * 7.5, cut * 0.6, 1.15); // 길게 으르렁
      if (s === 0 || s === 10 || (top && s === 6)) kick(t, 1);
      if (s === 4 || s === 12) snare(t, 1.1);
      if (s === 7 || s === 15) snare(t, 0.3);
      hat(t, s % 2 ? 0.6 : 1.1);
      if (top && s % 4 === 3) pluck(t, ch[(s >> 2) % 4] + 24, st * 0.8, 0.6);
      if (s === 0 && bar === 0) { boom(t, 0.8); crash(t, 0.6); }
      if (bar === 3 && s >= 12) snare(t, 0.5 + (s - 12) * 0.15);
    }
    melody();
  }

  function fadeTo(v, sec = 0.6) { out.gain.cancelScheduledValues(ac.currentTime); out.gain.setTargetAtTime(Math.max(0.0001, v), ac.currentTime, sec / 3); }
  function ensure() {
    if (timer) return;
    step = 0; nextT = ac.currentTime + 0.08; pickSong();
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
      if (l === 2) riser(ac.currentTime, (next - step) * (60 / BPM(level) / 4));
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
    pick(i) { forced = i; }, // 다음 곡 정하기 (시험용)
    get songs() { return SONGS.length; },
  };
}
