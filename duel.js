'use strict';
// «Дуэль магов 3D» — клиент. Под интерфейсом — 3D-сцена (scene3d.js, window.S3): маги Mixamo с палочками, ауры, снаряды.
// Сверху прозрачный холст 1920×1080: HUD, надписи, пузыри реплик. Меню — HTML (#ui).
// Режимы: онлайн (сервер считает всё) и тренировка с ботом (те же правила локально).

const W = 1920, H = 1080;
const cv = document.getElementById('c'), ctx = cv.getContext('2d'), UI = document.getElementById('ui');
let scale = 1, offX = 0, offY = 0;
function resize() {
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
  scale = Math.min(cv.width / W, cv.height / H);
  offX = (cv.width - W * scale) / 2; offY = (cv.height - H * scale) / 2;
}
addEventListener('resize', resize); resize();

const SP = DUEL.SPELLS;
const IMG = {};
const ART = Object.keys(SP).filter(k => k !== 'rest').map(k => 'icon_' + k);
for (const n of ART) { const im = new Image(); im.src = 'art/' + n + '.png'; IMG[n] = im; }
const ok = n => IMG[n] && IMG[n].complete && IMG[n].naturalWidth > 0;

const HERO_IDS = ['ganfaul', 'arissa', 'knight', 'night'];
const PORTRAIT = {};                                   // id → canvas (рисует 3D-сцена)
function whenS3(fn) { if (window.S3 && window.S3.ready) fn(); else addEventListener('s3ready', fn, { once: true }); }

// ---------- состояние клиента ----------
const S = {
  screen: 'menu', mode: null,
  you: 0, names: ['Маг', 'Соперник'], g: null,
  ws: null, code: '', err: '',
  shake: 0, banner: null, castLock: -1,
  test: localStorage.getItem('duel_test') === '1',
  tts: localStorage.getItem('duel_tts') !== '0',
  list: localStorage.getItem('duel_list') === '1',
  name: localStorage.getItem('duel_name') || '',
  hero: HERO_IDS.includes(localStorage.getItem('duel_hero')) ? localStorage.getItem('duel_hero') : 'ganfaul',
  heroes: ['ganfaul', 'knight'], loading: false,
  overShown: false, rematchWant: [false, false], oppLeft: false,
  said: [null, null], whiteout: 0, talk: [0, 0], listening: false,
};
const P = [], FX = [];
// экранные точки магов в координатах холста 1920×1080 (обновляются из 3D каждый кадр)
const WAND = [{ x: 640, y: 560 }, { x: 1280, y: 560 }];
const BODY = [{ x: 480, y: 640 }, { x: 1440, y: 640 }];
const HEAD = [{ x: 480, y: 380 }, { x: 1440, y: 380 }];

// ---------- звук: всё синтезируется, без файлов ----------
let AC = null, MASTER = null;
function audio() {
  if (!AC) try { AC = new (window.AudioContext || window.webkitAudioContext)(); MASTER = AC.createGain(); MASTER.gain.value = 0.9; MASTER.connect(AC.destination); } catch (e) {}
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f, d, type = 'sine', v = 0.12, slide = 0, delay = 0, attack = 0.005) {
  const a = audio(); if (!a) return; const t0 = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t0 + d);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(g).connect(MASTER); o.start(t0); o.stop(t0 + d + 0.05);
}
function noise(d, v = 0.14, type = 'highpass', freq = 600, toFreq = 0, delay = 0, q = 0.7) {
  const a = audio(); if (!a) return; const t0 = a.currentTime + delay;
  const b = a.createBuffer(1, Math.max(1, a.sampleRate * d), a.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 1.5);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t0); if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t0 + d);
  g.gain.value = v; s.buffer = b; s.connect(f).connect(g).connect(MASTER); s.start(t0);
}
const boom = (k = 1, delay = 0) => { tone(70, 0.6 * k + 0.3, 'sine', 0.35 * Math.min(1, k), 0.4, delay); noise(0.5 * k + 0.3, 0.25 * Math.min(1.2, k), 'lowpass', 1800, 120, delay); };
const SND = {
  launch: { // звук вылета
    diffindo: () => { tone(2600, 0.18, 'square', 0.05, 0.3); noise(0.2, 0.12, 'highpass', 4000); },
    reducto: () => { noise(0.35, 0.12, 'bandpass', 600, 2400); tone(300, 0.3, 'triangle', 0.08, 2); },
    confringo: () => { noise(0.7, 0.16, 'bandpass', 300, 1500, 0, 1.2); tone(110, 0.6, 'sawtooth', 0.06, 1.8); },
    bombarda: () => { tone(160, 0.8, 'sawtooth', 0.09, 5); tone(240, 0.8, 'square', 0.04, 4); noise(0.8, 0.1, 'bandpass', 200, 3000); },
    incendio: () => { noise(1.0, 0.2, 'bandpass', 900, 1600, 0, 0.6); noise(1.0, 0.08, 'lowpass', 300); },
    glacius: () => { for (let i = 0; i < 6; i++) tone(1800 + Math.random() * 1600, 0.25, 'sine', 0.05, 1, i * 0.05); noise(0.3, 0.08, 'highpass', 6000); },
    rictusempra: () => { [0, 1, 2, 3].forEach(i => tone(600 + i * 150, 0.15, 'triangle', 0.08, 1.6, i * 0.08)); },
    expelliarmus: () => { noise(0.12, 0.25, 'highpass', 1500); tone(900, 0.35, 'sawtooth', 0.07, 0.3); },
    accio: () => { noise(0.6, 0.12, 'bandpass', 3000, 300); tone(400, 0.6, 'sine', 0.06, 0.5); },
    stupefy: () => { for (let i = 0; i < 4; i++) tone(180 + i * 40, 0.5, 'sawtooth', 0.04, 3, i * 0.03); noise(0.4, 0.1, 'bandpass', 2500); },
    protego: () => { [523, 784, 1046].forEach((f, i) => tone(f, 0.8, 'sine', 0.06, 1, i * 0.03, 0.05)); },
    protego_maxima: () => { [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 1.4, 'triangle', 0.06, 1, i * 0.06, 0.08)); tone(2093, 1.6, 'sine', 0.04, 1, 0.3); },
    finite: () => { tone(1568, 1.2, 'sine', 0.09, 1, 0, 0.01); tone(2093, 1.0, 'sine', 0.05, 1, 0.05); noise(0.8, 0.06, 'bandpass', 5000, 800); },
    episkey: () => { [659, 784, 988].forEach((f, i) => tone(f, 0.7, 'sine', 0.07, 1, i * 0.1, 0.03)); },
    vulnera: () => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.9, 'triangle', 0.06, 1, i * 0.09, 0.04)); },
    rest: () => { [523, 659, 784].forEach((f, i) => tone(f, 0.5, 'sine', 0.06, 1, i * 0.1, 0.05)); },
  },
  hit: { // звук попадания
    diffindo: () => { noise(0.15, 0.2, 'highpass', 3000); tone(1400, 0.12, 'square', 0.04, 0.5); },
    reducto: () => boom(0.8),
    confringo: () => { boom(1.2); noise(1.0, 0.12, 'bandpass', 500, 200, 0.1); },
    bombarda: () => { boom(2.2); boom(1.2, 0.15); noise(1.6, 0.15, 'lowpass', 900, 60, 0.05); },
    incendio: () => { noise(0.9, 0.18, 'bandpass', 700, 300); },
    glacius: () => { noise(0.25, 0.25, 'highpass', 2500); for (let i = 0; i < 5; i++) tone(2400 + Math.random() * 1500, 0.3, 'sine', 0.04, 0.9, 0.03 * i); },
    rictusempra: () => { [0, 1, 2, 3, 4].forEach(i => tone(i % 2 ? 900 : 700, 0.1, 'triangle', 0.08, 1, i * 0.09)); },
    expelliarmus: () => { noise(0.2, 0.25, 'highpass', 1200); tone(220, 0.25, 'square', 0.06, 0.5); [0, 1, 2].forEach(i => tone(1200 - i * 200, 0.08, 'triangle', 0.05, 1, 0.2 + i * 0.12)); },
    accio: () => { [300, 450, 600, 800].forEach((f, i) => tone(f, 0.15, 'sine', 0.06, 1.3, i * 0.06)); },
    stupefy: () => { noise(0.3, 0.25, 'bandpass', 1500); tone(1800, 0.5, 'sine', 0.05, 0.3); tone(90, 0.6, 'sawtooth', 0.06, 0.6); },
  },
  block: () => { tone(1500, 0.2, 'square', 0.05, 0.6); noise(0.4, 0.14, 'highpass', 3000); [3000, 3600, 4200].forEach((f, i) => tone(f, 0.3, 'sine', 0.03, 1, i * 0.04)); },
  shatter: () => { noise(0.6, 0.22, 'highpass', 2000); for (let i = 0; i < 8; i++) tone(2000 + Math.random() * 3000, 0.25, 'sine', 0.035, 0.8, i * 0.03); },
  reflect: () => { tone(400, 0.4, 'sawtooth', 0.06, 2.5); noise(0.3, 0.1, 'bandpass', 2000, 4000); },
  burnTick: () => { noise(0.5, 0.12, 'bandpass', 1200, 400); },
  fizzle: () => { noise(0.4, 0.1, 'highpass', 2000); tone(180, 0.35, 'sawtooth', 0.04, 0.5); },
  turn: () => tone(660, 0.2, 'triangle', 0.06),
  tick: () => tone(1200, 0.05, 'square', 0.03),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.8, 'triangle', 0.1, 1, i * 0.14)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.8, 'triangle', 0.08, 1, i * 0.2)),
};

