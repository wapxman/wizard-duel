'use strict';
// «Дуэль магов» — клиент. Холст 1920×1080: арена, маги, эффекты, HUD. Меню — HTML поверх (#ui).
// Режимы: онлайн (сервер считает всё) и тренировка с ботом (те же правила локально).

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

const IMG = {};
const ART = ['arena_bg', 'red_idle', 'red_cast', 'red_hurt', 'green_idle', 'green_cast', 'green_hurt', 'red_portrait', 'green_portrait',
  'icon_diffindo', 'icon_reducto', 'icon_confringo', 'icon_protego', 'icon_stupefy'];
for (const n of ART) { const im = new Image(); im.src = 'art/' + n + '.png'; IMG[n] = im; }
const ok = n => IMG[n] && IMG[n].complete && IMG[n].naturalWidth > 0;
const SP = DUEL.SPELLS;

// ---------- состояние клиента ----------
const S = {
  screen: 'menu',           // menu | lobby | duel
  mode: null,               // online | bot
  you: 0, names: ['Маг', 'Соперник'], g: null,
  ws: null, code: '', err: '',
  pose: [{ k: 'idle', t: 0 }, { k: 'idle', t: 0 }],
  shake: 0, banner: null, castLock: -1, test: localStorage.getItem('duel_test') === '1',
  name: localStorage.getItem('duel_name') || '',
  overShown: false, rematchWant: [false, false], oppLeft: false,
};
const P = [], FX = [];
const WAND = [{ x: 640, y: 560 }, { x: 1280, y: 560 }];       // кончики палочек (правятся по картинкам)
const BODY = [{ x: 380, y: 640 }, { x: 1540, y: 640 }];       // центр мага — сюда летят заклинания

// ---------- звук ----------
let AC = null;
function audio() { if (!AC) try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function tone(f, d, type = 'sine', v = 0.12, slide = 0) {
  const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = f; if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), a.currentTime + d);
  g.gain.setValueAtTime(v, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + d); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + d);
}
function noise(d, v = 0.14, hp = 600) {
  const a = audio(); if (!a) return; const b = a.createBuffer(1, a.sampleRate * d, a.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'highpass'; f.frequency.value = hp; g.gain.value = v;
  s.buffer = b; s.connect(f).connect(g).connect(a.destination); s.start();
}
const SFX = {
  cast: () => { tone(500, 0.35, 'triangle', 0.1, 2.4); noise(0.3, 0.06, 2500); },
  hit: k => { noise(0.25 + k * 0.4, 0.12 + k * 0.12, 200); tone(120, 0.3 + k * 0.3, 'sawtooth', 0.06, 0.4); },
  shield: () => { tone(880, 0.6, 'sine', 0.09, 1.3); tone(1320, 0.5, 'sine', 0.05); },
  block: () => { tone(1500, 0.15, 'square', 0.06, 0.6); noise(0.3, 0.1, 3000); },
  stun: () => { tone(300, 0.6, 'sawtooth', 0.07, 3); tone(1800, 0.4, 'sine', 0.05, 0.5); },
  rest: () => [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'sine', 0.07), i * 90)),
  fizzle: () => { noise(0.35, 0.08, 2000); tone(180, 0.3, 'sawtooth', 0.04, 0.5); },
  turn: () => tone(660, 0.18, 'triangle', 0.07),
  tick: () => tone(1200, 0.05, 'square', 0.03),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.7, 'triangle', 0.1), i * 140)),
  lose: () => [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.7, 'triangle', 0.08), i * 200)),
};

// ---------- частицы ----------
function burst(x, y, color, n = 40, sp = 7, life = 0.9, size = 5, up = 0, g = 0.12) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = sp * (0.3 + Math.random());
    P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life: life * (0.6 + Math.random() * 0.6), max: life, color, size: size * (0.5 + Math.random()), g }); }
}
function floatText(x, y, text, color, size = 64) { FX.push({ type: 'text', x, y, text, color, size, t: 0, max: 1.4 }); }

