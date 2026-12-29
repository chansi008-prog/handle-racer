// 레이싱 음악: 실제 곡 파일 5개 (songs/). 모두 Kevin MacLeod (incompetech.com), CC BY 4.0 → 홈 화면에 이름을 적어 둠.
// 폰에 맞게 앞뒤를 자르고 소리 크기를 맞춰 줄인 파일. 경주마다 바로 전 곡을 빼고 무작위로 고른다.
// 단계: 0 = 출발 대기 (곡을 미리 받아 두기만 함), 1 = 레이스, 2 = 마지막 바퀴 (조금 빠르고 크게)
const SONGS = [
  { f: 'ready', name: 'Ready Aim Fire' },
  { f: 'metal', name: 'Metalmania' },
  { f: 'getaway', name: 'Mistake the Getaway' },
  { f: 'armies', name: 'Five Armies' },
  { f: 'king', name: 'Hall of the Mountain King' },
];
const V = 1; // 곡 파일을 바꾸면 올리기

export function createMusic(ac, dest = ac.destination) {
  const out = ac.createGain(); out.gain.value = 0; out.connect(dest);
  const el = new Audio(); el.preload = 'auto'; el.preservesPitch = true;
  ac.createMediaElementSource(el).connect(out);
  let level = -1, vol = 0, cur = -1, paused = false, stopT = null, priming = true;

  // 아이폰은 화면을 만진 순간에 한 번 틀어 둔 소리만 나중에 마음대로 틀 수 있다 (소리는 0이라 안 들림)
  load(next());
  el.play().then(() => { priming = false; if (level < 1) { el.pause(); el.currentTime = 0; } }).catch(() => { priming = false; });
  // 앱을 내려 두면 멈추고, 돌아오면 이어서
  document.addEventListener('visibilitychange', () => { if (document.hidden) el.pause(); else if (level >= 1 && vol > 0) play(); });

  function next() { let i; do i = Math.floor(Math.random() * SONGS.length); while (i === cur); return i; }
  function load(i) { cur = i; el.src = `songs/${SONGS[i].f}.m4a?v=${V}`; }
  function fade(v, sec) { const t = ac.currentTime; out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(v, t, sec / 3); }
  function loud() { return vol * (level === 2 ? 1.15 : 1); }
  function play() { clearTimeout(stopT); el.play().catch(() => {}); }
  function halt(sec) { // 서서히 줄인 뒤 멈추고, 다음 곡을 미리 받기
    fade(0, sec); clearTimeout(stopT);
    const had = level >= 1; level = -1; paused = false;
    stopT = setTimeout(() => { el.pause(); if (had) load(next()); }, sec * 1000 + 200);
  }
  el.addEventListener('ended', () => { if (level < 1) return; load(next()); rate(); play(); }); // 긴 경주: 다음 곡으로
  function rate() { el.defaultPlaybackRate = el.playbackRate = level === 2 ? 1.06 : 1; }

  return {
    set(l) {
      if (l === 0) { // 새 경주 준비
        if (level === 0) return;
        clearTimeout(stopT); if (level >= 1 || (!priming && !el.paused)) { el.pause(); load(next()); }
        fade(0, 0.1); level = 0; paused = false; rate(); return;
      }
      if (level < 1 || l === level) return;
      level = l; rate(); if (!paused) fade(loud(), 0.6);
    },
    hit() { // 출발 신호와 함께 시작
      level = 1; paused = false; rate(); if (vol <= 0) return;
      if (el.currentTime > 0.05) el.currentTime = 0;
      fade(loud(), 0.1); play();
    },
    finish() { if (level >= 1) halt(4); },
    stop() { if (level >= 0) halt(0.8); },
    pause(on) { paused = on; if (level < 1 || vol <= 0) return; fade(on ? vol * 0.25 : loud(), 0.3); },
    volume(v) { // 음악 켜기/끄기
      vol = v; if (level < 1) return;
      if (v <= 0) { fade(0, 0.3); el.pause(); } else { play(); fade(loud(), 0.3); }
    },
    get level() { return level; },
    pick(i) { load(i); }, // 다음 곡 정하기 (시험용)
    get songs() { return SONGS.length; },
    get now() { return { name: SONGS[cur].name, t: el.currentTime, paused: el.paused, gain: out.gain.value, rate: el.playbackRate, dur: el.duration }; },
  };
}