// ---------- озвучка соперника (синтез речи) ----------
function speak(text, side) {
  if (!S.tts || !text) return;
  const pitch = side === 0 ? 1.15 : 0.8, rate = 1.05;
  VOICE.muteUntil = performance.now() + 450 + text.length * 85;    // свой микрофон не слышит чужую озвучку
  if (window.Voice && window.Voice.speak) { try { window.Voice.speak(text, pitch, rate); } catch (e) {} return; }
  if (!window.speechSynthesis) return;
  try {
    const u = new SpeechSynthesisUtterance(text); u.lang = 'ru-RU'; u.pitch = pitch; u.rate = rate; u.volume = 1;
    const v = speechSynthesis.getVoices().find(v => /ru/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) {}
}

// ---------- 2D-частицы поверх сцены (салют победы) ----------
function burst2d(x, y, color, n = 40, sp = 7, life = 0.9, size = 5, up = 0, g = 0.12) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = sp * (0.3 + Math.random());
    P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life: life * (0.6 + Math.random() * 0.6), max: life, color, size: size * (0.5 + Math.random()), g }); }
}
function floatText(x, y, text, color, size = 64) { FX.push({ type: 'text', x, y, text, color, size, t: 0, max: 1.5 }); }
// надпись над головой мага: k — номер строки (0 — ниже всех)
function over(side, text, color, size = 60, k = 0) { floatText(HEAD[side].x, Math.max(400, HEAD[side].y + 60) - k * 58, text, color, size); }

// ---------- 3D-эффекты (через window.S3) ----------
const X = {
  on: () => window.S3 && window.S3.inDuel && window.S3.inDuel(),
  body: s => S3.at.body(s), tip: s => S3.at.tip(s), feet: s => S3.at.feet(s), head: s => S3.at.head(s),
};

// ---------- события боя ----------
const ST_RU = { burn: 'Горение', chill: 'Заморозка', weak: 'Щекотка', disarmed: 'Обезоружен' };
function showEvents(evs) {
  for (const e of evs) {
    if (e.e === 'cast') castFx(e);
    else if (e.e === 'fizzle') {
      if (e.who === S.you) S.castLock = -1;
      if (X.on()) S3.burst(X.tip(e.who), '#9a9a9a', 30, 1.2, 0.9, 0.1, { g: -0.3, glow: 1.2 });
      SND.fizzle();
      if (e.who === S.you) banner(`${SP[e.spell].ru}: нужно ${e.need} маны, есть ${e.have}`, '#c9c9c9', 2.2);
    } else if (e.e === 'cooldown') {
      if (e.who === S.you) { S.castLock = -1; banner(`${SP[e.spell].ru} перезаряжается: ещё ${e.left} ход${e.left === 1 ? '' : 'а'}`, '#c9c9c9', 2.2); SND.fizzle(); }
    } else if (e.e === 'burn') {
      SND.burnTick();
      if (X.on()) { S3.burst(X.body(e.who), '#ff8a2a', 70, 2.2, 0.9, 0.2, { up: 1.5, g: -1, color2: '#ff2a00' }); S3.flash(X.body(e.who), '#ff7a1a', 20, 0.6); S3.hurt(e.who, 0.3); }
      over(e.who, '−' + e.dmg + ' 🔥', '#ffae4a', 58);
    } else if (e.e === 'noregen') { if (e.who === S.you) banner('Обезоружен — мана в этот ход не пришла', '#ff8a8a', 2); over(e.who, 'Без маны', '#ff8a8a', 44, 1); }
    else if (e.e === 'skip') { banner((e.who === S.you ? 'Вы оглушены' : 'Соперник оглушён') + ' — пропуск хода', '#c04bff', 2.2); }
    else if (e.e === 'timeout') { banner('Время вышло! Ход переходит', '#ffb0b0', 1.8); }
    else if (e.e === 'turn') { S.castLock = -1; if (S.g && !S.g.over) SND.turn(); }
    else if (e.e === 'over') { finale(e.winner); setTimeout(showOver, 2600); }
  }
}
function banner(text, color, sec = 2) { S.banner = { text, color, t: 0, max: sec }; }

function castFx(e) {
  const sp = SP[e.spell], a = e.who, b = 1 - a, id = e.spell;
  if (a !== S.you && S.mode !== 'online') speak(sp.ru + '!', a);
  if (S.mode !== 'online') S.said[a] = { text: sp.ru + '!', t: 2.2, spell: true };
  FX.push({ type: 'title', text: sp.en, color: sp.color, t: 0, max: 1.4 });
  if (e.tax > 0) over(a, '❄ +' + e.tax + ' маны', '#9fe6ff', 38, 1);
  if (e.weakened) over(a, 'Хи-хи… слабее', '#ff9fd8', 38, 2);
  if (!X.on()) { (SND.launch[id] || SND.launch.reducto)(); return; }
  S3.cast(a, id, e, () => {
    (SND.launch[id] || SND.launch.reducto)();
    S3.burst(X.tip(a), sp.color, 40, 2.2, 0.5, 0.1, { g: 0 });
    S3.flash(X.tip(a), sp.color, 18, 0.4);
    release(e, a, b);
  });
}