// ---------- визуал события ----------
function showEvents(evs) {
  for (const e of evs) {
    if (e.e === 'cast') castFx(e);
    else if (e.e === 'fizzle') {
      if (e.who === S.you) S.castLock = -1;
      burst(WAND[e.who].x, WAND[e.who].y, '#9a9a9a', 30, 3, 0.9, 6, 1, -0.02); SFX.fizzle();
      if (e.who === S.you || S.mode === 'bot' && e.who === 0) banner(`Не хватает маны: нужно ${e.need}, есть ${e.have}`, '#c9c9c9', 2);
    } else if (e.e === 'skip') { banner((e.who === S.you ? 'Вы оглушены' : 'Соперник оглушён') + ' — пропуск хода', '#c04bff', 2.2); }
    else if (e.e === 'timeout') { banner('Время вышло! Ход переходит', '#ffb0b0', 1.8); }
    else if (e.e === 'turn') { S.castLock = -1; if (S.g && !S.g.over) SFX.turn(); }
    else if (e.e === 'over') setTimeout(showOver, 1300);
  }
}
function banner(text, color, sec = 2) { S.banner = { text, color, t: 0, max: sec }; }

function castFx(e) {
  const sp = SP[e.spell], a = e.who, b = 1 - a;
  SFX.cast();
  S.pose[a] = { k: 'cast', t: 0.7 }; updateAnchors();
  FX.push({ type: 'title', text: sp.en, color: sp.color, t: 0, max: 1.3, side: a });
  burst(WAND[a].x, WAND[a].y, sp.color, 30, 6, 0.6, 5, 0, 0);
  if (sp.type === 'shield') { SFX.shield(); burst(BODY[a].x, BODY[a].y, '#8fd6ff', 80, 9, 1, 5, 0, 0); return; }
  if (sp.type === 'rest') { SFX.rest(); for (let i = 0; i < 60; i++) P.push({ x: BODY[a].x + (Math.random() - .5) * 200, y: 980, vx: (Math.random() - .5), vy: -3 - Math.random() * 4, life: 1.6, max: 1.6, color: Math.random() < .5 ? '#6dffb0' : '#4fb8ff', size: 5, g: 0 }); floatText(BODY[a].x, 380, e.gain > 0 ? '+' + e.gain + ' MP' : 'Мана уже полная', '#6dd0ff', e.gain > 0 ? 64 : 48); return; }
  const speed = e.spell === 'confringo' ? 0.65 : e.spell === 'diffindo' ? 0.3 : e.spell === 'stupefy' ? 0.22 : 0.45;
  FX.push({ type: 'bolt', spell: e.spell, from: a, to: b, t: 0, max: speed, ev: e });
}

function impact(f) {
  const e = f.ev, sp = SP[e.spell], b = f.to, x = BODY[b].x, y = BODY[b].y - 60;
  if (e.blocked) {
    SFX.block(); burst(x + (b ? -90 : 90), y, '#9fe0ff', 70, 10, 1, 6); FX.push({ type: 'shatter', side: b, t: 0, max: 0.8 });
    floatText(x, y - 220, e.dmg > 0 ? `Блок! −${e.dmg}` : 'Блок!', '#9fe0ff');
  }
  if (e.dmg > 0) {
    const k = e.dmg / 35; SFX.hit(k); S.shake = Math.max(S.shake, 10 + k * 26);
    S.pose[b] = { k: 'hurt', t: 0.6 };
    if (!e.blocked) floatText(x, y - 220, '−' + e.dmg, '#ff6b6b', 70 + k * 40);
    if (e.spell === 'confringo') { burst(x, y, '#ffb347', 140, 14, 1.3, 9, 2); burst(x, y, '#ff3d1f', 80, 10, 1.1, 7, 3); FX.push({ type: 'ring', x, y, color: '#ffb347', t: 0, max: 0.6, r: 340 }); }
    else if (e.spell === 'reducto') { burst(x, y, '#ffd24a', 100, 12, 1.1, 7, 1); FX.push({ type: 'star', x, y, t: 0, max: 0.5 }); }
    else if (e.spell === 'diffindo') { burst(x, y, '#ff3b4f', 50, 8, 0.8, 5); FX.push({ type: 'slash', x, y, t: 0, max: 0.6 }); }
    else burst(x, y, sp.color, 50, 8, 0.8, 5);
  }
  if (e.stunned) { SFX.stun(); burst(x, y - 120, '#e5a6ff', 60, 7, 1, 5); floatText(x, y - 300, 'Оглушён!', '#e5a6ff', 60); }
}

