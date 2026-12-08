'use strict';
// «Дуэль магов» v0.2 — клиент. Холст 1920×1080: арена, маги, эффекты, HUD. Меню — HTML поверх (#ui).
// Режимы: онлайн (сервер считает всё) и тренировка с ботом (те же правила локально).
// Соперник слышен: его заклинания произносит синтезатор речи, а сказанное им в микрофон видно над его магом.

const W = 1920, H = 1080;
const cv = document.getElementById('c'), ctx = cv.getContext('2d'), UI = document.getElementById('ui');
let scale = 1, offX = 0, offY = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
  scale = Math.min(cv.width / W, cv.height / H);
  offX = (cv.width - W * scale) / 2; offY = (cv.height - H * scale) / 2;
}
addEventListener('resize', resize); resize();

const SP = DUEL.SPELLS;
const IMG = {};
const ART = ['arena_bg', 'red_idle', 'red_cast', 'red_hurt', 'green_idle', 'green_cast', 'green_hurt', 'red_portrait', 'green_portrait']
  .concat(Object.keys(SP).filter(k => k !== 'rest').map(k => 'icon_' + k));
for (const n of ART) { const im = new Image(); im.src = 'art/' + n + '.png'; IMG[n] = im; }
const ok = n => IMG[n] && IMG[n].complete && IMG[n].naturalWidth > 0;

// ---------- состояние клиента ----------
const S = {
  screen: 'menu', mode: null,
  you: 0, names: ['Маг', 'Соперник'], g: null,
  ws: null, code: '', err: '',
  pose: [{ k: 'idle', t: 0 }, { k: 'idle', t: 0 }], flash: [0, 0], anim: null,
  shake: 0, banner: null, castLock: -1,
  test: localStorage.getItem('duel_test') === '1',
  tts: localStorage.getItem('duel_tts') !== '0',
  list: localStorage.getItem('duel_list') === '1',
  name: localStorage.getItem('duel_name') || '',
  overShown: false, rematchWant: [false, false], oppLeft: false,
  said: [null, null], whiteout: 0, talk: [0, 0], listening: false,
};
const P = [], FX = [];
const WAND = [{ x: 640, y: 560 }, { x: 1280, y: 560 }];
const BODY = [{ x: 380, y: 640 }, { x: 1540, y: 640 }];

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

// ---------- частицы ----------
function burst(x, y, color, n = 40, sp = 7, life = 0.9, size = 5, up = 0, g = 0.12) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = sp * (0.3 + Math.random());
    P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life: life * (0.6 + Math.random() * 0.6), max: life, color, size: size * (0.5 + Math.random()), g }); }
}
function shards(x, y, color, n, sp) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = sp * (0.4 + Math.random());
    P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, life: 1.1, max: 1.1, color, size: 8 + Math.random() * 10, g: 0.35, shard: Math.random() * 6.28, spin: (Math.random() - .5) * 0.4 }); }
}
function floatText(x, y, text, color, size = 64) { FX.push({ type: 'text', x, y, text, color, size, t: 0, max: 1.5 }); }

// ---------- события боя ----------
const ST_RU = { burn: 'Горение', chill: 'Заморозка', weak: 'Щекотка', disarmed: 'Обезоружен' };
function showEvents(evs) {
  for (const e of evs) {
    if (e.e === 'cast') castFx(e);
    else if (e.e === 'fizzle') {
      if (e.who === S.you) S.castLock = -1;
      burst(WAND[e.who].x, WAND[e.who].y, '#9a9a9a', 30, 3, 0.9, 6, 1, -0.02); SND.fizzle();
      if (e.who === S.you) banner(`${SP[e.spell].ru}: нужно ${e.need} маны, есть ${e.have}`, '#c9c9c9', 2.2);
    } else if (e.e === 'cooldown') {
      if (e.who === S.you) { S.castLock = -1; banner(`${SP[e.spell].ru} перезаряжается: ещё ${e.left} ход${e.left === 1 ? '' : 'а'}`, '#c9c9c9', 2.2); SND.fizzle(); }
    } else if (e.e === 'burn') {
      const b = BODY[e.who]; SND.burnTick(); burst(b.x, b.y + 120, '#ff8a2a', 60, 6, 1, 8, 4, -0.05);
      floatText(b.x, b.y - 260, '−' + e.dmg + ' 🔥', '#ffae4a', 58); S.flash[e.who] = 0.4; setPose(e.who, 'hurt', 0.4);
    } else if (e.e === 'noregen') { if (e.who === S.you) banner('Обезоружен — мана в этот ход не пришла', '#ff8a8a', 2); floatText(BODY[e.who].x, 360, 'Без маны', '#ff8a8a', 44); }
    else if (e.e === 'skip') { banner((e.who === S.you ? 'Вы оглушены' : 'Соперник оглушён') + ' — пропуск хода', '#c04bff', 2.2); }
    else if (e.e === 'timeout') { banner('Время вышло! Ход переходит', '#ffb0b0', 1.8); }
    else if (e.e === 'turn') { S.castLock = -1; if (S.g && !S.g.over) SND.turn(); }
    else if (e.e === 'over') setTimeout(showOver, 1500);
  }
}
function banner(text, color, sec = 2) { S.banner = { text, color, t: 0, max: sec }; }