// момент, когда заклинание срывается с палочки
function release(e, a, b) {
  const sp = SP[e.spell], id = e.spell;
  switch (sp.kind) {
    case 'shield': {
      const gold = id === 'protego_maxima', c = gold ? '#ffe27a' : '#8fd6ff';
      S3.burst(X.body(a), c, 120, 3.2, 1, 0.12, { g: 0, sys: gold ? 'star' : undefined });
      S3.ring(X.feet(a), c, 3.2, 0.7); S3.flash(X.body(a), c, 30, 0.8); S3.shieldPulse(a);
      if (gold) S3.ring(X.body(a), '#fff2b0', 2.6, 0.6, true);
      return;
    }
    case 'heal':
      S3.helix(a, sp.color, id === 'vulnera');
      over(a, e.heal > 0 ? '+' + e.heal + ' ❤' : 'Здоровье полное', '#9dff8a', e.heal > 0 ? 66 : 44);
      if (e.cleansed.length) over(a, 'Горение погашено', '#c6ff5a', 40, 1);
      return;
    case 'rest':
      S3.rise(a, ['#6dffb0', '#4fb8ff', '#ffffff'], 90); S3.flash(X.body(a), '#4fb8ff', 20, 1.2);
      over(a, e.gain > 0 ? '+' + e.gain + ' MP' : 'Мана уже полная', '#6dd0ff', e.gain > 0 ? 64 : 46);
      return;
  }
  if (id === 'finite') {
    S3.ring(X.feet(a), '#ffffff', 9, 0.9); S3.ring(X.body(a), '#ffffff', 4, 0.6, true);
    S3.burst(X.body(a), '#ffffff', 120, 4, 1, 0.1, { g: 0, sys: 'star' }); S3.flash(X.body(a), '#ffffff', 40, 0.7);
    if (e.cleansed.length) over(a, 'Снято: ' + e.cleansed.map(k => ST_RU[k]).join(', '), '#ffffff', 40);
    if (e.broke) setTimeout(() => { SND.shatter(); S3.shards(X.body(b), '#bfefff', 40, 4); S3.shieldPulse(b); over(b, 'Щит разрушен', '#bfefff', 46); }, 350);
    return;
  }
  if (id === 'accio') { S3.pull(a, b, 1.1, ['#4fb8ff', '#5dff9a']); setTimeout(() => pullDone(e, a, b), 1100); return; }
  S3.bolt(id, a, b, at => impact(e, a, b, at));
}

function impact(e, a, b, at) {
  const id = e.spell;
  if (e.broke) {
    SND.shatter(); S3.shieldPulse(b); S3.shards(at, '#bfefff', 50, 5); S3.flash(at, '#bfefff', 40, 0.6);
    over(b, 'Щит разбит!', '#bfefff', 56);
  }
  if (e.blocked && !e.broke) {
    SND.block(); S3.shieldPulse(b);
    const p = at.clone(); p.x += (b ? -0.7 : 0.7);
    S3.burst(p, '#9fe0ff', 100, 4, 0.9, 0.12, { g: 0.5 }); S3.flash(p, '#9fe0ff', 35, 0.5);
    over(b, e.dmg > 0 ? `Щит! −${e.dmg}` : `Щит поглотил ${e.absorbed}`, '#9fe0ff', 54);
    if (e.reflected > 0) setTimeout(() => { SND.reflect(); S3.bolt('reflect', b, a, at2 => reflectHit(e, b, a, at2)); }, 250);
  }
  const k = Math.min(1.6, e.dmg / 35);
  if (e.dmg > 0) {
    (SND.hit[id] || SND.hit.reducto)();
    S3.hurt(b, k); S3.shake(0.5 + k);
    over(b, '−' + e.dmg + (e.shatter ? ' РАСКОЛ!' : ''), e.shatter ? '#9fe6ff' : '#ff6b6b', 70 + k * 36);
  } else if (!e.blocked) (SND.hit[id] || (() => {}))();
  const floor = X.feet(b);
  switch (id) {
    case 'diffindo': S3.burst(at, '#ff3b4f', 60, 3, 0.7, 0.1); S3.burst(at, '#ffd0d6', 20, 4, 0.4, 0.14, { sys: 'star' }); S3.flash(at, '#ff3b4f', 25, 0.3); break;
    case 'reducto': S3.burst(at, '#ffd24a', 130, 4.5, 1, 0.14, { up: 1 }); S3.sprite(at, '#ffd24a', 0.8, 0.4, 3); S3.flash(at, '#ffb020', 40, 0.5); break;
    case 'confringo':
      S3.burst(at, '#ffb347', 170, 5, 1.2, 0.2, { up: 1.5, color2: '#ff2a00' }); S3.burst(at, '#ff3d1f', 90, 3.5, 1, 0.18, { up: 2, g: -0.5 });
      S3.ring(floor, '#ffb347', 3.5, 0.6); S3.sprite(at, '#ff8a2a', 1.2, 0.5, 2.5); S3.flash(at, '#ff7a1a', 60, 0.7); break;
    case 'bombarda':
      S.whiteout = 0.25; S3.burst(at, '#ff2a6a', 240, 7, 1.5, 0.22, { up: 2 }); S3.burst(at, '#ffd0e0', 120, 5, 1.1, 0.12, { up: 2.5 });
      S3.shards(floor.clone().setY(0.3), '#8a7a98', 45, 5); S3.ring(floor, '#ff4f8a', 6, 0.9); S3.ring(at, '#ffffff', 3, 0.5, true);
      S3.sprite(at, '#ff4f8a', 1.6, 0.6, 3); S3.flash(at, '#ff2a6a', 70, 0.9); S3.shake(2.2); break;
    case 'incendio': S3.burst(at, '#ff8a2a', 130, 3, 1.1, 0.24, { up: 2.5, g: -1, color2: '#ff2a00' }); S3.flash(at, '#ff7a1a', 40, 0.8); break;
    case 'glacius': S3.shards(at, '#bff3ff', 45, 4); S3.burst(at, '#e8fbff', 80, 3.5, 0.9, 0.1, { sys: 'star', g: 0.3 }); S3.ring(floor, '#9fe6ff', 2.6, 0.8); S3.flash(at, '#7fdcff', 40, 0.7); break;
    case 'rictusempra': S3.burst(at, '#ff8fd1', 60, 3, 1.3, 0.14, { sys: 'star', g: -0.4 }); S3.burst(at, '#ffe86a', 60, 3, 1.3, 0.14, { sys: 'star', g: -0.4 }); S3.flash(at, '#ff8fd1', 25, 0.5); break;
    case 'expelliarmus': S3.burst(at, '#ff2b2b', 90, 4, 0.8, 0.12); S3.ring(at, '#ff8080', 2, 0.4, true); S3.flash(at, '#ff2b2b', 40, 0.4); if (e.effects.includes('disarm')) S3.wandFly(b); break;
    case 'stupefy': S3.burst(X.head(b), '#e5a6ff', 90, 3, 1, 0.12, { sys: 'star' }); S3.ring(at, '#c04bff', 2.4, 0.5, true); S3.vortex(b, '#c04bff', 0.9); S3.flash(at, '#c04bff', 45, 0.6); break;
  }
  const lab = { burn: ['Подожжён!', '#ff9a3a'], chill: ['Заморожен!', '#9fe6ff'], weak: ['Ха-ха-ха!', '#ff8fd1'], disarm: ['Обезоружен!', '#ff6b6b'], stun: ['Оглушён!', '#e5a6ff'] };
  e.effects.forEach((ef, i) => setTimeout(() => over(b, lab[ef][0], lab[ef][1], 54, 1 + i), 150 + i * 200));
}

