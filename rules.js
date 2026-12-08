// Правила дуэли v0.2 — общие для сервера (Node) и клиента (тренировка с ботом).
// 15 заклинаний + отдых. Состояния: щит, горение, заморозка, слабость, обезоруживание, оглушение. Перезарядка сильных чар.
// Комбо: огонь (Инсендио, Конфринго, Бомбарда) по замороженному — «Раскол» +10 урона и заморозка снимается.
(function (root) {
  'use strict';
  const R = {
    hp: 100, mp: 100, regen: 15, restBonus: 25, turnTime: 12, matchTime: 240, secondBonus: 15,
    burnDmg: 6, burnTurns: 3, chillTax: 15, shatter: 10,
  };
  // kind: attack | shield | heal | util | rest; cd — сколько СВОИХ ходов ждать после применения
  const SPELLS = {
    diffindo:       { cost: 15, dmg: 12, kind: 'attack', ru: 'Диффиндо',        en: 'Diffindo',        color: '#ff3b4f', note: 'Режущее. Дёшево и быстро' },
    reducto:        { cost: 30, dmg: 22, kind: 'attack', ru: 'Редукто',         en: 'Reducto',         color: '#ffa31a', note: 'Взрывное. Надёжный урон' },
    confringo:      { cost: 50, dmg: 35, kind: 'attack', ru: 'Конфринго',       en: 'Confringo',       color: '#ff5a1f', note: 'Огненный шар. Огонь: +10 по замороженному', fire: true },
    bombarda:       { cost: 75, dmg: 45, kind: 'attack', ru: 'Бомбарда',        en: 'Bombarda',        color: '#d4145a', note: 'Сокрушительный взрыв. Щит держит лишь половину. Перезарядка 3 хода', cd: 3, pierce: true, fire: true },
    incendio:       { cost: 30, dmg: 8,  kind: 'attack', ru: 'Инсендио',        en: 'Incendio',        color: '#ff7a1a', note: 'Поджигает: −6 здоровья в начале 3 ходов соперника', burn: true, fire: true },
    glacius:        { cost: 30, dmg: 14, kind: 'attack', ru: 'Глациус',         en: 'Glacius',         color: '#7fdcff', note: 'Заморозка: следующее заклинание соперника дороже на 15', chill: true },
    rictusempra:    { cost: 20, dmg: 6,  kind: 'attack', ru: 'Риктусемпра',     en: 'Rictusempra',     color: '#ff8fd1', note: 'Щекотка: следующая атака соперника вдвое слабее', weak: true },
    expelliarmus:   { cost: 35, dmg: 10, kind: 'attack', ru: 'Экспеллиармус',   en: 'Expelliarmus',    color: '#ff2b2b', note: 'Обезоруживает: соперник не получит ману в свой ход. По щиту — разбивает его целиком', disarm: true, breaker: true },
    accio:          { cost: 20, dmg: 0,  kind: 'util',   ru: 'Акцио',           en: 'Accio',           color: '#5dff9a', note: 'Притягивает до 20 маны соперника к вам. Проходит сквозь щит', steal: 20 },
    stupefy:        { cost: 60, dmg: 5,  kind: 'attack', ru: 'Ступефай',        en: 'Stupefy',         color: '#c04bff', note: 'Оглушение: соперник пропускает ход. Перезарядка 3 хода', stun: true, cd: 3 },
    protego:        { cost: 15, dmg: 0,  kind: 'shield', ru: 'Протего',         en: 'Protego',         color: '#4fb8ff', note: 'Щит 25 до вашего хода. Отражает чары-эффекты', shield: 25 },
    protego_maxima: { cost: 40, dmg: 0,  kind: 'shield', ru: 'Протего Максима', en: 'Protego Maxima',  color: '#ffd24a', note: 'Щит 50 и половина поглощённого урона летит обратно. Перезарядка 2 хода', shield: 50, reflect: 0.5, cd: 2 },
    finite:         { cost: 15, dmg: 0,  kind: 'util',   ru: 'Фините',          en: 'Finite',          color: '#ffffff', note: 'Снимает с вас все проклятия и рушит щит соперника' },
    episkey:        { cost: 25, dmg: 0,  kind: 'heal',   ru: 'Эпискей',         en: 'Episkey',         color: '#8dff6a', note: 'Лечит 15 здоровья', heal: 15 },
    vulnera:        { cost: 50, dmg: 0,  kind: 'heal',   ru: 'Вулнера Санентур', en: 'Vulnera Sanentur', color: '#c6ff5a', note: 'Лечит 30 и гасит горение. Перезарядка 3 хода', heal: 30, cd: 3 },
    rest:           { cost: 0,  dmg: 0,  kind: 'rest',   ru: 'Отдых',           en: 'Rest',            color: '#6dd0ff', note: 'Пропустить ход: +25 маны и оттаять' },
  };

  function fresh(mp) { return { hp: R.hp, mp, shield: 0, reflect: 0, stunned: false, burn: 0, chill: 0, weak: false, disarmed: false, cd: {} }; }

  function newGame(first) {
    return {
      players: [0, 1].map(i => fresh(R.mp - (i === first ? R.secondBonus : 0))),   // первый ходящий начинает с 90 маны
      turn: first, round: 1, moves: 0, over: null, turnLeft: R.turnTime, matchLeft: R.matchTime, seq: 0,
    };
  }

  function cost(p, id) { return SPELLS[id].cost + (p.chill > 0 && id !== 'rest' ? R.chillTax : 0); }
  function cooldown(p, id) { return p.cd[id] || 0; }

  function checkWin(g, ev) {
    const dead = g.players.map(p => p.hp <= 0);
    if (dead[0] || dead[1]) {
      g.over = { winner: dead[0] && dead[1] ? -1 : (dead[0] ? 1 : 0), why: 'ko' };
      ev.push({ e: 'over', winner: g.over.winner, why: 'ko' });
      return true;
    }
    return false;
  }

  // начало хода g.turn: щит гаснет, перезарядки идут, горение жжёт, обезоруженный без маны, оглушённый пропускает
  function beginTurn(g, ev) {
    for (let guard = 0; guard < 3; guard++) {
      const who = g.turn, p = g.players[who];
      p.shield = 0; p.reflect = 0;
      for (const k in p.cd) if (p.cd[k] > 0) p.cd[k]--;
      if (p.burn > 0) {
        p.hp = Math.max(0, p.hp - R.burnDmg); p.burn--;
        ev.push({ e: 'burn', who, dmg: R.burnDmg, left: p.burn });
        if (checkWin(g, ev)) return;
      }
      if (p.stunned) {
        p.stunned = false; p.weak = false;
        ev.push({ e: 'skip', who });
        g.turn = 1 - g.turn; g.moves++; if (g.moves % 2 === 0) g.round++;
        continue;
      }
      if (p.disarmed) { p.disarmed = false; ev.push({ e: 'noregen', who }); }
      else p.mp = Math.max(p.mp, Math.min(R.mp, p.mp + R.regen));
      break;
    }
    g.turnLeft = R.turnTime;
    ev.push({ e: 'turn', who: g.turn });
  }

  function endTurn(g, ev) {
    const p = g.players[g.turn];
    p.weak = false;                    // щекотка действует один ход
    // заморозка: 3 → (конец хода заморозившего) 2 → (конец хода замороженного, он платит +15) 1 → (ход атакующего: можно «Раскол») 0
    for (const q of g.players) if (q.chill > 0) q.chill--;
    g.turn = 1 - g.turn; g.moves++; if (g.moves % 2 === 0) g.round++;
    beginTurn(g, ev);
  }

  // действие: { ok, ev, err }
  function act(g, who, id) {
    const ev = [];
    if (g.over) return { ok: false, err: 'over', ev };
    if (who !== g.turn) return { ok: false, err: 'not_your_turn', ev };
    const sp = SPELLS[id];
    if (!sp) return { ok: false, err: 'unknown', ev };
    const me = g.players[who], foe = g.players[1 - who];
    if (cooldown(me, id) > 0) { ev.push({ e: 'cooldown', who, spell: id, left: cooldown(me, id) }); return { ok: false, err: 'cooldown', ev }; }
    const c = cost(me, id);
    if (me.mp < c) { ev.push({ e: 'fizzle', who, spell: id, need: c, have: me.mp }); return { ok: false, err: 'mana', ev }; }
    me.mp -= c;
    if (sp.cd) me.cd[id] = sp.cd + 1;  // +1: этот ход тоже «тикает» в начале следующего своего хода
    const x = { e: 'cast', who, spell: id, dmg: 0, absorbed: 0, blocked: false, broke: false, reflected: 0, shatter: false, effects: [], heal: 0, gain: 0, stolen: 0, cleansed: [], tax: c - sp.cost };

    if (sp.kind === 'attack') {
      let dmg = sp.dmg;
      if (sp.fire && foe.chill > 0) { dmg += R.shatter; foe.chill = 0; x.shatter = true; }
      if (me.weak) { dmg = Math.ceil(dmg / 2); me.weak = false; x.weakened = true; }
      let shielded = foe.shield > 0;
      if (shielded && sp.breaker) {
        // Экспеллиармус по щиту: щит разбит целиком, урона и эффектов нет
        foe.shield = 0; foe.reflect = 0; x.blocked = true; x.broke = true; dmg = 0;
      } else if (shielded) {
        const cap = sp.pierce ? Math.floor(foe.shield / 2) : foe.shield;
        const absorbed = Math.min(cap, dmg);
        dmg -= absorbed; x.absorbed = absorbed; x.blocked = true;
        if (foe.reflect && absorbed > 0) {
          const back = Math.round(absorbed * foe.reflect);
          me.hp = Math.max(0, me.hp - back); x.reflected = back;
        }
        foe.shield = 0; foe.reflect = 0;
      }
      foe.hp = Math.max(0, foe.hp - dmg); x.dmg = dmg;
      // эффекты проходят, только если щита не было
      if (!shielded) {
        if (sp.burn) { foe.burn = R.burnTurns; x.effects.push('burn'); }
        if (sp.chill) { foe.chill = 3; x.effects.push('chill'); }
        if (sp.weak) { foe.weak = true; x.effects.push('weak'); }
        if (sp.disarm) { foe.disarmed = true; x.effects.push('disarm'); }
        if (sp.stun) { foe.stunned = true; x.effects.push('stun'); }
      }
    } else if (sp.kind === 'shield') {
      me.shield = sp.shield; me.reflect = sp.reflect || 0;
    } else if (sp.kind === 'heal') {
      const before = me.hp; me.hp = Math.min(R.hp, me.hp + sp.heal); x.heal = me.hp - before;
      if (id === 'vulnera' && me.burn) { me.burn = 0; x.cleansed.push('burn'); }
    } else if (id === 'accio') {
      const s = Math.min(sp.steal, foe.mp); foe.mp -= s; me.mp = Math.min(R.mp, me.mp + s); x.stolen = s;
    } else if (id === 'finite') {
      for (const k of ['burn', 'chill', 'weak', 'disarmed']) if (me[k]) { x.cleansed.push(k); me[k] = (k === 'burn' || k === 'chill') ? 0 : false; }
      if (foe.shield > 0) { foe.shield = 0; foe.reflect = 0; x.broke = true; }
    } else if (id === 'rest') {
      const before = me.mp; me.mp = Math.max(me.mp, Math.min(R.mp, me.mp + R.restBonus)); x.gain = me.mp - before;
      if (me.chill) { x.cleansed.push('chill'); me.chill = 0; }
    }
    ev.push(x);
    g.seq++;
    if (!checkWin(g, ev)) endTurn(g, ev);
    return { ok: true, ev };
  }

  function tick(g, dt) {
    const ev = [];
    if (g.over) return ev;
    g.matchLeft = Math.max(0, g.matchLeft - dt);
    g.turnLeft = Math.max(0, g.turnLeft - dt);
    if (g.matchLeft <= 0) {
      const [a, b] = g.players;
      const w = a.hp === b.hp ? -1 : (a.hp > b.hp ? 0 : 1);
      g.over = { winner: w, why: 'time' };
      ev.push({ e: 'over', winner: w, why: 'time' });
      return ev;
    }
    if (g.turnLeft <= 0) { ev.push({ e: 'timeout', who: g.turn }); endTurn(g, ev); }
    return ev;
  }

  // бот: оценивает каждое доступное действие и берёт лучшее (с долей случайности)
  function botMove(g, who) {
    const me = g.players[who], foe = g.players[1 - who];
    const can = id => cooldown(me, id) === 0 && me.mp >= cost(me, id);
    let best = 'rest', bestV = -1e9;
    for (const [id, sp] of Object.entries(SPELLS)) {
      if (!can(id)) continue;
      let v = 0;
      if (sp.kind === 'attack') {
        let d = sp.dmg + (sp.fire && foe.chill ? R.shatter : 0);
        if (me.weak) d = Math.ceil(d / 2);
        if (foe.shield) d = sp.breaker ? 0 : Math.max(0, d - (sp.pierce ? foe.shield / 2 : foe.shield));
        v = d * 1.2 - cost(me, id) * 0.35;
        if (d >= foe.hp) v += 200;
        if (!foe.shield) {
          if (sp.burn && !foe.burn) v += 14;
          if (sp.chill && !foe.chill) v += 8 + (foe.mp >= 50 ? 6 : 0);
          if (sp.weak) v += foe.mp >= 30 ? 9 : 2;
          if (sp.disarm) v += 7;
          if (sp.stun) v += 22;
        }
        if (sp.breaker && foe.shield) v += foe.shield * 0.8;
      } else if (sp.kind === 'shield') {
        const threat = Math.min(foe.mp + R.regen, 100) >= 50 ? 1 : 0.4;
        v = sp.shield * 0.55 * threat - sp.cost * 0.3 + (foe.mp >= 65 && !foe.cd.stupefy ? 10 : 0);
        if (me.shield) v -= 100;
      } else if (sp.kind === 'heal') {
        const miss = R.hp - me.hp; v = Math.min(sp.heal, miss) * (me.hp < 45 ? 1.6 : 0.6) - sp.cost * 0.35 + (id === 'vulnera' && me.burn ? 12 : 0);
      } else if (id === 'accio') v = Math.min(20, foe.mp) * 0.7 - 8 + (foe.mp >= 65 ? 6 : 0);
      else if (id === 'finite') v = (me.burn ? 14 : 0) + (me.chill ? 6 : 0) + (me.disarmed ? 6 : 0) + (foe.shield ? foe.shield * 0.6 : 0) - 8;
      else if (id === 'rest') v = me.mp < 30 ? 12 : (me.mp < 50 ? 4 : -20);
      v += Math.random() * 6;
      if (v > bestV) { bestV = v; best = id; }
    }
    return best;
  }

  const API = { R, SPELLS, newGame, beginTurn, act, tick, botMove, cost, cooldown };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.DUEL = API;
})(this);