function castFx(e) {
  const sp = SP[e.spell], a = e.who, b = 1 - a, id = e.spell;
  if (a !== S.you && S.mode !== 'online') speak(sp.ru + '!', a);
  if (S.mode !== 'online') S.said[a] = { text: sp.ru + '!', t: 2.2, spell: true };
  setPose(a, 'cast', 0.8); updateAnchors();
  FX.push({ type: 'title', text: sp.en, color: sp.color, t: 0, max: 1.4 });
  burst(WAND[a].x, WAND[a].y, sp.color, 34, 6, 0.6, 5, 0, 0);
  (SND.launch[id] || SND.launch.reducto)();
  if (e.tax > 0) floatText(WAND[a].x, WAND[a].y - 80, '❄ +' + e.tax + ' маны', '#9fe6ff', 38);
  if (e.weakened) floatText(WAND[a].x, WAND[a].y - 130, 'Хи-хи… слабее', '#ff9fd8', 38);
  const A = BODY[a];
  switch (sp.kind) {
    case 'shield':
      FX.push({ type: 'dome', side: a, gold: id === 'protego_maxima', t: 0, max: 0.7 });
      burst(A.x, A.y, id === 'protego_maxima' ? '#ffe27a' : '#8fd6ff', 90, 9, 1, 5, 0, 0); return;
    case 'heal':
      FX.push({ type: 'helix', side: a, t: 0, max: 1.6, color: sp.color, big: id === 'vulnera' });
      floatText(A.x, A.y - 300, e.heal > 0 ? '+' + e.heal + ' ❤' : 'Здоровье полное', '#9dff8a', e.heal > 0 ? 66 : 44);
      if (e.cleansed.length) floatText(A.x, A.y - 380, 'Горение погашено', '#c6ff5a', 40); return;
    case 'rest':
      for (let i = 0; i < 70; i++) P.push({ x: A.x + (Math.random() - .5) * 220, y: 1000, vx: (Math.random() - .5), vy: -3 - Math.random() * 4, life: 1.6, max: 1.6, color: Math.random() < .5 ? '#6dffb0' : '#4fb8ff', size: 5, g: 0 });
      floatText(A.x, 380, e.gain > 0 ? '+' + e.gain + ' MP' : 'Мана уже полная', '#6dd0ff', e.gain > 0 ? 64 : 46); return;
  }
  if (id === 'finite') {
    FX.push({ type: 'ring', x: A.x, y: A.y - 40, color: '#ffffff', t: 0, max: 0.9, r: 900, w: 30 });
    burst(A.x, A.y, '#ffffff', 80, 10, 1, 4, 0, 0);
    if (e.cleansed.length) floatText(A.x, A.y - 300, 'Снято: ' + e.cleansed.map(k => ST_RU[k]).join(', '), '#ffffff', 40);
    if (e.broke) setTimeout(() => { FX.push({ type: 'shatter', side: b, t: 0, max: 0.9 }); SND.shatter(); shards(BODY[b].x, BODY[b].y - 40, '#bfefff', 30, 9); floatText(BODY[b].x, BODY[b].y - 300, 'Щит разрушен', '#bfefff', 46); }, 350);
    return;
  }
  if (id === 'accio') { FX.push({ type: 'pull', from: a, to: b, t: 0, max: 1.1, ev: e }); return; }
  const speed = { diffindo: 0.28, reducto: 0.45, confringo: 0.65, bombarda: 0.95, incendio: 0.6, glacius: 0.4, rictusempra: 0.5, expelliarmus: 0.25, stupefy: 0.25 }[id] || 0.45;
  FX.push({ type: 'bolt', spell: id, from: a, to: b, t: 0, max: speed, ev: e });
}

function impact(f) {
  const e = f.ev, id = e.spell, sp = SP[id], b = f.to, a = f.from, x = BODY[b].x, y = BODY[b].y - 60;
  if (e.broke) {
    SND.shatter(); FX.push({ type: 'shatter', side: b, t: 0, max: 0.9 }); shards(x, y, '#bfefff', 36, 11);
    floatText(x, y - 240, 'Щит разбит!', '#bfefff', 56); FX.push({ type: 'wandfly', side: a, t: 0, max: 0 }); return;
  }
  if (e.blocked) {
    SND.block(); burst(x + (b ? -110 : 110), y, '#9fe0ff', 80, 11, 1, 6); FX.push({ type: 'shatter', side: b, t: 0, max: 0.8 });
    floatText(x, y - 240, e.dmg > 0 ? `Щит! −${e.dmg}` : `Щит поглотил ${e.absorbed}`, '#9fe0ff', 54);
    if (e.reflected > 0) setTimeout(() => {
      SND.reflect(); FX.push({ type: 'bolt', spell: 'reflect', from: b, to: a, t: 0, max: 0.35, ev: { reflectHit: e.reflected } });
    }, 250);
  }
  const k = Math.min(1.6, e.dmg / 35);
  if (e.dmg > 0) {
    (SND.hit[id] || SND.hit.reducto)();
    S.shake = Math.max(S.shake, 8 + k * 26); setPose(b, 'hurt', 0.65); S.flash[b] = 0.5;
    floatText(x, y - 220, '−' + e.dmg + (e.shatter ? ' РАСКОЛ!' : ''), e.shatter ? '#9fe6ff' : '#ff6b6b', 70 + k * 36);
  } else if (!e.blocked) (SND.hit[id] || (() => {}))();
  switch (id) {
    case 'diffindo': burst(x, y, '#ff3b4f', 50, 8, 0.8, 5); FX.push({ type: 'slash', x, y, t: 0, max: 0.6 }); break;
    case 'reducto': burst(x, y, '#ffd24a', 110, 12, 1.1, 7, 1); FX.push({ type: 'star', x, y, t: 0, max: 0.55 }); break;
    case 'confringo': burst(x, y, '#ffb347', 150, 14, 1.3, 9, 2); burst(x, y, '#ff3d1f', 90, 10, 1.1, 7, 3); FX.push({ type: 'ring', x, y, color: '#ffb347', t: 0, max: 0.6, r: 360, w: 24 }); break;
    case 'bombarda':
      S.whiteout = 0.5; burst(x, y, '#ff2a6a', 200, 18, 1.6, 10, 2); burst(x, y, '#ffd0e0', 120, 14, 1.2, 6, 3); shards(x, y + 120, '#7a6a80', 40, 14);
      FX.push({ type: 'ring', x, y, color: '#ff4f8a', t: 0, max: 0.8, r: 700, w: 40 }); FX.push({ type: 'ring', x, y, color: '#ffffff', t: 0, max: 0.5, r: 420, w: 20 }); break;
    case 'incendio': burst(x, y, '#ff8a2a', 120, 10, 1.2, 8, 3, -0.05); break;
    case 'glacius': shards(x, y, '#bff3ff', 30, 10); burst(x, y, '#e8fbff', 70, 9, 1, 4); FX.push({ type: 'frost', side: b, t: 0, max: 0.8 }); break;
    case 'rictusempra': for (let i = 0; i < 70; i++) P.push({ x, y, vx: (Math.random() - .5) * 12, vy: (Math.random() - .5) * 12, life: 1.3, max: 1.3, color: Math.random() < .5 ? '#ff8fd1' : '#ffe86a', size: 5, g: -0.04 }); break;
    case 'expelliarmus': burst(x, y, '#ff2b2b', 70, 10, 0.9, 6); if (e.effects.includes('disarm')) FX.push({ type: 'wandfly', side: b, t: 0, max: 1.3 }); break;
    case 'stupefy': burst(x, y - 120, '#e5a6ff', 80, 8, 1, 5); FX.push({ type: 'ring', x, y, color: '#c04bff', t: 0, max: 0.5, r: 300, w: 16 }); break;
  }
  const lab = { burn: ['Подожжён!', '#ff9a3a'], chill: ['Заморожен!', '#9fe6ff'], weak: ['Ха-ха-ха!', '#ff8fd1'], disarm: ['Обезоружен!', '#ff6b6b'], stun: ['Оглушён!', '#e5a6ff'] };
  e.effects.forEach((ef, i) => setTimeout(() => floatText(x, y - 330 - i * 60, lab[ef][0], lab[ef][1], 54), 150 + i * 200));
}