function reflectHit(e, from, to, at) {
  SND.hit.reducto(); S3.burst(at, '#ffe27a', 100, 4, 1, 0.12); S3.hurt(to, 0.6); S3.flash(at, '#ffe27a', 35, 0.5); S3.shake(0.8);
  over(to, '−' + e.reflected + ' отражено', '#ffe27a', 56);
}

function pullDone(e, a, b) {
  SND.hit.accio(); S3.burst(X.tip(a), '#5dff9a', 50, 2.5, 0.7, 0.1, { g: 0 });
  if (e.stolen > 0) { over(b, '−' + e.stolen + ' MP', '#6dd0ff', 54); over(a, '+' + e.stolen + ' MP', '#5dff9a', 60); }
  else over(b, 'Маны нет', '#9ad', 44);
}

// ---------- игра ----------
function myTurn() { return S.g && !S.g.over && S.g.turn === S.you; }

function castLocal(id) {
  audio();
  if (!S.g || S.g.over || !myTurn()) return;
  if (S.castLock === S.g.moves) return;
  if (S.mode === 'online') { S.castLock = S.g.moves; S.ws && S.ws.readyState === 1 && S.ws.send(JSON.stringify({ t: 'cast', spell: id })); }
  else { const r = DUEL.act(S.g, 0, id); showEvents(r.ev); if (r.ok) S.castLock = S.g.moves - 1; }
}

VOICE.muteUntil = 0;
LIVE.onClip = pcm => {
  if (S.mode !== 'online' || !S.ws || S.ws.readyState !== 1 || !S.g) return;
  S.ws.send(JSON.stringify({ t: 'voice', pcm: pcmToB64(pcm) }));
  S.talk[S.you] = pcm.length / 16000;
  if (myTurn()) { S.listening = true; S.said[S.you] = { text: '…', t: 3 }; }
};
VOICE.onPhrase = (alts, final) => {
  if (S.screen !== 'duel' || !S.g || S.g.over) return;
  if (performance.now() < VOICE.muteUntil) return;
  if (final && alts[0]) {
    S.said[S.you] = { text: alts[0].slice(0, 40), t: 2.5 };
    if (S.mode === 'online' && S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ t: 'said', text: alts[0].slice(0, 60) }));
  }
  for (const t of alts) {
    const m = matchSpell(t);
    if (!m) continue;
    // «Протего» — начало «Протего Максима»: ждём конца фразы
    const early = m.score >= 0.86 && m.id !== 'protego' && m.id !== 'vulnera' && m.id !== 'finite';
    if (final || early) {
      if (!myTurn()) { if (final) banner('Сейчас ход соперника', '#c9c9c9', 1.2); return; }
      castLocal(m.id); return;
    }
  }
};

// бот
let botT = 0;
function botUpdate(dt) {
  if (S.mode !== 'bot' || !S.g || S.g.over) return;
  const ev = DUEL.tick(S.g, dt); if (ev.length) showEvents(ev);
  if (S.g.turn === 1 && !S.g.over) {
    botT += dt;
    if (botT > 1.8 + Math.random() * 1.4) { botT = 0; const r = DUEL.act(S.g, 1, DUEL.botMove(S.g, 1)); showEvents(r.ev); }
  } else botT = 0;
}

// онлайн
function connect(after) {
  try { S.ws && S.ws.close(); } catch (e) {}
  const ws = new WebSocket(window.SERVER_URL); S.ws = ws;
  ws.onopen = after;
  ws.onerror = () => { S.err = 'Нет связи с сервером дуэлей'; renderUI(); };
  ws.onclose = () => { if (S.screen === 'duel' && S.mode === 'online' && S.g && !S.g.over) banner('Связь с сервером потеряна', '#ff8a8a', 4); };
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.t === 'room') { S.code = d.code; S.you = d.you; if (d.you === 0) { S.screen = 'lobby'; renderUI(); } }
    else if (d.t === 'start') { S.heroes = fixHeroes(d.heroes); startDuelScreen(); banner(d.first === S.you ? 'Жребий: вы ходите первым!' : 'Жребий: первым ходит соперник', '#ffe08a', 2.2); }
    else if (d.t === 'state') {
      S.g = d.g; S.names = d.names;
      if (d.heroes) { const hz = fixHeroes(d.heroes); if (hz.join() !== S.heroes.join()) { S.heroes = hz; if (S.screen === 'duel') whenS3(() => S3.setFighters(hz)); } }
    }
    else if (d.t === 'ev') showEvents(d.ev);
    else if (d.t === 'said') { S.said[d.who] = { text: String(d.text).slice(0, 40), t: 2.8 }; if (d.who === S.you) S.listening = false; }
    else if (d.t === 'voice') {
      const a = audio(); if (!a) return;
      const dur = playVoice(a, MASTER, d.pcm);
      LIVE.muteUntil = performance.now() + dur * 1000 + 350;          // свой микрофон не ловит голос соперника из динамика
      S.talk[d.who] = dur + 0.2;
    }
    else if (d.t === 'notSpell') { if (myTurn()) banner(d.text ? `Не заклинание: «${String(d.text).slice(0, 30)}»` : 'Не расслышала — повторите', '#c9c9c9', 1.8); }
    else if (d.t === 'error') { S.err = d.msg; renderUI(); }
    else if (d.t === 'rematchWant') { S.rematchWant[d.who] = true; renderUI(); }
    else if (d.t === 'opponentLeft') { S.oppLeft = true; banner('Соперник отключился…', '#ff8a8a', 4); }
    else if (d.t === 'closed') { if (S.screen !== 'menu') { banner('Дуэль закрыта', '#ff8a8a', 3); setTimeout(toMenu, 1800); } }
  };
}

function startDuelScreen() {
  S.screen = 'duel'; S.overShown = false; S.rematchWant = [false, false]; S.oppLeft = false; S.castLock = -1;
  S.said = [null, null]; P.length = 0; FX.length = 0;
  UI.innerHTML = ''; UI.className = ''; S.talk = [0, 0]; S.listening = false;
  S.loading = true;
  whenS3(() => { S3.getState = () => S.g; S3.resetCam(); S3.setFighters(S.heroes.slice()).then(() => { S.loading = false; }).catch(e => { S.loading = false; console.log('3d load', e); }); });
  if (S.mode === 'online') { try { window.Voice && window.Voice.stop(); } catch (e) {} LIVE.start().then(okk => { if (!okk) banner('Разрешите микрофон для игры голосом', '#ff8a8a', 3); }); }
  else startVoice();
}
function startBot() {
  S.mode = 'bot'; S.you = 0; S.names = [S.name || heroInfo(S.hero).name, 'Бот-дуэлянт'];
  const others = HERO_IDS.filter(x => x !== S.hero); S.heroes = [S.hero, others[Math.floor(Math.random() * others.length)]];
  S.names[1] = heroInfo(S.heroes[1]).name + ' (бот)';
  S.g = DUEL.newGame(Math.random() < 0.5 ? 0 : 1); startDuelScreen();
  banner(S.g.turn === 0 ? 'Жребий: вы ходите первым!' : 'Жребий: первым ходит бот', '#ffe08a', 2.2);
}
function toMenu() {
  wasMine = null; try { window.Voice && window.Voice.stop(); } catch (e) {} LIVE.stop();
  if (S.ws && S.mode === 'online') { try { S.ws.send(JSON.stringify({ t: 'leave' })); S.ws.close(); } catch (e) {} }
  S.screen = 'menu'; S.mode = null; S.g = null; S.err = ''; renderUI();
  whenS3(() => { S3.resetCam(); S3.showMenuHero(S.hero); });
}
// старый сервер героев не присылает: тогда себе — свой, сопернику — любой другой
function fixHeroes(hz) {
  const out = [0, 1].map(i => HERO_IDS.includes(hz && hz[i]) ? hz[i] : '');
  if (!out[S.you]) out[S.you] = S.hero;
  if (!out[1 - S.you]) out[1 - S.you] = HERO_IDS.find(x => x !== out[S.you]);
  return out;
}

