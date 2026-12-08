// Правила дуэли v0.1 (по ТЗ) — общие для сервера (Node) и клиента (тренировка с ботом).
// Поправки к ТЗ: у ходящего вторым +15 маны на старте (против преимущества первого хода); пропуск хода по таймеру — без бонуса.
(function (root) {
  'use strict';
  const R = {
    hp: 100, mp: 100, regen: 10, restBonus: 20, turnTime: 10, matchTime: 180, shield: 25, secondBonus: 15,
  };
  const SPELLS = {
    diffindo:  { cost: 15, dmg: 12, type: 'attack', ru: 'Диффиндо',  en: 'Diffindo',  color: '#ff3b4f', note: 'Слабая атака' },
    reducto:   { cost: 30, dmg: 22, type: 'attack', ru: 'Редукто',   en: 'Reducto',   color: '#ffa31a', note: 'Средняя атака' },
    confringo: { cost: 50, dmg: 35, type: 'attack', ru: 'Конфринго', en: 'Confringo', color: '#ff5a1f', note: 'Сильная атака' },
    protego:   { cost: 15, dmg: 0,  type: 'shield', ru: 'Протего',   en: 'Protego',   color: '#4fb8ff', note: 'Щит: поглощает до 25 урона и оглушение' },
    stupefy:   { cost: 65, dmg: 5,  type: 'stun',   ru: 'Ступефай',  en: 'Stupefy',   color: '#c04bff', note: 'Оглушение: соперник пропускает ход' },
    rest:      { cost: 0,  dmg: 0,  type: 'rest',   ru: 'Отдых',     en: 'Rest',      color: '#6dffb0', note: 'Пропустить ход: +20 маны' },
  };

  function newGame(first) {
    const g = {
      players: [0, 1].map(i => ({ hp: R.hp, mp: R.mp + (i !== first ? R.secondBonus : 0), shield: 0, stunned: false })),
      turn: first, round: 1, moves: 0, over: null, turnLeft: R.turnTime, matchLeft: R.matchTime, seq: 0,
    };
    return g;
  }

  // начало хода игрока g.turn: оглушённый пропускает (без маны), иначе +10 маны; щит прошлого хода исчезает
  function beginTurn(g, ev) {
    for (let guard = 0; guard < 3; guard++) {
      const p = g.players[g.turn];
      p.shield = 0;
      if (p.stunned) {
        p.stunned = false;
        ev.push({ e: 'skip', who: g.turn });
        g.turn = 1 - g.turn; g.moves++; if (g.moves % 2 === 0) g.round++;
        continue;
      }
      p.mp = Math.max(p.mp, Math.min(R.mp, p.mp + R.regen));
      break;
    }
    g.turnLeft = R.turnTime;
    ev.push({ e: 'turn', who: g.turn });
  }

  function endTurn(g, ev) {
    g.turn = 1 - g.turn; g.moves++; if (g.moves % 2 === 0) g.round++;
    beginTurn(g, ev);
  }

  function checkWin(g, ev) {
    const dead = g.players.map(p => p.hp <= 0);
    if (dead[0] || dead[1]) {
      g.over = { winner: dead[0] && dead[1] ? -1 : (dead[0] ? 1 : 0), why: 'ko' };
      ev.push({ e: 'over', winner: g.over.winner, why: 'ko' });
      return true;
    }
    return false;
  }

  // действие игрока who: возвращает { ok, ev, err }
  function act(g, who, id) {
    const ev = [];
    if (g.over) return { ok: false, err: 'over', ev };
    if (who !== g.turn) return { ok: false, err: 'not_your_turn', ev };
    const sp = SPELLS[id];
    if (!sp) return { ok: false, err: 'unknown', ev };
    const me = g.players[who], foe = g.players[1 - who];
    if (me.mp < sp.cost) { ev.push({ e: 'fizzle', who, spell: id, need: sp.cost, have: me.mp }); return { ok: false, err: 'mana', ev }; }
    me.mp -= sp.cost;
    const cast = { e: 'cast', who, spell: id, dmg: 0, absorbed: 0, stunned: false, blocked: false };
    if (sp.type === 'attack' || sp.type === 'stun') {
      let dmg = sp.dmg, absorbed = 0;
      if (foe.shield > 0) {
        absorbed = Math.min(foe.shield, dmg); dmg -= absorbed; foe.shield = 0; cast.blocked = true;
      }
      foe.hp = Math.max(0, foe.hp - dmg);
      cast.dmg = dmg; cast.absorbed = absorbed;
      if (sp.type === 'stun' && !cast.blocked) { foe.stunned = true; cast.stunned = true; }
    } else if (sp.type === 'shield') {
      me.shield = R.shield;
    } else if (sp.type === 'rest') {
      const before = me.mp; me.mp = Math.max(me.mp, Math.min(R.mp, me.mp + R.restBonus)); cast.gain = me.mp - before;
    }
    ev.push(cast);
    g.seq++;
    if (!checkWin(g, ev)) endTurn(g, ev);
    return { ok: true, ev };
  }

  // время: dt секунд; по таймеру хода — пропуск без бонуса; по таймеру боя — победа по здоровью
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
    if (g.turnLeft <= 0) {
      ev.push({ e: 'timeout', who: g.turn });
      endTurn(g, ev);
    }
    return ev;
  }

  // простой бот для тренировки
  function botMove(g, who) {
    const me = g.players[who], foe = g.players[1 - who];
    const can = id => me.mp >= SPELLS[id].cost;
    if (foe.hp <= 12 && can('diffindo') && !foe.shield) return 'diffindo';
    if (foe.hp <= 22 && can('reducto')) return 'reducto';
    if (foe.hp <= 35 && can('confringo')) return 'confringo';
    if (can('stupefy') && me.mp >= 95 && Math.random() < 0.5) return 'stupefy';
    if (foe.mp >= 50 && !me.shield && can('protego') && Math.random() < 0.35) return 'protego';
    if (can('confringo') && Math.random() < 0.55) return 'confringo';
    if (can('reducto') && Math.random() < 0.6) return 'reducto';
    if (can('diffindo')) return 'diffindo';
    return 'rest';
  }

  const API = { R, SPELLS, newGame, beginTurn, act, tick, botMove };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.DUEL = API;
})(this);