function reflectHit(f) {
  const x = BODY[f.to].x, y = BODY[f.to].y - 60;
  SND.hit.reducto(); burst(x, y, '#ffe27a', 90, 11, 1, 6); setPose(f.to, 'hurt', 0.5); S.flash[f.to] = 0.4;
  floatText(x, y - 220, '−' + f.ev.reflectHit + ' отражено', '#ffe27a', 56); S.shake = Math.max(S.shake, 12);
}

function pullDone(f) {
  const e = f.ev; SND.hit.accio();
  if (e.stolen > 0) { floatText(BODY[f.to].x, 380, '−' + e.stolen + ' MP', '#6dd0ff', 54); floatText(BODY[f.from].x, 380, '+' + e.stolen + ' MP', '#5dff9a', 60); }
  else floatText(BODY[f.to].x, 380, 'Маны нет', '#9ad', 44);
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
    else if (d.t === 'start') { startDuelScreen(); banner(d.first === S.you ? 'Жребий: вы ходите первым!' : 'Жребий: первым ходит соперник', '#ffe08a', 2.2); }
    else if (d.t === 'state') { S.g = d.g; S.names = d.names; }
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
  S.pose = [{ k: 'idle', t: 0 }, { k: 'idle', t: 0 }]; S.flash = [0, 0]; S.anim = [newAnim(), newAnim()]; S.said = [null, null]; P.length = 0; FX.length = 0;
  UI.innerHTML = ''; S.talk = [0, 0]; S.listening = false;
  if (S.mode === 'online') { try { window.Voice && window.Voice.stop(); } catch (e) {} LIVE.start().then(okk => { if (!okk) banner('Разрешите микрофон для игры голосом', '#ff8a8a', 3); }); }
  else startVoice();
}
function startBot() {
  S.mode = 'bot'; S.you = 0; S.names = [S.name || 'Вы', 'Бот-дуэлянт'];
  S.g = DUEL.newGame(Math.random() < 0.5 ? 0 : 1); startDuelScreen();
  banner(S.g.turn === 0 ? 'Жребий: вы ходите первым!' : 'Жребий: первым ходит бот', '#ffe08a', 2.2);
}
function toMenu() {
  wasMine = null; try { window.Voice && window.Voice.stop(); } catch (e) {} LIVE.stop();
  if (S.ws && S.mode === 'online') { try { S.ws.send(JSON.stringify({ t: 'leave' })); S.ws.close(); } catch (e) {} }
  S.screen = 'menu'; S.mode = null; S.g = null; S.err = ''; renderUI();
}

// ---------- HTML-меню ----------
function h(html) { UI.innerHTML = html; }
const GROUPS = [['Атака', ['diffindo', 'reducto', 'confringo', 'bombarda']], ['Проклятия', ['incendio', 'glacius', 'rictusempra', 'expelliarmus', 'stupefy']],
  ['Защита и хитрость', ['protego', 'protego_maxima', 'finite', 'accio']], ['Лечение и мана', ['episkey', 'vulnera', 'rest']]];