// ---------- HTML-меню ----------
function h(html) { UI.innerHTML = html; }
const GROUPS = [['Атака', ['diffindo', 'reducto', 'confringo', 'bombarda']], ['Проклятия', ['incendio', 'glacius', 'rictusempra', 'expelliarmus', 'stupefy']],
  ['Защита и хитрость', ['protego', 'protego_maxima', 'finite', 'accio']], ['Лечение и мана', ['episkey', 'vulnera', 'rest']]];
function iconHtml(id) { return id === 'rest' ? '<div style="width:64px;text-align:center;font-size:40px">💤</div>' : `<img src="art/icon_${id}.png" onerror="this.style.visibility='hidden'">`; }
function heroInfo(id) { return (window.S3 && S3.HEROES[id]) || { name: id, title: '', about: '', color: '#ffe08a' }; }
function heroPicker() {
  const cards = HERO_IDS.map(id => { const hi = heroInfo(id), src = PORTRAIT[id] ? PORTRAIT[id].url : '';
    return `<div class="hero${id === S.hero ? ' on' : ''}" data-h="${id}" style="--hc:${hi.color}">${src ? `<img src="${src}">` : '<div class="ph">✦</div>'}<span>${hi.name}</span></div>`; }).join('');
  const hi = heroInfo(S.hero);
  return `<div class="heroes">${cards}</div><div class="hname" style="color:${hi.color}">${hi.name} · <i>${hi.title}</i></div><div class="habout">${hi.about}</div>`;
}
function bindPicker() {
  document.querySelectorAll('.hero').forEach(el => el.onclick = () => {
    audio(); S.hero = el.dataset.h; localStorage.setItem('duel_hero', S.hero);
    whenS3(() => S3.showMenuHero(S.hero)); renderUI();
  });
}
function renderUI() {
  UI.className = S.screen === 'menu' ? 'side' : '';
  if (S.screen === 'menu') {
    h(`<div class="panel"><div class="title">ДУЭЛЬ МАГОВ</div>
      ${heroPicker()}
      <div class="row"><input id="nm" placeholder="Ваше имя" maxlength="16" value="${S.name.replace(/"/g, '')}"><button class="btn gold" id="bCreate">Создать дуэль</button></div>
      <div class="row"><input id="cd" placeholder="Код" inputmode="numeric" maxlength="4"><button class="btn" id="bJoin">Войти</button></div>
      <button class="btn" id="bBot">Тренировка с ботом</button>
      <div class="row"><button class="btn ghost" id="bBook">📖 Заклинания</button><button class="btn ghost" id="bSet">⚙ Настройки</button></div>
      <div class="err">${S.err}</div></div>`);
    bindPicker();
    const nm = document.getElementById('nm');
    nm.oninput = () => { S.name = nm.value.trim(); localStorage.setItem('duel_name', S.name); };
    document.getElementById('bCreate').onclick = () => { audio(); S.err = ''; S.mode = 'online'; connect(() => S.ws.send(JSON.stringify({ t: 'create', name: S.name || 'Маг', hero: S.hero }))); };
    document.getElementById('bJoin').onclick = () => {
      audio(); const code = document.getElementById('cd').value.trim();
      if (!/^\d{4}$/.test(code)) { S.err = 'Введите 4 цифры кода'; return renderUI(); }
      S.err = ''; S.mode = 'online'; connect(() => S.ws.send(JSON.stringify({ t: 'join', code, name: S.name || 'Маг', hero: S.hero })));
    };
    document.getElementById('bBot').onclick = () => { audio(); startBot(); };
    document.getElementById('bBook').onclick = () => { S.screen = 'book'; renderUI(); };
    document.getElementById('bSet').onclick = () => { S.screen = 'settings'; renderUI(); };
  } else if (S.screen === 'lobby') {
    h(`<div class="panel"><div class="sub">Скажите другу код дуэли</div><div class="code">${S.code}</div>
      <p class="sub">Друг открывает игру → вводит код → «Войти».<br>Ждём соперника…</p>
      <button class="btn ghost" id="bBack">Отмена</button></div>`);
    document.getElementById('bBack').onclick = toMenu;
  } else if (S.screen === 'book') {
    const R = DUEL.R;
    const rows = GROUPS.map(([gname, ids]) => `<h3 style="color:#ffe08a;margin:14px 0 4px">${gname}</h3>` + ids.map(id => { const s = SP[id];
      return `<div class="sp">${iconHtml(id)}<div><b style="color:${s.color}">${s.ru}</b> <span style="opacity:.7">${s.en}</span> · ${s.cost} маны${s.dmg ? ' · урон ' + s.dmg : ''}<small>${s.note}</small></div></div>`; }).join('')).join('');
    h(`<div class="panel book" style="max-height:92vh;overflow:auto"><div class="title" style="font-size:40px;text-align:center">Книга заклинаний</div>${rows}
      <div class="hint">Старт: 100 здоровья и 100 маны. В начале своего хода +${R.regen} маны, отдых даёт ещё +${R.restBonus}. На заклинание ${R.turnTime} секунд, одно за ход.
      Щит держится до вашего следующего хода и отражает проклятия (поджог, заморозку, щекотку, обезоруживание, оглушение).
      <b>Комбо «Раскол»:</b> огонь (Инсендио, Конфринго, Бомбарда) по замороженному — +${R.shatter} урона.
      Бой длится ${R.matchTime / 60} минуты, потом побеждает тот, у кого больше здоровья. Кто ходит первым, начинает с ${R.mp - R.secondBonus} маны.</div>
      <button class="btn gold" id="bBack">Понятно</button></div>`);
    document.getElementById('bBack').onclick = () => { S.screen = 'menu'; renderUI(); };
  } else if (S.screen === 'settings') {
    const lq = localStorage.getItem('duel_lowq') === '1';
    h(`<div class="panel"><div class="title" style="font-size:40px">Настройки</div>
      <button class="btn" id="bMic">Проверить микрофон</button><div class="sub" id="heard">${VOICE.listening ? 'Слушаю…' : ''}</div>
      <button class="btn ghost" id="bTts">Голос бота: ${S.tts ? 'включён' : 'выключен'}</button>
      <button class="btn ghost" id="bList">Список заклинаний в бою: ${S.list ? 'показан' : 'скрыт'}</button>
      <button class="btn ghost" id="bTest">Тестовые кнопки заклинаний: ${S.test ? 'включены' : 'выключены'}</button>
      <button class="btn ghost" id="bLow">Графика: ${lq ? 'экономная' : 'максимальная'}</button>
      <button class="btn gold" id="bBack">Готово</button></div>`);
    document.getElementById('bMic').onclick = () => { startVoice(); const el = document.getElementById('heard'); const iv = setInterval(() => { if (!document.getElementById('heard')) return clearInterval(iv); const m = matchSpell(VOICE.heard); el.textContent = VOICE.heard ? `«${VOICE.heard}» → ${m ? SP[m.id].ru : 'не заклинание'}` : (VOICE.listening ? 'Слушаю… скажите «Протего»' : 'Микрофон недоступен'); }, 300); };
    document.getElementById('bTts').onclick = () => { S.tts = !S.tts; localStorage.setItem('duel_tts', S.tts ? '1' : '0'); if (S.tts) speak('Экспеллиармус!', 1); renderUI(); };
    document.getElementById('bList').onclick = () => { S.list = !S.list; localStorage.setItem('duel_list', S.list ? '1' : '0'); renderUI(); };
    document.getElementById('bTest').onclick = () => { S.test = !S.test; localStorage.setItem('duel_test', S.test ? '1' : '0'); renderUI(); };
    document.getElementById('bLow').onclick = () => { localStorage.setItem('duel_lowq', lq ? '0' : '1'); whenS3(() => S3.setQuality(!lq)); renderUI(); };
    document.getElementById('bBack').onclick = () => { S.screen = 'menu'; renderUI(); };
  }
}