// ---------- игра ----------
function myTurn() { return S.g && !S.g.over && S.g.turn === S.you; }

function castLocal(id) {
  audio();
  if (!S.g || S.g.over || !myTurn()) return;
  if (S.castLock === S.g.moves) return;          // одно заклинание за ход (не дублировать по частичным результатам)
  if (S.mode === 'online') { S.castLock = S.g.moves; S.ws && S.ws.readyState === 1 && S.ws.send(JSON.stringify({ t: 'cast', spell: id })); }
  else {
    const r = DUEL.act(S.g, 0, id); showEvents(r.ev);
    if (r.ok) S.castLock = S.g.moves - 1;
  }
}

VOICE.onPhrase = (alts, final) => {
  if (S.screen !== 'duel' || !S.g || S.g.over) return;
  for (const t of alts) {
    const m = matchSpell(t);
    if (m && (final || m.score >= 0.86)) {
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
    if (botT > 1.6 + Math.random() * 1.2) { botT = 0; const r = DUEL.act(S.g, 1, DUEL.botMove(S.g, 1)); showEvents(r.ev); }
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
    else if (d.t === 'error') { S.err = d.msg; renderUI(); }
    else if (d.t === 'rematchWant') { S.rematchWant[d.who] = true; renderUI(); }
    else if (d.t === 'opponentLeft') { S.oppLeft = true; banner('Соперник отключился…', '#ff8a8a', 4); }
    else if (d.t === 'closed') { if (S.screen !== 'menu') { banner('Дуэль закрыта', '#ff8a8a', 3); setTimeout(toMenu, 1800); } }
  };
}

function startDuelScreen() {
  S.screen = 'duel'; S.overShown = false; S.rematchWant = [false, false]; S.oppLeft = false; S.castLock = -1;
  S.pose = [{ k: 'idle', t: 0 }, { k: 'idle', t: 0 }]; P.length = 0; FX.length = 0;
  UI.innerHTML = ''; startVoice();
}
function startBot() {
  S.mode = 'bot'; S.you = 0; S.names = [S.name || 'Вы', 'Бот-дуэлянт'];
  S.g = DUEL.newGame(Math.random() < 0.5 ? 0 : 1); startDuelScreen();
  banner(S.g.turn === 0 ? 'Жребий: вы ходите первым!' : 'Жребий: первым ходит бот', '#ffe08a', 2.2);
}
function toMenu() {
  wasMine = null; try { window.Voice && window.Voice.stop(); } catch (e) {}
  if (S.ws && S.mode === 'online') { try { S.ws.send(JSON.stringify({ t: 'leave' })); S.ws.close(); } catch (e) {} }
  S.screen = 'menu'; S.mode = null; S.g = null; S.err = ''; renderUI();
}

// ---------- HTML-меню ----------
function h(html) { UI.innerHTML = html; }
function renderUI() {
  if (S.screen === 'menu') {
    h(`<div class="panel"><div class="title">ДУЭЛЬ МАГОВ</div><p class="sub">Колдуйте голосом. Побеждает самый хитрый.</p>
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
    const rows = Object.entries(SP).map(([id, s]) => `<div class="sp">${id === 'rest' ? '<div style="width:64px;text-align:center;font-size:40px">💤</div>' : `<img src="art/icon_${id}.png">`}
      <div><b style="color:${s.color}">${s.en}</b> · «${s.ru}» · ${s.cost} маны${s.dmg ? ' · урон ' + s.dmg : ''}<small>${s.note}</small></div></div>`).join('');
    h(`<div class="panel book" style="max-height:88vh;overflow:auto"><div class="title" style="font-size:40px;text-align:center">Книга заклинаний</div>${rows}
      <div class="hint">Старт: 100 здоровья, 100 маны. В начале своего хода +10 маны. На заклинание — 10 секунд. Одно заклинание за ход.
      Щит держится до вашего следующего хода и снимает оглушение. Бой длится 3 минуты — дальше побеждает тот, у кого больше здоровья.
      Кто ходит вторым, получает +15 маны на старте.</div>
      <button class="btn gold" id="bBack">Понятно</button></div>`);
    document.getElementById('bBack').onclick = () => { S.screen = 'menu'; renderUI(); };
  } else if (S.screen === 'settings') {
    h(`<div class="panel"><div class="title" style="font-size:40px">Настройки</div>
      <button class="btn" id="bMic">Проверить микрофон</button><div class="sub" id="heard">${VOICE.listening ? 'Слушаю…' : ''}</div>
      <button class="btn ghost" id="bTest">Тестовые кнопки заклинаний: ${S.test ? 'включены' : 'выключены'}</button>
      <button class="btn gold" id="bBack">Готово</button></div>`);
    document.getElementById('bMic').onclick = () => { startVoice(); const el = document.getElementById('heard'); const iv = setInterval(() => { if (!document.getElementById('heard')) return clearInterval(iv); const m = matchSpell(VOICE.heard); el.textContent = VOICE.heard ? `«${VOICE.heard}» → ${m ? SP[m.id].en : 'не заклинание'}` : (VOICE.listening ? 'Слушаю… скажите «Протего»' : 'Микрофон недоступен'); }, 300); };
    document.getElementById('bTest').onclick = () => { S.test = !S.test; localStorage.setItem('duel_test', S.test ? '1' : '0'); renderUI(); };
    document.getElementById('bBack').onclick = () => { S.screen = 'menu'; renderUI(); };
  }
}

function showOver() {
  if (S.overShown || !S.g || !S.g.over) return; S.overShown = true;
  const w = S.g.over.winner, me = S.you;
  const title = w === -1 ? 'НИЧЬЯ' : (w === me ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ');
  (w === me ? SFX.win : SFX.lose)();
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

// ---------- ввод на холсте (тестовые кнопки, микрофон) ----------
const BTN = {};
function toWorld(e) { const r = cv.getBoundingClientRect(), d = cv.width / r.width; return { x: ((e.clientX - r.left) * d - offX) / scale, y: ((e.clientY - r.top) * d - offY) / scale }; }
cv.addEventListener('pointerdown', e => {
  audio(); if (S.screen !== 'duel') return;
  const p = toWorld(e);
  for (const b of Object.values(BTN)) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b.on();
});

// ---------- рисование ----------
function rr(x, y, w, hh, r) { ctx.beginPath(); ctx.roundRect(x, y, w, hh, r); }
function drawFit(name, x, y, w, hh, flip = false, alpha = 1) {
  if (!ok(name)) return;
  const im = IMG[name], k = Math.min(w / im.width, hh / im.height), dw = im.width * k, dh = im.height * k;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x + w / 2, y + hh);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(im, -dw / 2, -dh, dw, dh); ctx.restore();
}

let last = performance.now(), T = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
  requestAnimationFrame(frame);
  try { update(dt); draw(); } catch (e) { console.log('frame', e && e.message); }
}

// на Android микрофон включается только на свой ход (меньше щелчков распознавания и ложных срабатываний)
let wasMine = null;
function micByTurn() {
  if (!window.Voice || S.screen !== 'duel') return;
  const mine = myTurn();
  if (mine !== wasMine) { wasMine = mine; try { mine ? window.Voice.start() : window.Voice.stop(); } catch (e) {} }
}

function update(dt) {
  updateAnchors();
  micByTurn();
  if (S.mode === 'online' && S.g && !S.g.over) { S.g.turnLeft = Math.max(0, S.g.turnLeft - dt); S.g.matchLeft = Math.max(0, S.g.matchLeft - dt); }
  botUpdate(dt);
  for (const p of S.pose) if (p.t > 0) { p.t -= dt; if (p.t <= 0) p.k = 'idle'; }
  S.shake = Math.max(0, S.shake - dt * 60);
  if (S.banner) { S.banner.t += dt; if (S.banner.t > S.banner.max) S.banner = null; }
  if (VOICE.heardT > 0) VOICE.heardT -= dt;
  for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; q.x += q.vx; q.y += q.vy; q.vy += q.g; q.vx *= 0.98; q.life -= dt; if (q.life <= 0) P.splice(i, 1); }
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.t += dt;
    if (f.type === 'bolt') {
      const k = Math.min(1, f.t / f.max), a = WAND[f.from], b = BODY[f.to];
      const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - 60 - a.y) * k - Math.sin(k * Math.PI) * (f.spell === 'confringo' ? 120 : 40);
      f.x = x; f.y = y;
      const c = SP[f.spell].color;
      const n = f.spell === 'confringo' ? 6 : 3;
      for (let j = 0; j < n; j++) P.push({ x, y, vx: (Math.random() - .5) * 2, vy: (Math.random() - .5) * 2 - (f.spell === 'confringo' ? 1 : 0), life: 0.5, max: 0.5, color: j % 2 ? c : '#fff3c0', size: f.spell === 'confringo' ? 10 : 5, g: 0 });
    }
    if (f.t >= f.max) { FX.splice(i, 1); if (f.type === 'bolt') impact(f); }
  }
  // тиканье последних секунд своего хода
  if (S.g && myTurn() && S.g.turnLeft <= 3 && Math.floor(S.g.turnLeft * 2) !== S._tk) { S._tk = Math.floor(S.g.turnLeft * 2); if (S._tk % 2 === 0) SFX.tick(); }
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  const sx = (Math.random() - .5) * S.shake, sy = (Math.random() - .5) * S.shake;
  ctx.setTransform(scale, 0, 0, scale, offX + sx * scale, offY + sy * scale);
  if (ok('arena_bg')) ctx.drawImage(IMG.arena_bg, 0, 0, W, H); else { ctx.fillStyle = '#2a1840'; ctx.fillRect(0, 0, W, H); }
  if (S.screen !== 'duel' || !S.g) { ctx.fillStyle = 'rgba(8,4,20,.55)'; ctx.fillRect(0, 0, W, H); drawIdleWizards(); drawParticles(); return; }
  const g = S.g;
  // маги
  for (const side of [0, 1]) drawWizard(side, g);
  drawParticles();
  for (const f of FX) drawFx(f);
  drawHUD(g);
}

function drawIdleWizards() {
  ctx.globalAlpha = 0.9;
  for (const side of [0, 1]) { const n = side ? 'green_idle' : 'red_idle', R = spriteRect(n, side); if (ok(n)) ctx.drawImage(IMG[n], R.x, R.y + Math.sin(T * 2 + side) * 4, R.w, R.h); }
  ctx.globalAlpha = 1;
  if (Math.random() < 0.3) P.push({ x: Math.random() * W, y: H, vx: 0, vy: -1 - Math.random() * 2, life: 3, max: 3, color: Math.random() < .5 ? '#ffd45a' : '#b48cff', size: 3, g: 0 });
}

// единый масштаб поз: холст ChatGPT 1024×1536 → 480×720, ноги на линии пола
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

function drawWizard(side, g) {
  const p = g.players[side], pose = S.pose[side];
  const base = side === 0 ? 'red' : 'green';
  let name = base + '_' + (pose.k === 'cast' ? 'cast' : pose.k === 'hurt' ? 'hurt' : 'idle');
  if (!ok(name)) name = base + '_idle';
  const R = spriteRect(name, side), x = R.x, y = R.y, w = R.w, hh = R.h;
  const dead = p.hp <= 0;
  ctx.save();
  const bob = Math.sin(T * 2.2 + side) * 5;
  if (pose.k === 'hurt') ctx.translate(side === 0 ? -14 : 14, 0);
  if (p.stunned && !dead) { ctx.translate(x + w / 2, y + hh); ctx.rotate(Math.sin(T * 3) * 0.05); ctx.translate(-(x + w / 2), -(y + hh)); }
  if (dead) { ctx.translate(x + w / 2, y + hh); ctx.rotate((side === 0 ? -1 : 1) * 1.25); ctx.translate(-(x + w / 2), -(y + hh)); ctx.globalAlpha = 0.85; }
  // свечение хода
  if (g.turn === side && !g.over) { ctx.shadowColor = side === 0 ? '#ff9a3a' : '#5dff9a'; ctx.shadowBlur = 40 + Math.sin(T * 5) * 12; }
  if (ok(name)) ctx.drawImage(IMG[name], x, y + bob, w, hh);
  ctx.restore();
  // щит
  if (p.shield > 0) {
    const cx = BODY[side].x, cy = BODY[side].y - 40;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const gr = ctx.createRadialGradient(cx, cy, 120, cx, cy, 330); gr.addColorStop(0, 'rgba(80,170,255,0)'); gr.addColorStop(0.8, 'rgba(90,190,255,.28)'); gr.addColorStop(1, 'rgba(160,230,255,.65)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(cx + (side ? -30 : 30), cy, 250, 360, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(170,230,255,${0.5 + Math.sin(T * 6) * 0.2})`; ctx.lineWidth = 5; ctx.stroke();
    for (let i = 0; i < 6; i++) { const a = T * 1.5 + i * 1.047; ctx.fillStyle = 'rgba(200,240,255,.8)'; ctx.beginPath(); ctx.arc(cx + (side ? -30 : 30) + Math.cos(a) * 250, cy + Math.sin(a) * 360, 5, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  // оглушение — звёзды над головой
  if (p.stunned && !dead) {
    const cx = BODY[side].x, cy = 330;
    for (let i = 0; i < 5; i++) { const a = T * 3 + i * 1.256; drawStar(cx + Math.cos(a) * 90, cy + Math.sin(a) * 26, 18, '#ffe36e'); }
  }
}

function drawStar(x, y, r, c) {
  ctx.save(); ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = 14; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
  ctx.fill(); ctx.restore();
}

function drawParticles() {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const q of P) { ctx.globalAlpha = Math.max(0, q.life / q.max); ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x, q.y, q.size, 0, 7); ctx.fill(); }
  ctx.restore();
}

function drawFx(f) {
  const k = f.t / f.max;
  ctx.save();
  if (f.type === 'bolt') {
    const c = SP[f.spell].color;
    ctx.globalCompositeOperation = 'lighter';
    if (f.spell === 'stupefy') {
      const a = WAND[f.from], b = BODY[f.to];
      ctx.strokeStyle = '#f1b6ff'; ctx.lineWidth = 8; ctx.shadowColor = c; ctx.shadowBlur = 40; ctx.beginPath(); ctx.moveTo(a.x, a.y);
      for (let i = 1; i <= 12; i++) { const t2 = i / 12 * Math.min(1, k * 1.3); ctx.lineTo(a.x + (b.x - a.x) * t2 + (Math.random() - .5) * 50, a.y + (b.y - 60 - a.y) * t2 + (Math.random() - .5) * 50); }
      ctx.stroke();
    } else {
      const r = f.spell === 'confringo' ? 46 : f.spell === 'reducto' ? 30 : 18;
      const gr = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r * 2.2); gr.addColorStop(0, '#fffbe8'); gr.addColorStop(0.35, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(f.x, f.y, r * 2.2, 0, 7); ctx.fill();
      if (f.spell === 'diffindo') { ctx.strokeStyle = '#ffd0d6'; ctx.lineWidth = 6; ctx.beginPath(); const dir = f.to === 1 ? -1 : 1; ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + dir * 160, f.y + 20); ctx.stroke(); }
    }
  } else if (f.type === 'title') {
    const a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    ctx.globalAlpha = Math.max(0, a); ctx.font = `bold ${84 + k * 26}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.shadowColor = f.color; ctx.shadowBlur = 36; ctx.fillStyle = '#fff';
    ctx.fillText(f.text, 960, 520 - k * 40);
  } else if (f.type === 'text') {
    ctx.globalAlpha = 1 - k; ctx.font = `bold ${f.size}px Georgia, serif`; ctx.textAlign = 'center'; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.strokeText(f.text, f.x, f.y - k * 90); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - k * 90);
  } else if (f.type === 'ring') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.color; ctx.lineWidth = 24 * (1 - k); ctx.beginPath(); ctx.arc(f.x, f.y, f.r * k, 0, 7); ctx.stroke();
  } else if (f.type === 'star') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k; drawStar(f.x, f.y, 60 + k * 200, '#ffd24a');
  } else if (f.type === 'slash') {
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#ff5c6e'; ctx.lineWidth = 12 * (1 - k) + 2; ctx.shadowColor = '#ff3b4f'; ctx.shadowBlur = 30;
    ctx.beginPath(); ctx.moveTo(f.x - 110, f.y - 120); ctx.lineTo(f.x + 110, f.y + 120); ctx.moveTo(f.x + 90, f.y - 130); ctx.lineTo(f.x - 90, f.y + 110); ctx.stroke();
  } else if (f.type === 'shatter') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k; const cx = BODY[f.side].x, cy = BODY[f.side].y - 40;
    ctx.strokeStyle = '#bfefff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(cx, cy, 250 + k * 80, 360 + k * 80, 0, 0, 7); ctx.stroke();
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

function drawHUD(g) {
  for (const k in BTN) delete BTN[k];
  // портреты, имена, полоски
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
    const nm = (S.names[side] || (L ? 'Игрок 1' : 'Игрок 2')) + (S.you === side ? '  (вы)' : '');
    ctx.fillText(nm, L ? bx + 8 : bx + 552, 52);
    bar(bx, 66, 560, 44, p.hp, 100, '#ff5a5a', '#9a1020', !L);
    bar(bx, 118, 560, 40, p.mp, Math.max(100, p.mp), '#5ab8ff', '#1a3f9a', !L);
    // значки состояний
    let ix = L ? bx + 8 : bx + 552 - 50;
    if (p.shield > 0) { if (ok('icon_protego')) ctx.drawImage(IMG.icon_protego, ix, 166, 50, 50); ix += L ? 58 : -58; }
    if (p.stunned) { drawStar(ix + 25, 191, 22, '#ffe36e'); }
  }
  // центр: раунд и таймер хода
  const cx = W / 2;
  rr(cx - 120, 14, 240, 170, 26); ctx.fillStyle = 'rgba(20,10,36,.85)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ffeec8'; ctx.font = '28px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('Раунд ' + g.round, cx, 50);
  const tl = Math.ceil(g.turnLeft), frac = g.turnLeft / DUEL.R.turnTime;
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.beginPath(); ctx.arc(cx, 112, 48, 0, 7); ctx.stroke();
  ctx.strokeStyle = tl <= 3 ? '#ff5a5a' : '#ffe08a'; ctx.beginPath(); ctx.arc(cx, 112, 48, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
  ctx.fillStyle = tl <= 3 ? '#ff8a8a' : '#fff'; ctx.font = 'bold 56px Georgia, serif'; ctx.fillText(g.over ? '—' : tl, cx, 132);
  const ml = Math.ceil(g.matchLeft); ctx.font = '24px Georgia, serif'; ctx.fillStyle = '#d9c9a8';
  ctx.fillText(`${Math.floor(ml / 60)}:${String(ml % 60).padStart(2, '0')}`, cx, 214);
  // чей ход
  if (!g.over) {
    const mine = myTurn();
    ctx.font = 'bold 34px Georgia, serif'; const t = mine ? 'Ваш ход — произнесите заклинание' : (S.mode === 'bot' ? 'Ходит бот…' : 'Ход соперника…');
    const tw = ctx.measureText(t).width + 60; rr(cx - tw / 2, 236, tw, 56, 28); ctx.fillStyle = mine ? 'rgba(120,70,10,.85)' : 'rgba(20,10,36,.75)'; ctx.fill();
    ctx.fillStyle = mine ? '#ffe08a' : '#cbbfe0'; ctx.fillText(t, cx, 275);
  }
  // баннер
  if (S.banner) {
    const b = S.banner, a = Math.min(1, b.t * 4, (b.max - b.t) * 3);
    ctx.save(); ctx.globalAlpha = Math.max(0, a); ctx.font = 'bold 52px Georgia, serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(b.text, cx, 380); ctx.fillStyle = b.color; ctx.shadowColor = b.color; ctx.shadowBlur = 20; ctx.fillText(b.text, cx, 380); ctx.restore();
  }
  // микрофон
  const mx = W - 140, my = H - 140;
  const pulse = VOICE.listening ? 1 + VOICE.level * 0.35 + Math.sin(T * 4) * 0.04 : 1;
  ctx.save(); ctx.translate(mx, my); ctx.scale(pulse, pulse);
  const gr = ctx.createRadialGradient(0, 0, 10, 0, 0, 80); gr.addColorStop(0, myTurn() ? '#ffcf6a' : '#6a5a8a'); gr.addColorStop(1, myTurn() ? '#8a4f10' : '#2a1f40');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 78, 0, 7); ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = '#ffe08a'; ctx.stroke();
  ctx.fillStyle = '#fff'; rr(-16, -42, 32, 56, 16); ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 30, 0.1, Math.PI - 0.1); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 30); ctx.lineTo(0, 46); ctx.stroke(); ctx.restore();
  if (VOICE.listening) for (let i = 0; i < 5; i++) { const hh = 14 + Math.abs(Math.sin(T * 8 + i)) * 40 * (0.3 + VOICE.level); ctx.fillStyle = '#ffe08a'; rr(mx - 170 - i * 22, my - hh / 2, 10, hh, 5); ctx.fill(); }
  BTN.mic = { x: mx - 80, y: my - 80, w: 160, h: 160, on: () => startVoice() };
  // услышанное
  if (VOICE.heardT > 0 && VOICE.heard) {
    ctx.save(); ctx.globalAlpha = Math.min(1, VOICE.heardT); ctx.font = 'italic 34px Georgia, serif'; ctx.textAlign = 'right';
    const t = '«' + VOICE.heard.slice(0, 26) + '»'; const tw = ctx.measureText(t).width + 50;
    rr(mx - 220 - tw, my - 34, tw, 64, 32); ctx.fillStyle = 'rgba(10,6,20,.8)'; ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(t, mx - 245, my + 10); ctx.restore();
  }
  // меню
  rr(30, H - 110, 80, 80, 40); ctx.fillStyle = 'rgba(20,10,36,.8)'; ctx.fill(); ctx.strokeStyle = '#c9a04a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ffe08a'; ctx.font = 'bold 44px Georgia'; ctx.textAlign = 'center'; ctx.fillText('≡', 70, H - 55);
  BTN.menu = { x: 30, y: H - 110, w: 80, h: 80, on: () => { if (confirm('Выйти из дуэли?')) toMenu(); } };
  // тестовые кнопки (включаются в настройках)
  if (S.test && !g.over) {
    const ids = Object.keys(SP); const bw = 190, gap = 12, total = ids.length * (bw + gap) - gap; let x = W / 2 - total / 2;
    for (const id of ids) {
      const s = SP[id], aff = g.players[S.you].mp >= s.cost;
      rr(x, H - 100, bw, 70, 16); ctx.fillStyle = aff ? 'rgba(20,10,36,.88)' : 'rgba(20,10,36,.45)'; ctx.fill(); ctx.strokeStyle = s.color; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = aff ? s.color : '#777'; ctx.font = 'bold 24px Georgia'; ctx.textAlign = 'center'; ctx.fillText(s.en, x + bw / 2, H - 70);
      ctx.fillStyle = '#9ec9ff'; ctx.font = '20px Georgia'; ctx.fillText(s.cost + ' MP', x + bw / 2, H - 44);
      BTN['t_' + id] = { x, y: H - 100, w: bw, h: 70, on: () => castLocal(id) };
      x += bw + gap;
    }
  }
}

renderUI();
requestAnimationFrame(frame);