function iconHtml(id) { return id === 'rest' ? '<div style="width:64px;text-align:center;font-size:40px">💤</div>' : `<img src="art/icon_${id}.png" onerror="this.style.visibility='hidden'">`; }
function renderUI() {
  if (S.screen === 'menu') {
    h(`<div class="panel"><div class="title">ДУЭЛЬ МАГОВ</div><p class="sub">16 заклинаний. Колдуйте голосом. Побеждает самый хитрый.</p>
      <input id="nm" placeholder="Ваше имя" maxlength="16" value="${S.name.replace(/"/g, '')}">
      <button class="btn gold" id="bCreate">Создать дуэль</button>
      <div class="row"><input id="cd" placeholder="Код" inputmode="numeric" maxlength="4"><button class="btn" id="bJoin">Войти</button></div>
      <button class="btn" id="bBot">Тренировка с ботом</button>
      <div class="row"><button class="btn ghost" id="bBook">Книга заклинаний</button><button class="btn ghost" id="bSet">Настройки</button></div>
      <div class="err">${S.err}</div></div>`);
    const nm = document.getElementById('nm');
    nm.oninput = () => { S.name = nm.value.trim(); localStorage.setItem('duel_name', S.name); };
    document.getElementById('bCreate').onclick = () => { audio(); S.err = ''; S.mode = 'online'; connect(() => S.ws.send(JSON.stringify({ t: 'create', name: S.name || 'Маг' }))); };
    document.getElementById('bJoin').onclick = () => {
      audio(); const code = document.getElementById('cd').value.trim();
      if (!/^\d{4}$/.test(code)) { S.err = 'Введите 4 цифры кода'; return renderUI(); }
      S.err = ''; S.mode = 'online'; connect(() => S.ws.send(JSON.stringify({ t: 'join', code, name: S.name || 'Маг' })));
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
    h(`<div class="panel"><div class="title" style="font-size:40px">Настройки</div>
      <button class="btn" id="bMic">Проверить микрофон</button><div class="sub" id="heard">${VOICE.listening ? 'Слушаю…' : ''}</div>
      <button class="btn ghost" id="bTts">Голос соперника: ${S.tts ? 'включён' : 'выключен'}</button>
      <button class="btn ghost" id="bList">Список заклинаний в бою: ${S.list ? 'показан' : 'скрыт'}</button>
      <button class="btn ghost" id="bTest">Тестовые кнопки заклинаний: ${S.test ? 'включены' : 'выключены'}</button>
      <button class="btn gold" id="bBack">Готово</button></div>`);
    document.getElementById('bMic').onclick = () => { startVoice(); const el = document.getElementById('heard'); const iv = setInterval(() => { if (!document.getElementById('heard')) return clearInterval(iv); const m = matchSpell(VOICE.heard); el.textContent = VOICE.heard ? `«${VOICE.heard}» → ${m ? SP[m.id].ru : 'не заклинание'}` : (VOICE.listening ? 'Слушаю… скажите «Протего»' : 'Микрофон недоступен'); }, 300); };
    document.getElementById('bTts').onclick = () => { S.tts = !S.tts; localStorage.setItem('duel_tts', S.tts ? '1' : '0'); if (S.tts) speak('Экспеллиармус!', 1); renderUI(); };
    document.getElementById('bList').onclick = () => { S.list = !S.list; localStorage.setItem('duel_list', S.list ? '1' : '0'); renderUI(); };
    document.getElementById('bTest').onclick = () => { S.test = !S.test; localStorage.setItem('duel_test', S.test ? '1' : '0'); renderUI(); };
    document.getElementById('bBack').onclick = () => { S.screen = 'menu'; renderUI(); };
  }
}

function showOver() {
  if (S.overShown || !S.g || !S.g.over) return; S.overShown = true;
  const w = S.g.over.winner, me = S.you;
  const title = w === -1 ? 'НИЧЬЯ' : (w === me ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ');
  (w === me ? SND.win : SND.lose)();
  if (w === me) for (let i = 0; i < 8; i++) setTimeout(() => burst(300 + Math.random() * 1320, 150 + Math.random() * 500, ['#ffd45a', '#c04bff', '#4fb8ff', '#ff5a1f'][i % 4], 90, 11, 1.6, 7), i * 220);
  const why = S.g.over.why === 'time' ? 'Время боя вышло — по здоровью' : '';
  setTimeout(() => {
    h(`<div class="panel"><div class="title">${title}</div><p class="sub">${why}</p>
      <button class="btn gold" id="bRe">${S.mode === 'online' ? 'Реванш' : 'Ещё раз'}</button>
      <div class="sub" id="reInfo"></div><button class="btn ghost" id="bMenu">В меню</button></div>`);
    document.getElementById('bRe').onclick = () => {
      if (S.mode === 'bot') return startBot();
      S.ws && S.ws.send(JSON.stringify({ t: 'rematch' })); document.getElementById('reInfo').textContent = 'Ждём согласия соперника…';
    };
    document.getElementById('bMenu').onclick = toMenu;
  }, 900);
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
function drawFit(name, x, y, w, hh, alpha = 1) {
  if (!ok(name)) return;
  const im = IMG[name], k = Math.min(w / im.width, hh / im.height), dw = im.width * k, dh = im.height * k;
  ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(im, x + (w - dw) / 2, y + hh - dh, dw, dh); ctx.restore();
}
function icon(id, x, y, s, alpha = 1) {
  if (ok('icon_' + id)) { ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(IMG['icon_' + id], x, y, s, s); ctx.restore(); return; }
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = SP[id] ? SP[id].color : '#888'; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s / 2, 0, 7); ctx.fill();
  ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
}
// силуэт спрайта, залитый цветом (для заморозки, вспышки урона, горения)
const tintCv = document.createElement('canvas'), tctx = tintCv.getContext('2d');
function tinted(img, w, hh, color, alpha) {
  tintCv.width = Math.ceil(w); tintCv.height = Math.ceil(hh);
  tctx.globalCompositeOperation = 'source-over'; tctx.clearRect(0, 0, w, hh); tctx.drawImage(img, 0, 0, w, hh);
  tctx.globalCompositeOperation = 'source-atop'; tctx.globalAlpha = alpha; tctx.fillStyle = color; tctx.fillRect(0, 0, w, hh); tctx.globalAlpha = 1;
  return tintCv;
}

let last = performance.now(), T = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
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

function update(dt) {
  updateAnchors();
  micByTurn();
  if (S.mode === 'online' && S.g && !S.g.over) { S.g.turnLeft = Math.max(0, S.g.turnLeft - dt); S.g.matchLeft = Math.max(0, S.g.matchLeft - dt); }
  botUpdate(dt);
  S.pose.forEach((p, i) => { if (p.t > 0) { p.t -= dt; if (p.t <= 0) setPose(i, 'idle', 0); } });
  if (S.anim) for (const a of S.anim) { a.fade = Math.max(0, a.fade - dt * 5); a.lunge = Math.max(0, a.lunge - dt / 0.75); a.recoil = Math.max(0, a.recoil - dt / 0.55); }
  for (const i of [0, 1]) { S.flash[i] = Math.max(0, S.flash[i] - dt); S.talk[i] = Math.max(0, (S.talk[i] || 0) - dt); if (S.said[i]) { S.said[i].t -= dt; if (S.said[i].t <= 0) S.said[i] = null; } }
  S.shake = Math.max(0, S.shake - dt * 60); S.whiteout = Math.max(0, S.whiteout - dt);
  if (S.banner) { S.banner.t += dt; if (S.banner.t > S.banner.max) S.banner = null; }
  if (VOICE.heardT > 0) VOICE.heardT -= dt;
  // постоянные эффекты состояний
  if (S.g && S.screen === 'duel') for (const side of [0, 1]) {
    const p = S.g.players[side], b = BODY[side];
    if (p.burn > 0 && Math.random() < 0.7) P.push({ x: b.x + (Math.random() - .5) * 170, y: b.y + 160 + Math.random() * 180, vx: (Math.random() - .5), vy: -2 - Math.random() * 2.5, life: 0.8, max: 0.8, color: Math.random() < .5 ? '#ffb347' : '#ff4a1a', size: 6 + Math.random() * 8, g: -0.03, fire: 1 });
    if (p.chill && Math.random() < 0.3) P.push({ x: b.x + (Math.random() - .5) * 220, y: b.y - 200 + Math.random() * 400, vx: 0, vy: 0.6, life: 1.2, max: 1.2, color: '#e8fbff', size: 3, g: 0 });
    if (p.weak && Math.random() < 0.35) { const a = T * 4 + Math.random(); P.push({ x: b.x + Math.cos(a) * 140, y: b.y - 280 + Math.sin(a) * 40, vx: 0, vy: -0.5, life: 0.9, max: 0.9, color: Math.random() < .5 ? '#ff8fd1' : '#ffe86a', size: 4, g: 0 }); }
  }
  for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; q.x += q.vx; q.y += q.vy; q.vy += q.g; q.vx *= 0.98; q.life -= dt; if (q.spin) q.shard += q.spin; if (q.life <= 0) P.splice(i, 1); }
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.t += dt;
    if (f.type === 'bolt') stepBolt(f);
    if (f.type === 'pull') stepPull(f);
    if (f.t >= f.max) { FX.splice(i, 1); if (f.type === 'bolt') { if (f.spell === 'reflect') reflectHit(f); else impact(f); } if (f.type === 'pull') pullDone(f); }
  }
  if (S.g && myTurn() && S.g.turnLeft <= 3 && Math.floor(S.g.turnLeft * 2) !== S._tk) { S._tk = Math.floor(S.g.turnLeft * 2); if (S._tk % 2 === 0) SND.tick(); }
}