function showOver() {
  if (S.overShown || !S.g || !S.g.over) return; S.overShown = true;
  const w = S.g.over.winner, me = S.you;
  const title = w === -1 ? 'НИЧЬЯ' : (w === me ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ');
  (w === me ? SND.win : SND.lose)();
  if (w === me) for (let i = 0; i < 8; i++) setTimeout(() => burst2d(300 + Math.random() * 1320, 150 + Math.random() * 500, ['#ffd45a', '#c04bff', '#4fb8ff', '#ff5a1f'][i % 4], 90, 11, 1.6, 7), i * 220);
  const why = S.g.over.why === 'time' ? 'Время боя вышло — по здоровью' : '';
  setTimeout(() => {
    UI.className = 'low';
    h(`<div class="panel"><div class="title">${title}</div><p class="sub">${why}</p>
      <button class="btn gold" id="bRe">${S.mode === 'online' ? 'Реванш' : 'Ещё раз'}</button>
      <div class="sub" id="reInfo"></div><button class="btn ghost" id="bMenu">В меню</button></div>`);
    document.getElementById('bRe').onclick = () => {
      if (S.mode === 'bot') return startBot();
      S.ws && S.ws.send(JSON.stringify({ t: 'rematch' })); document.getElementById('reInfo').textContent = 'Ждём согласия соперника…';
    };
    document.getElementById('bMenu').onclick = toMenu;
  }, 1800);
}

// конец боя в 3D: проигравший падает, победитель празднует, камера облетает его
function finale(winner) {
  if (!X.on() || winner < 0) return;
  setTimeout(() => { S3.die(1 - winner); S3.shake(1); }, 700);
  setTimeout(() => S3.win(winner), 2100);
}

// ---------- ввод на холсте ----------
const BTN = {};
function toWorld(e) { const r = cv.getBoundingClientRect(), d = cv.width / r.width; return { x: ((e.clientX - r.left) * d - offX) / scale, y: ((e.clientY - r.top) * d - offY) / scale }; }
cv.addEventListener('pointerdown', e => {
  audio(); if (S.screen !== 'duel') return;
  const p = toWorld(e);
  for (const b of Object.values(BTN)) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b.on();
});

// ---------- рисование ----------
function rr(x, y, w, hh, r) { ctx.beginPath(); ctx.roundRect(x, y, w, hh, r); }
function icon(id, x, y, s, alpha = 1) {
  if (ok('icon_' + id)) { ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(IMG['icon_' + id], x, y, s, s); ctx.restore(); return; }
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = SP[id] ? SP[id].color : '#888'; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s / 2, 0, 7); ctx.fill();
  ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
}

let last = performance.now(), T = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; T += dt;
  requestAnimationFrame(frame);
  try { update(dt); draw(); } catch (e) { console.log('frame', e && e.message); }
}

// на Android микрофон работает только на своём ходу и не во время озвучки соперника
let wasMine = null;
function micByTurn() {
  if (!window.Voice || S.screen !== 'duel' || S.mode === 'online') return;
  const want = myTurn() && performance.now() > VOICE.muteUntil;
  if (want !== wasMine) { wasMine = want; try { want ? window.Voice.start() : window.Voice.stop(); } catch (e) {} }
}

// экранные точки магов: из 3D (CSS-пиксели) в координаты холста 1920×1080
function toCanvas(p) { const d = cv.width / innerWidth; return { x: (p.x * d - offX) / scale, y: (p.y * d - offY) / scale }; }
function updateAnchors() {
  if (!window.S3 || !S3.inDuel || !S3.inDuel()) return;
  for (const side of [0, 1]) {
    const a = S3.anchors(side); if (!a) continue;
    BODY[side] = toCanvas(a.body); WAND[side] = toCanvas(a.tip);
    const hd = toCanvas(a.head); HEAD[side] = { x: hd.x, y: Math.max(300, hd.y) };
  }
}

function update(dt) {
  updateAnchors();
  micByTurn();
  if (S.mode === 'online' && S.g && !S.g.over) { S.g.turnLeft = Math.max(0, S.g.turnLeft - dt); S.g.matchLeft = Math.max(0, S.g.matchLeft - dt); }
  botUpdate(dt);
  for (const i of [0, 1]) { S.talk[i] = Math.max(0, (S.talk[i] || 0) - dt); if (S.said[i]) { S.said[i].t -= dt; if (S.said[i].t <= 0) S.said[i] = null; } }
  S.whiteout = Math.max(0, S.whiteout - dt);
  if (S.banner) { S.banner.t += dt; if (S.banner.t > S.banner.max) S.banner = null; }
  if (VOICE.heardT > 0) VOICE.heardT -= dt;
  for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; q.x += q.vx; q.y += q.vy; q.vy += q.g; q.vx *= 0.98; q.life -= dt; if (q.life <= 0) P.splice(i, 1); }
  for (let i = FX.length - 1; i >= 0; i--) { const f = FX[i]; f.t += dt; if (f.t >= f.max) FX.splice(i, 1); }
  if (S.g && myTurn() && S.g.turnLeft <= 3 && Math.floor(S.g.turnLeft * 2) !== S._tk) { S._tk = Math.floor(S.g.turnLeft * 2); if (S._tk % 2 === 0) SND.tick(); }
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, offX, offY);
  if (S.screen !== 'duel' || !S.g) { drawParticles(); return; }
  if (S.loading) {
    ctx.fillStyle = 'rgba(8,4,20,.7)'; ctx.fillRect(-offX / scale, -offY / scale, cv.width / scale, cv.height / scale);
    ctx.fillStyle = '#ffe08a'; ctx.font = 'bold 56px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('Маги выходят на арену…', W / 2, H / 2);
    return;
  }
  const g = S.g;
  drawParticles();
  for (const f of FX) drawFx(f);
  for (const side of [0, 1]) drawBubble(side);
  if (S.whiteout > 0) { ctx.fillStyle = `rgba(255,235,245,${S.whiteout * 1.2})`; ctx.fillRect(-offX / scale, -offY / scale, cv.width / scale, cv.height / scale); }
  drawHUD(g);
}