function boltPos(f, k) {
  const a = WAND[f.from], b = BODY[f.to];
  const arc = { confringo: 120, bombarda: 200, rictusempra: 160, glacius: 30 }[f.spell] ?? 40;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - 60 - a.y) * k - Math.sin(k * Math.PI) * arc };
}
function stepBolt(f) {
  const k = Math.min(1, f.t / f.max), p = boltPos(f, k); f.x = p.x; f.y = p.y;
  const c = f.spell === 'reflect' ? '#ffe27a' : SP[f.spell].color;
  const trail = { confringo: [6, 10], bombarda: [9, 14], incendio: [0, 0], glacius: [3, 4], rictusempra: [4, 5] }[f.spell] || [3, 5];
  for (let j = 0; j < trail[0]; j++) P.push({ x: p.x, y: p.y, vx: (Math.random() - .5) * 2, vy: (Math.random() - .5) * 2 - (f.spell === 'confringo' ? 1 : 0), life: 0.5, max: 0.5, color: j % 2 ? c : '#fff3c0', size: trail[1], g: 0 });
  if (f.spell === 'incendio') {
    const a = WAND[f.from];
    for (let j = 0; j < 10; j++) { const kk = Math.random() * k; const q = boltPos(f, kk);
      P.push({ x: q.x + (Math.random() - .5) * 30, y: q.y + (Math.random() - .5) * 30, vx: (f.to ? 1 : -1) * 2, vy: -1.5 - Math.random() * 2, life: 0.45, max: 0.45, color: Math.random() < .5 ? '#ffb347' : '#ff4a1a', size: 8 + Math.random() * 10, g: -0.04, fire: 1 }); }
  }
  if (f.spell === 'rictusempra' && Math.random() < 0.6) P.push({ x: p.x, y: p.y, vx: (Math.random() - .5) * 4, vy: (Math.random() - .5) * 4, life: 0.8, max: 0.8, color: '#ffe86a', size: 4, g: 0, star: 1 });
}
function stepPull(f) {
  const k = f.t / f.max, a = BODY[f.from], b = BODY[f.to];
  if (k > 0.25) for (let j = 0; j < 3; j++) { const kk = Math.min(1, (k - 0.25) / 0.75 + Math.random() * 0.1);
    P.push({ x: b.x + (a.x - b.x) * kk + (Math.random() - .5) * 40, y: b.y - 120 + (a.y - b.y) * kk - Math.sin(kk * Math.PI) * 120, vx: 0, vy: 0, life: 0.35, max: 0.35, color: Math.random() < .5 ? '#4fb8ff' : '#5dff9a', size: 9, g: 0 }); }
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  const sx = (Math.random() - .5) * S.shake, sy = (Math.random() - .5) * S.shake;
  ctx.setTransform(scale, 0, 0, scale, offX + sx * scale, offY + sy * scale);
  if (ok('arena_bg')) ctx.drawImage(IMG.arena_bg, 0, 0, W, H); else { ctx.fillStyle = '#2a1840'; ctx.fillRect(0, 0, W, H); }
  drawArenaLife();
  if (S.screen !== 'duel' || !S.g) { ctx.fillStyle = 'rgba(8,4,20,.55)'; ctx.fillRect(0, 0, W, H); drawIdleWizards(); drawParticles(); return; }
  const g = S.g;
  for (const side of [0, 1]) drawWizard(side, g);
  drawParticles();
  for (const f of FX) drawFx(f);
  for (const side of [0, 1]) drawBubble(side);
  if (S.whiteout > 0) { ctx.fillStyle = `rgba(255,235,245,${S.whiteout * 1.2})`; ctx.fillRect(0, 0, W, H); }
  drawHUD(g);
}

// живой зал: мерцают свечи, горят чаши, пульсирует круг, искрится витраж, летает пыль
const MOTES = Array.from({ length: 46 }, () => ({ x: Math.random() * W, y: Math.random() * 700, s: 1 + Math.random() * 2.5, v: 0.1 + Math.random() * 0.3, ph: Math.random() * 6 }));
function flick(i, sp = 9) { return 0.55 + 0.25 * Math.sin(T * sp + i * 1.7) + 0.2 * Math.sin(T * sp * 2.3 + i * 4.1); }
function glow(x, y, r, rgb, a) {
  const g2 = ctx.createRadialGradient(x, y, 0, x, y, r); g2.addColorStop(0, 'rgba(' + rgb + ',' + a + ')'); g2.addColorStop(1, 'rgba(' + rgb + ',0)');
  ctx.fillStyle = g2; ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function drawArenaLife() {
  const L = window.ARENA_LIGHTS; if (!L) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  L.candles.forEach((c, i) => glow(c.x, c.y + Math.sin(T * 0.8 + i) * 1.5, 26, '255,200,110', 0.32 * flick(i)));
  L.fires.forEach((f, i) => {
    glow(f.x, f.y, 190, '255,140,40', 0.26 * flick(i, 6));
    if (Math.random() < 0.9) P.push({ x: f.x + (Math.random() - .5) * 70, y: f.y + 20, vx: (Math.random() - .5) * 0.8, vy: -1.6 - Math.random() * 2, life: 0.7, max: 0.7, color: Math.random() < .5 ? '#ffb347' : '#ff5a1a', size: 6 + Math.random() * 8, g: -0.03, fire: 1 });
    if (Math.random() < 0.08) P.push({ x: f.x + (Math.random() - .5) * 40, y: f.y - 20, vx: (Math.random() - .5) * 1.5, vy: -2.5, life: 1.6, max: 1.6, color: '#ffd27a', size: 2, g: 0.01 });
  });
  const c = L.circle; ctx.save(); ctx.translate(c.x, c.y); ctx.scale(1, 0.26);
  glow(0, 0, 560, '255,190,80', 0.1 + 0.07 * Math.sin(T * 1.6));
  for (let i = 0; i < 10; i++) { const a = T * 0.35 + i * 0.628; ctx.fillStyle = 'rgba(255,230,150,' + (0.55 + 0.4 * Math.sin(T * 3 + i)) + ')'; ctx.beginPath(); ctx.arc(Math.cos(a) * 470, Math.sin(a) * 470, 9, 0, 7); ctx.fill(); }
  ctx.restore();
  glow(L.glass.x, L.glass.y, 260, '170,120,255', 0.07 + 0.05 * Math.sin(T * 0.9));
  glow(L.orb.x, L.orb.y, 60, '210,120,255', 0.35 + 0.25 * Math.sin(T * 2.4));
  for (const m of MOTES) {
    m.y -= m.v; m.x += Math.sin(T * 0.5 + m.ph) * 0.25; if (m.y < -10) { m.y = 720; m.x = Math.random() * W; }
    ctx.fillStyle = 'rgba(255,235,190,' + (0.25 + 0.25 * Math.sin(T * 2 + m.ph)) + ')'; ctx.beginPath(); ctx.arc(m.x, m.y, m.s, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function drawIdleWizards() {
  ctx.globalAlpha = 0.9;
  for (const side of [0, 1]) { const n = side ? 'green_idle' : 'red_idle', R = spriteRect(n, side); if (ok(n)) drawLiving(IMG[n], R.x, R.y, R.w, R.h, side); }
  ctx.globalAlpha = 1;
  if (Math.random() < 0.3) P.push({ x: Math.random() * W, y: H, vx: 0, vy: -1 - Math.random() * 2, life: 3, max: 3, color: Math.random() < .5 ? '#ffd45a' : '#b48cff', size: 3, g: 0 });
}

function spriteRect(name, side) {
  const m = (window.ART_META || {})[name] || { cw: 1024, ch: 1536, ox: 0, oy: 0, ow: 1024, oh: 1536, tipX: side ? 0 : 1, tipY: 0.12 };
  const k = 720 / m.ch, x0 = side === 0 ? 120 : 1320, floor = 1030;
  const w = m.ow * k, h = m.oh * k;
  return { x: x0 + m.ox * k, y: floor - h, w, h, tip: { x: x0 + m.ox * k + m.tipX * w, y: floor - h + m.tipY * h } };
}
function updateAnchors() {
  if (!S.pose) return;
  for (const side of [0, 1]) {
    const base = side === 0 ? 'red' : 'green', pose = S.pose[side].k;
    const cur = spriteRect(base + '_' + (pose === 'cast' ? 'cast' : pose === 'hurt' ? 'hurt' : 'idle'), side);
    const idle = spriteRect(base + '_idle', side);
    WAND[side] = cur.tip;
    BODY[side] = { x: idle.x + idle.w / 2, y: idle.y + idle.h * 0.48 };
  }
}

// ---------- «живые» маги: спрайт режется на полоски, каждая чуть сдвигается ----------
function newAnim() { return { prev: null, fade: 0, lunge: 0, recoil: 0 }; }
function poseName(side) {
  const base = side === 0 ? 'red' : 'green', k = S.pose[side].k;
  const n = base + '_' + (k === 'cast' ? 'cast' : k === 'hurt' ? 'hurt' : 'idle');
  return ok(n) ? n : base + '_idle';
}
function setPose(side, k, t) {
  if (!S.anim) S.anim = [newAnim(), newAnim()];
  const a = S.anim[side], before = poseName(side);
  S.pose[side] = { k, t };
  if (poseName(side) !== before) { a.prev = before; a.fade = 1; }
  if (k === 'cast') a.lunge = 1;
  if (k === 'hurt') a.recoil = 1;
}
// дыхание, покачивание корпуса от ног, кивок головы, колыхание подола
function drawLiving(src, x, y, w, h, side, opt = {}) {
  const N = 36, sw = src.width, shh = src.height;
  const breath = Math.sin(T * 1.9 + side * 1.3), sway = Math.sin(T * 1.05 + side * 2.1);
  const k = opt.calm ? 0.5 : 1;
  const sy = 1 + 0.013 * breath * k, top = y + h * (1 - sy);
  for (let i = 0; i < N; i++) {
    const t0 = i / N;
    let dx = 7 * k * sway * Math.pow(1 - t0, 1.7);
    if (t0 < 0.2) dx += 2.5 * k * Math.sin(T * 2.6 + side);
    if (t0 > 0.58) dx += 6 * k * Math.sin(T * 4.2 + t0 * 13 + side * 3) * ((t0 - 0.58) / 0.42);
    if (opt.laugh) dx += Math.sin(T * 40 + t0 * 6) * 3 * (1 - t0);
    ctx.drawImage(src, 0, t0 * shh, sw, shh / N + 0.6, x + dx, top + t0 * h * sy, w, h * sy / N + 1.2);
  }
}

function drawWizard(side, g) {
  const p = g.players[side], A = S.anim ? S.anim[side] : newAnim();
  const name = poseName(side);
  const R = spriteRect(name, side), x = R.x, y = R.y, w = R.w, hh = R.h;
  const dead = p.hp <= 0, dir = side === 0 ? 1 : -1;
  ctx.save(); ctx.fillStyle = 'rgba(10,4,20,.45)'; ctx.beginPath();            // тень на полу дышит вместе с магом
  ctx.ellipse(BODY[side].x + dir * 10, 1028, 170 + Math.sin(T * 1.9 + side * 1.3) * 6, 26, 0, 0, 7); ctx.fill(); ctx.restore();
  if (g.turn === side && !g.over && !dead) {                                     // аура хода
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const gr = ctx.createRadialGradient(BODY[side].x, BODY[side].y, 60, BODY[side].x, BODY[side].y, 380);
    gr.addColorStop(0, side === 0 ? 'rgba(255,150,60,.22)' : 'rgba(80,255,150,.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.75 + Math.sin(T * 4) * 0.25; ctx.fillStyle = gr; ctx.fillRect(BODY[side].x - 380, BODY[side].y - 380, 760, 760); ctx.restore();
  }
  ctx.save();
  let bob = 0;
  if (p.weak && !dead) bob += Math.abs(Math.sin(T * 14)) * -8;                  // трясётся от смеха
  const lunge = A.lunge > 0 ? Math.sin((1 - A.lunge) * Math.PI) * 42 : 0;       // выпад при заклинании
  const recoil = A.recoil > 0 ? Math.sin(A.recoil * Math.PI) * 34 : 0;          // отшатывание от удара
  ctx.translate(dir * (lunge - recoil), 0);
  if ((p.stunned || p.chill) && !dead) { ctx.translate(x + w / 2, y + hh); ctx.rotate(Math.sin(T * (p.chill ? 30 : 3)) * (p.chill ? 0.006 : 0.05)); ctx.translate(-(x + w / 2), -(y + hh)); }
  if (dead) { ctx.translate(x + w / 2, y + hh); ctx.rotate((side === 0 ? -1 : 1) * 1.25); ctx.translate(-(x + w / 2), -(y + hh)); ctx.globalAlpha = 0.85; }
  if (ok(name)) {
    const opt = { calm: p.chill > 0 || dead, laugh: p.weak && !dead };
    drawLiving(IMG[name], x, y + bob, w, hh, side, opt);
    if (A.prev && A.fade > 0 && ok(A.prev)) {                                     // плавная смена позы
      const PR = spriteRect(A.prev, side); ctx.save(); ctx.globalAlpha *= A.fade; drawLiving(IMG[A.prev], PR.x, PR.y + bob, PR.w, PR.h, side, opt); ctx.restore();
    }
    if (p.chill) drawLiving(tinted(IMG[name], w, hh, '#8fe3ff', 0.45 + Math.sin(T * 3) * 0.05), x, y + bob, w, hh, side, opt);
    if (p.burn > 0) { ctx.globalCompositeOperation = 'lighter'; drawLiving(tinted(IMG[name], w, hh, '#ff6a1a', 0.18 + Math.sin(T * 12) * 0.06), x, y + bob, w, hh, side, opt); ctx.globalCompositeOperation = 'source-over'; }
    if (S.flash[side] > 0) { ctx.globalCompositeOperation = 'lighter'; drawLiving(tinted(IMG[name], w, hh, '#ffffff', Math.min(0.8, S.flash[side] * 1.6)), x, y + bob, w, hh, side, opt); ctx.globalCompositeOperation = 'source-over'; }
    if (!dead && !p.disarmed) {                                                    // огонёк на кончике палочки
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; const tp = WAND[side], r = 16 + Math.sin(T * 7 + side) * 5, tx = tp.x - dir * (lunge - recoil);
      const gw = ctx.createRadialGradient(tx, tp.y, 0, tx, tp.y, r * 2.5); gw.addColorStop(0, '#fffbe0');
      gw.addColorStop(0.4, side ? 'rgba(120,255,170,.7)' : 'rgba(255,190,90,.7)'); gw.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gw; ctx.beginPath(); ctx.arc(tx, tp.y, r * 2.5, 0, 7); ctx.fill(); ctx.restore();
    }
  }
  ctx.restore();
  if (p.chill) { // сосульки у ног
    ctx.save(); ctx.fillStyle = 'rgba(200,245,255,.75)'; ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) { const ix = BODY[side].x - 150 + i * 50, iy = 1030; ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ix + 14, iy - 40 - (i % 3) * 18); ctx.lineTo(ix + 28, iy); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  if (p.shield > 0) drawShield(side, p.reflect > 0);
  if (p.stunned && !dead) { const cx = BODY[side].x, cy = 330; for (let i = 0; i < 5; i++) { const a = T * 3 + i * 1.256; drawStar(cx + Math.cos(a) * 90, cy + Math.sin(a) * 26, 18, '#ffe36e'); } }
  if (p.disarmed && !dead) { ctx.save(); ctx.translate(BODY[side].x, 300 + Math.sin(T * 3) * 6); ctx.rotate(0.6); ctx.fillStyle = '#7a4a22'; ctx.fillRect(-60, -6, 120, 12); ctx.restore();
    ctx.save(); ctx.strokeStyle = '#ff4040'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(BODY[side].x, 300, 56, 0, 7); ctx.moveTo(BODY[side].x - 40, 260); ctx.lineTo(BODY[side].x + 40, 340); ctx.stroke(); ctx.restore(); }
}

function drawShield(side, gold) {
  const cx = BODY[side].x + (side ? -30 : 30), cy = BODY[side].y - 40;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const c1 = gold ? '255,210,80' : '90,190,255', c2 = gold ? '255,240,170' : '160,230,255';
  const gr = ctx.createRadialGradient(cx, cy, 120, cx, cy, 340); gr.addColorStop(0, `rgba(${c1},0)`); gr.addColorStop(0.8, `rgba(${c1},.28)`); gr.addColorStop(1, `rgba(${c2},.65)`);
  ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(cx, cy, gold ? 280 : 250, gold ? 390 : 360, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = `rgba(${c2},${0.5 + Math.sin(T * 6) * 0.2})`; ctx.lineWidth = gold ? 7 : 5; ctx.stroke();
  const n = gold ? 10 : 6;
  for (let i = 0; i < n; i++) { const a = T * (gold ? -1 : 1.5) + i * (6.283 / n);
    const px = cx + Math.cos(a) * (gold ? 280 : 250), py = cy + Math.sin(a) * (gold ? 390 : 360);
    if (gold) { ctx.fillStyle = 'rgba(255,245,200,.9)'; ctx.font = 'bold 30px Georgia'; ctx.textAlign = 'center'; ctx.fillText('ᚱᚢᚾᛖᛋᚨᛗᛟᚦᛁ'[i], px, py); }
    else { ctx.fillStyle = 'rgba(200,240,255,.8)'; ctx.beginPath(); ctx.arc(px, py, 5, 0, 7); ctx.fill(); } }
  ctx.restore();
}

function drawStar(x, y, r, c) {
  ctx.save(); ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = 14; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
  ctx.fill(); ctx.restore();
}

function drawParticles() {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const q of P) {
    const a = Math.max(0, q.life / q.max); ctx.globalAlpha = a; ctx.fillStyle = q.color;
    if (q.shard !== undefined) { ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.shard); ctx.beginPath(); ctx.moveTo(0, -q.size); ctx.lineTo(q.size * 0.4, 0); ctx.lineTo(0, q.size); ctx.lineTo(-q.size * 0.4, 0); ctx.fill(); ctx.restore(); }
    else if (q.star) drawStar(q.x, q.y, q.size * 1.6, q.color);
    else { ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (q.fire ? a * 0.8 + 0.3 : 1), 0, 7); ctx.fill(); }
  }
  ctx.restore();
}

function drawBubble(side) {
  if (S.talk[side] > 0) {                                   // голос звучит: волна над магом
    const x = BODY[side].x, y = 190;
    ctx.save(); ctx.fillStyle = side ? '#5dff9a' : '#ffb347';
    for (let i = 0; i < 9; i++) { const hh = 10 + Math.abs(Math.sin(T * 14 + i * 0.9)) * 40; rr(x - 90 + i * 20, y - hh / 2, 10, hh, 5); ctx.fill(); }
    ctx.font = '30px Georgia'; ctx.textAlign = 'center'; ctx.fillText(side === S.you ? '🎙' : '🔊', x - 130, y + 10); ctx.restore();
  }
  const s = S.said[side]; if (!s) return;
  const x = BODY[side].x, y = 268, a = Math.min(1, s.t * 2);
  ctx.save(); ctx.globalAlpha = a; ctx.font = (s.spell ? 'bold ' : 'italic ') + '34px Georgia, serif'; ctx.textAlign = 'center';
  const t = s.spell ? s.text : '«' + s.text + '»', tw = Math.min(560, ctx.measureText(t).width + 50);
  rr(x - tw / 2, y - 44, tw, 64, 30); ctx.fillStyle = 'rgba(255,250,235,.95)'; ctx.fill(); ctx.strokeStyle = side ? '#2f9a5a' : '#c9452a'; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 14, y + 20); ctx.lineTo(x + 14, y + 20); ctx.lineTo(x, y + 44); ctx.fillStyle = 'rgba(255,250,235,.95)'; ctx.fill();
  ctx.fillStyle = '#2a1a10'; ctx.fillText(t, x, y + 2, 520); ctx.restore();
}

function drawFx(f) {
  const k = f.t / f.max;
  ctx.save();
  if (f.type === 'bolt') {
    const id = f.spell, c = id === 'reflect' ? '#ffe27a' : SP[id].color;
    ctx.globalCompositeOperation = 'lighter';
    if (id === 'stupefy' || id === 'expelliarmus') {
      const a = WAND[f.from], b = BODY[f.to], kk = Math.min(1, k * 1.3);
      ctx.strokeStyle = id === 'stupefy' ? '#f1b6ff' : '#ff8080'; ctx.lineWidth = id === 'stupefy' ? 8 : 14; ctx.shadowColor = c; ctx.shadowBlur = 40; ctx.beginPath(); ctx.moveTo(a.x, a.y);
      for (let i = 1; i <= 12; i++) { const t2 = i / 12 * kk, j = id === 'stupefy' ? 50 : 8; ctx.lineTo(a.x + (b.x - a.x) * t2 + (Math.random() - .5) * j, a.y + (b.y - 60 - a.y) * t2 + (Math.random() - .5) * j); }
      ctx.stroke();
      if (id === 'expelliarmus') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke(); }
    } else if (id === 'incendio') {
      // пламя рисуется частицами
    } else if (id === 'glacius') {
      for (let i = 0; i < 5; i++) { const p = boltPos(f, Math.max(0, k - i * 0.06)); ctx.save(); ctx.translate(p.x, p.y + (i - 2) * 22); ctx.rotate(f.to ? Math.PI : 0);
        ctx.fillStyle = 'rgba(200,245,255,.9)'; ctx.shadowColor = c; ctx.shadowBlur = 20; ctx.beginPath(); ctx.moveTo(40, 0); ctx.lineTo(-20, -10); ctx.lineTo(-30, 0); ctx.lineTo(-20, 10); ctx.fill(); ctx.restore(); }
    } else {
      const r = { confringo: 46, bombarda: 70, reducto: 30, rictusempra: 24, reflect: 26 }[id] || 18;
      const pulse = id === 'bombarda' ? 1 + Math.sin(T * 40) * 0.12 : 1;
      const gr = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r * 2.2 * pulse); gr.addColorStop(0, '#fffbe8'); gr.addColorStop(0.35, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(f.x, f.y, r * 2.2 * pulse, 0, 7); ctx.fill();
      if (id === 'diffindo') { ctx.strokeStyle = '#ffd0d6'; ctx.lineWidth = 6; ctx.beginPath(); const dir = f.to === 1 ? -1 : 1; ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + dir * 160, f.y + 20); ctx.stroke(); }
      if (id === 'bombarda') { ctx.strokeStyle = 'rgba(255,120,170,.8)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, r * 1.4 + Math.sin(T * 25) * 10, 0, 7); ctx.stroke(); }
    }
  } else if (f.type === 'pull') {
    const b = BODY[f.to], r = 60 + Math.sin(k * Math.PI) * 140;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.sin(k * Math.PI);
    for (let i = 0; i < 3; i++) { ctx.strokeStyle = i % 2 ? '#5dff9a' : '#4fb8ff'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(b.x, b.y - 120, r - i * 30, T * 8 + i, T * 8 + i + 4.2); ctx.stroke(); }
  } else if (f.type === 'title') {
    const a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    ctx.globalAlpha = Math.max(0, a); ctx.font = `bold ${84 + k * 26}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.shadowColor = f.color; ctx.shadowBlur = 36; ctx.fillStyle = '#fff'; ctx.fillText(f.text, 960, 520 - k * 40);
  } else if (f.type === 'text') {
    ctx.globalAlpha = 1 - k * k; ctx.font = `bold ${f.size}px Georgia, serif`; ctx.textAlign = 'center'; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.strokeText(f.text, f.x, f.y - k * 90); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - k * 90);
  } else if (f.type === 'ring') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.color; ctx.lineWidth = (f.w || 24) * (1 - k); ctx.beginPath(); ctx.arc(f.x, f.y, f.r * k, 0, 7); ctx.stroke();
  } else if (f.type === 'star') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k; drawStar(f.x, f.y, 60 + k * 200, '#ffd24a');
  } else if (f.type === 'slash') {
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#ff5c6e'; ctx.lineWidth = 12 * (1 - k) + 2; ctx.shadowColor = '#ff3b4f'; ctx.shadowBlur = 30;
    ctx.beginPath(); ctx.moveTo(f.x - 110, f.y - 120); ctx.lineTo(f.x + 110, f.y + 120); ctx.moveTo(f.x + 90, f.y - 130); ctx.lineTo(f.x - 90, f.y + 110); ctx.stroke();
  } else if (f.type === 'shatter') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k; const cx = BODY[f.side].x, cy = BODY[f.side].y - 40;
    ctx.strokeStyle = '#bfefff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(cx, cy, 250 + k * 90, 360 + k * 90, 0, 0, 7); ctx.stroke();
    for (let i = 0; i < 8; i++) { const a = i * 0.785; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 170); ctx.lineTo(cx + Math.cos(a + 0.2) * 250, cy + Math.sin(a + 0.2) * 360); ctx.stroke(); }
  } else if (f.type === 'dome') {
    const cx = BODY[f.side].x, cy = BODY[f.side].y - 40; ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = f.gold ? '#ffe27a' : '#9fe0ff'; ctx.lineWidth = 20 * (1 - k) + 2; ctx.beginPath(); ctx.ellipse(cx, cy, 80 + k * 220, 120 + k * 280, 0, 0, 7); ctx.stroke();
  } else if (f.type === 'helix') {
    const cx = BODY[f.side].x; ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < (f.big ? 2 : 1); i++) for (let j = 0; j < 16; j++) {
      const yy = 1020 - ((k * 900 + j * 50) % 800), a = T * 6 + j * 0.6 + i * Math.PI;
      ctx.globalAlpha = (1 - k) * (j / 16); ctx.fillStyle = f.color; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 140, yy, f.big ? 12 : 9, 0, 7); ctx.fill(); }
    const g2 = ctx.createRadialGradient(cx, 640, 0, cx, 640, 420); g2.addColorStop(0, `rgba(160,255,120,${0.35 * (1 - k)})`); g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 1; ctx.fillStyle = g2; ctx.fillRect(cx - 420, 220, 840, 840);
  } else if (f.type === 'frost') {
    const cx = BODY[f.side].x, cy = BODY[f.side].y; ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) { const a = i * 0.524; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 320 * k, cy + Math.sin(a) * 320 * k); ctx.stroke(); }
  } else if (f.type === 'wandfly') {
    const cx = BODY[f.side].x, x0 = WAND[f.side].x, y0 = WAND[f.side].y, dir = f.side ? 1 : -1;
    const x = x0 + dir * k * 420, y = y0 - Math.sin(k * Math.PI) * 420 + k * 380;
    ctx.translate(x, y); ctx.rotate(T * 18); ctx.fillStyle = '#8a5a2a'; ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 2; rr(-70, -6, 140, 12, 6); ctx.fill(); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#ff5050'; ctx.beginPath(); ctx.arc(70, 0, 10, 0, 7); ctx.fill();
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
    ctx.save(); ctx.beginPath(); ctx.arc(px + 85, py + 85, 80, 0, 7); ctx.closePath();
    ctx.fillStyle = L ? '#5a1414' : '#0f4026'; ctx.fill(); ctx.clip();
    if (ok(L ? 'red_portrait' : 'green_portrait')) drawFit(L ? 'red_portrait' : 'green_portrait', px - 10, py - 10, 190, 190);
    ctx.restore();
    ctx.lineWidth = 6; ctx.strokeStyle = g.turn === side && !g.over ? '#ffe08a' : '#c9a04a'; ctx.beginPath(); ctx.arc(px + 85, py + 85, 82, 0, 7); ctx.stroke();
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

renderUI();
requestAnimationFrame(frame);