function drawParticles() {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const q of P) { const a = Math.max(0, q.life / q.max); ctx.globalAlpha = a; ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x, q.y, q.size, 0, 7); ctx.fill(); }
  ctx.restore();
}

function drawBubble(side) {
  const x = Math.max(200, Math.min(W - 200, HEAD[side].x));
  if (S.talk[side] > 0) {                                   // голос звучит: волна над магом
    const y = Math.max(300, HEAD[side].y - 150);
    ctx.save(); ctx.fillStyle = side ? '#5dff9a' : '#ffb347';
    for (let i = 0; i < 9; i++) { const hh = 10 + Math.abs(Math.sin(T * 14 + i * 0.9)) * 40; rr(x - 90 + i * 20, y - hh / 2, 10, hh, 5); ctx.fill(); }
    ctx.font = '30px Georgia'; ctx.textAlign = 'center'; ctx.fillText(side === S.you ? '🎙' : '🔊', x - 130, y + 10); ctx.restore();
  }
  const s = S.said[side]; if (!s) return;
  const y = Math.max(330, HEAD[side].y - 70), a = Math.min(1, s.t * 2);
  ctx.save(); ctx.globalAlpha = a; ctx.font = (s.spell ? 'bold ' : 'italic ') + '34px Georgia, serif'; ctx.textAlign = 'center';
  const t = s.spell ? s.text : '«' + s.text + '»', tw = Math.min(560, ctx.measureText(t).width + 50);
  rr(x - tw / 2, y - 44, tw, 64, 30); ctx.fillStyle = 'rgba(255,250,235,.95)'; ctx.fill(); ctx.strokeStyle = side ? '#2f9a5a' : '#c9452a'; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 14, y + 20); ctx.lineTo(x + 14, y + 20); ctx.lineTo(x, y + 44); ctx.fillStyle = 'rgba(255,250,235,.95)'; ctx.fill();
  ctx.fillStyle = '#2a1a10'; ctx.fillText(t, x, y + 2, 520); ctx.restore();
}

function drawFx(f) {
  const k = f.t / f.max;
  ctx.save();
  if (f.type === 'title') {
    const a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    ctx.globalAlpha = Math.max(0, a); ctx.font = `bold ${84 + k * 26}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.shadowColor = f.color; ctx.shadowBlur = 36; ctx.fillStyle = '#fff'; ctx.fillText(f.text, 960, 520 - k * 40);
  } else if (f.type === 'text') {
    const x = Math.max(180, Math.min(W - 180, f.x));
    ctx.globalAlpha = 1 - k * k; ctx.font = `bold ${f.size}px Georgia, serif`; ctx.textAlign = 'center'; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.strokeText(f.text, x, f.y - k * 90); ctx.fillStyle = f.color; ctx.fillText(f.text, x, f.y - k * 90);
  }
  ctx.restore();
}

function bar(x, y, w, hh, v, max, c1, c2, flip) {
  rr(x, y, w, hh, hh / 2); ctx.fillStyle = 'rgba(10,6,20,.8)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke();
  const fw = Math.max(0, (w - 8) * Math.min(1, v / max));
  const gr = ctx.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
  rr(flip ? x + w - 4 - fw : x + 4, y + 4, fw, hh - 8, (hh - 8) / 2); ctx.fillStyle = gr; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText(`${Math.round(v)} / ${max}`, x + w / 2, y + hh / 2 + 9);
}

function chips(p) {
  const out = [];
  if (p.shield > 0) out.push([p.reflect ? 'protego_maxima' : 'protego', p.shield, '#9fe0ff']);
  if (p.burn > 0) out.push(['incendio', p.burn, '#ffae4a']);
  if (p.chill) out.push(['glacius', '', '#9fe6ff']);
  if (p.weak) out.push(['rictusempra', '', '#ff8fd1']);
  if (p.disarmed) out.push(['expelliarmus', '', '#ff6b6b']);
  if (p.stunned) out.push(['stupefy', '', '#e5a6ff']);
  return out;
}

function drawHUD(g) {
  for (const k in BTN) delete BTN[k];
  for (const side of [0, 1]) {
    const p = g.players[side], L = side === 0;
    const px = L ? 30 : W - 30 - 170, py = 18;
    const hid = S.heroes[side], hi = heroInfo(hid);
    ctx.save(); ctx.beginPath(); ctx.arc(px + 85, py + 85, 80, 0, 7); ctx.closePath();
    ctx.fillStyle = '#1a0e2a'; ctx.fill(); ctx.clip();
    if (PORTRAIT[hid]) { ctx.save(); if (!L) { ctx.translate(px * 2 + 170, 0); ctx.scale(-1, 1); } ctx.drawImage(PORTRAIT[hid].c, px - 5, py - 5, 180, 180); ctx.restore(); }
    ctx.restore();
    ctx.lineWidth = 6; ctx.strokeStyle = g.turn === side && !g.over ? '#ffe08a' : hi.color; ctx.beginPath(); ctx.arc(px + 85, py + 85, 82, 0, 7); ctx.stroke();
    const bx = L ? 220 : W - 220 - 560;
    ctx.fillStyle = '#ffeec8'; ctx.font = 'bold 34px Georgia, serif'; ctx.textAlign = L ? 'left' : 'right';
    ctx.fillText((S.names[side] || (L ? 'Игрок 1' : 'Игрок 2')) + (S.you === side ? '  (вы)' : ''), L ? bx + 8 : bx + 552, 52);
    bar(bx, 66, 560, 44, p.hp, 100, '#ff5a5a', '#9a1020', !L);
    bar(bx, 118, 560, 40, p.mp, 100, '#5ab8ff', '#1a3f9a', !L);
    let ix = L ? bx + 4 : bx + 556 - 54;
    for (const [id, num, col] of chips(p)) {
      icon(id, ix, 168, 54);
      if (num !== '') { ctx.font = 'bold 24px Georgia'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#000'; ctx.strokeText(num, ix + 44, 220); ctx.fillStyle = col; ctx.fillText(num, ix + 44, 220); }
      ix += L ? 62 : -62;
    }
  }
  const cx = W / 2;
  rr(cx - 120, 14, 240, 170, 26); ctx.fillStyle = 'rgba(20,10,36,.85)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ffeec8'; ctx.font = '28px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('Раунд ' + g.round, cx, 50);
  const tl = Math.ceil(g.turnLeft), frac = g.turnLeft / DUEL.R.turnTime;
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.beginPath(); ctx.arc(cx, 112, 48, 0, 7); ctx.stroke();
  ctx.strokeStyle = tl <= 3 ? '#ff5a5a' : '#ffe08a'; ctx.beginPath(); ctx.arc(cx, 112, 48, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
  ctx.fillStyle = tl <= 3 ? '#ff8a8a' : '#fff'; ctx.font = 'bold 56px Georgia, serif'; ctx.fillText(g.over ? '—' : tl, cx, 132);
  const ml = Math.ceil(g.matchLeft); ctx.font = '24px Georgia, serif'; ctx.fillStyle = '#d9c9a8';
  ctx.fillText(`${Math.floor(ml / 60)}:${String(ml % 60).padStart(2, '0')}`, cx, 214);
  if (!g.over) {
    const mine = myTurn();
    ctx.font = 'bold 34px Georgia, serif'; const t = mine ? 'Ваш ход — произнесите заклинание' : (S.mode === 'bot' ? 'Ходит бот…' : 'Ход соперника…');
    const tw = ctx.measureText(t).width + 60; rr(cx - tw / 2, 236, tw, 56, 28); ctx.fillStyle = mine ? 'rgba(120,70,10,.85)' : 'rgba(20,10,36,.75)'; ctx.fill();
    ctx.fillStyle = mine ? '#ffe08a' : '#cbbfe0'; ctx.fillText(t, cx, 275);
  }
  if (S.banner) {
    const b = S.banner, a = Math.min(1, b.t * 4, (b.max - b.t) * 3);
    ctx.save(); ctx.globalAlpha = Math.max(0, a); ctx.font = 'bold 50px Georgia, serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(b.text, cx, 380); ctx.fillStyle = b.color; ctx.shadowColor = b.color; ctx.shadowBlur = 20; ctx.fillText(b.text, cx, 380); ctx.restore();
  }
  // микрофон
  const mx = W - 140, my = H - 140;
  const micOn = S.mode === 'online' ? LIVE.on : VOICE.listening, micLvl = S.mode === 'online' ? LIVE.level : VOICE.level;
  const pulse = micOn ? 1 + micLvl * 0.35 + Math.sin(T * 4) * 0.04 : 1;
  ctx.save(); ctx.translate(mx, my); ctx.scale(pulse, pulse);
  const gr = ctx.createRadialGradient(0, 0, 10, 0, 0, 80); gr.addColorStop(0, myTurn() ? '#ffcf6a' : '#6a5a8a'); gr.addColorStop(1, myTurn() ? '#8a4f10' : '#2a1f40');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 78, 0, 7); ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = '#ffe08a'; ctx.stroke();
  ctx.fillStyle = '#fff'; rr(-16, -42, 32, 56, 16); ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 30, 0.1, Math.PI - 0.1); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 30); ctx.lineTo(0, 46); ctx.stroke(); ctx.restore();
  if (micOn) for (let i = 0; i < 5; i++) { const hh = 14 + Math.abs(Math.sin(T * 8 + i)) * 40 * (0.3 + micLvl); ctx.fillStyle = '#ffe08a'; rr(mx - 170 - i * 22, my - hh / 2, 10, hh, 5); ctx.fill(); }
  BTN.mic = { x: mx - 80, y: my - 80, w: 160, h: 160, on: () => { if (S.mode === 'online') LIVE.start(); else startVoice(); } };
  // меню и книга
  rr(30, H - 110, 80, 80, 40); ctx.fillStyle = 'rgba(20,10,36,.8)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ffe08a'; ctx.font = 'bold 44px Georgia'; ctx.textAlign = 'center'; ctx.fillText('≡', 70, H - 55);
  BTN.menu = { x: 30, y: H - 110, w: 80, h: 80, on: () => { if (confirm('Выйти из дуэли?')) toMenu(); } };
  rr(130, H - 110, 80, 80, 40); ctx.fillStyle = S.list ? 'rgba(120,70,10,.9)' : 'rgba(20,10,36,.8)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.stroke();
  ctx.font = '40px Georgia'; ctx.fillText('📖', 170, H - 55);
  BTN.book = { x: 130, y: H - 110, w: 80, h: 80, on: () => { S.list = !S.list; localStorage.setItem('duel_list', S.list ? '1' : '0'); } };
  if (S.test && !g.over) drawTestButtons(g); else if (S.list) drawSpellList(g);
}

// шпаргалка (по кнопке 📖): свои заклинания с ценой (с учётом заморозки) и перезарядкой — 2 колонки внизу по центру
function drawSpellList(g) {
  const me = g.players[S.you], ids = Object.keys(SP), rows = 8, colW = 390, rowH = 30, x0 = W / 2 - colW, y0 = 820;
  rr(x0 - 14, y0 - 12, colW * 2 + 28, rows * rowH + 20, 18); ctx.fillStyle = 'rgba(14,8,26,.8)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 2; ctx.stroke();
  ids.forEach((id, i) => {
    const s = SP[id], c = DUEL.cost(me, id), cd = DUEL.cooldown(me, id), avail = cd === 0 && me.mp >= c;
    const x = x0 + Math.floor(i / rows) * colW, y = y0 + (i % rows) * rowH;
    if (id === 'rest') { ctx.font = '20px Georgia'; ctx.textAlign = 'center'; ctx.fillText('💤', x + 13, y + 22); } else icon(id, x, y + 1, 26, avail ? 1 : 0.35);
    ctx.textAlign = 'left'; ctx.font = (avail ? 'bold ' : '') + '21px Georgia'; ctx.fillStyle = avail ? s.color : '#777'; ctx.fillText(s.ru, x + 34, y + 21);
    ctx.textAlign = 'right'; ctx.font = '19px Georgia';
    if (cd > 0) { ctx.fillStyle = '#ff9a9a'; ctx.fillText('⏳ ' + cd, x + colW - 22, y + 21); }
    else { ctx.fillStyle = c > s.cost ? '#9fe6ff' : (avail ? '#9ec9ff' : '#666'); ctx.fillText(c ? c + ' MP' : '+' + DUEL.R.restBonus + ' MP', x + colW - 22, y + 21); }
  });
}

function drawTestButtons(g) {
  const ids = Object.keys(SP), perRow = 8, bw = 200, bh = 58, gap = 10, total = perRow * (bw + gap) - gap, me = g.players[S.you];
  ids.forEach((id, i) => {
    const s = SP[id], x = W / 2 - total / 2 + (i % perRow) * (bw + gap), y = H - 150 + Math.floor(i / perRow) * (bh + gap);
    const avail = DUEL.cooldown(me, id) === 0 && me.mp >= DUEL.cost(me, id);
    rr(x, y, bw, bh, 14); ctx.fillStyle = avail ? 'rgba(20,10,36,.9)' : 'rgba(20,10,36,.45)'; ctx.fill(); ctx.strokeStyle = s.color; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = avail ? s.color : '#777'; ctx.font = 'bold 21px Georgia'; ctx.textAlign = 'center'; ctx.fillText(s.ru, x + bw / 2, y + 26, bw - 12);
    ctx.fillStyle = '#9ec9ff'; ctx.font = '18px Georgia'; ctx.fillText(DUEL.cost(me, id) + ' MP', x + bw / 2, y + 48);
    BTN['t_' + id] = { x, y, w: bw, h: bh, on: () => castLocal(id) };
  });
}

// ---------- запуск ----------
renderUI();
requestAnimationFrame(frame);
whenS3(() => {
  if (localStorage.getItem('duel_lowq') === '1') S3.setQuality(false);
  if (S.screen === 'menu') S3.showMenuHero(S.hero);
  (async () => {
    for (const id of HERO_IDS) {
      try { const c = await S3.portrait(id, 192); PORTRAIT[id] = { c, url: c.toDataURL('image/jpeg', 0.85) }; } catch (e) { console.log('portrait', id, e); }
    }
    if (S.screen === 'menu') renderUI();
  })();
});
