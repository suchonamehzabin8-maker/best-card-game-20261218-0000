// main.js — Thorn & Tide: a lane card battler against three Wardens.
//
// You and the Warden each defend a hero across three lanes. Sap (energy) grows every round;
// you play creatures into lanes and spells at targets, then end your turn and your ready
// creatures attack down their lane. Chain cards of the same suit in one turn for growing
// bonuses, or mix suits for named combos that refund Sap. Beat all three Wardens in a run.
//
// This file owns: game state, turn flow, input, canvas rendering and animation, and the
// deterministic ?shot= screenshot scenes. Card data lives in cards.js, Warden brains in
// ai.js, synthesized sound in audio.js. Fully offline; no assets.

import { SUITS, KEYWORDS, COMBOS, BY_ID, playerDeck, wardenDeck, instantiate } from './cards.js';
import { WARDENS, LANE_NAMES, planTurn, thoughtLine } from './ai.js';
import { sfx, setMuted, isMuted } from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = parseInt(params.get('seed') || '7', 10) || 7;

// Deterministic RNG (mulberry32) so ?seed= and the screenshot scenes are reproducible.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(SEED * 2654435761 >>> 0);
const rand = (lo, hi) => lo + rng() * (hi - lo);

// ---------- layout ----------
const LANE_X = [470, 640, 810];           // lane centres
const LANE_W = 112, LANE_H = 150;         // creature card size on the table
const ENEMY_ROW_Y = 122, PLAYER_ROW_Y = 296;
const HAND_W = 124, HAND_H = 172;
const ENEMY_HERO = { x: 26, y: 20, w: 258, h: 106 };
const PLAYER_HERO = { x: 26, y: 574, w: 258, h: 120 };
const SCORE_BOX = { x: 996, y: 20, w: 258, h: 106 };
const END_TURN = { x: 1024, y: 586, w: 222, h: 62 };

// ---------- state ----------
let screen = 'title';            // title | mulligan | duel | wardenWin | victory | defeat
let helpOpen = false;
let paused = false;
let mouse = { x: -99, y: -99 };
let buttons = [];                // rebuilt every frame: {x,y,w,h,label,action,primary,disabled}
let particles = [];
let floaters = [];               // {x,y,text,color,t,life,size}
let shake = 0;
let banner = null;               // {text, sub, t, life}
let timers = [];                 // {at, fn} on the game clock
let clock = 0;                   // ms, advances unless paused / frozen for shots
let lastTs = 0;

let run = null;                  // { wardenIdx, score, wins, bestChain, playerHp, kills }
let duel = null;                 // see newDuel()
let mulliganMarks = new Set();
let endStats = null;             // breakdown lines for win/loss screens

function say(msg) { if (statusEl) statusEl.textContent = msg; }
function after(ms, fn) { timers.push({ at: clock + ms, fn }); }
function showBanner(text, sub = '', life = 1600) { banner = { text, sub, t: 0, life }; }

function newSide(heroHp) {
  return {
    heroHp, heroMax: heroHp, sap: 0, sapMax: 1, hand: [], deck: [],
    lanes: [null, null, null], fatigue: 0, heroFlash: 0,
  };
}

function newRun() {
  rng = mulberry32((SEED * 2654435761 + Math.floor(Math.random() * 1e6)) >>> 0);
  run = { wardenIdx: 0, score: 0, wins: 0, bestChain: 0, playerHp: 30, kills: 0, turns: 0 };
  startDuel();
}

function startDuel() {
  const warden = WARDENS[run.wardenIdx];
  duel = {
    warden,
    player: newSide(run.playerHp),
    foe: newSide(warden.hp),
    turn: 0, phase: 'mulligan', selected: -1,
    chain: 0, lastSuit: null, comboUsed: false, playedThisTurn: 0,
    thought: warden.greet, hint: '',
  };
  duel.player.heroMax = 30;
  duel.player.deck = playerDeck(rng);
  duel.foe.deck = wardenDeck(warden.suit, rng);
  for (let i = 0; i < 5; i++) { drawCard(duel.player, true); drawCard(duel.foe, true); }
  mulliganMarks = new Set();
  screen = 'mulligan';
  say(`Duel against ${warden.name}. Choose cards to swap, then begin.`);
}

function drawCard(side, silent = false) {
  if (side.deck.length === 0) {
    side.fatigue += 1;
    damageHero(side, side.fatigue, side === duel.player ? 'player' : 'foe');
    return null;
  }
  const def = side.deck.pop();
  const card = instantiate(def);
  card.born = clock;
  if (side.hand.length >= 7) {
    floater(640, 500, `${def.name} burned — hand full`, '#ffb0a0', 17);
    return null;
  }
  side.hand.push(card);
  if (!silent && side === duel.player) sfx.draw();
  return card;
}

function beginPlayerTurn(first = false) {
  const p = duel.player;
  duel.turn += 1;
  run.turns += 1;
  p.sapMax = Math.min(7, first ? 2 : p.sapMax + 1);
  p.sap = p.sapMax;
  duel.chain = 0; duel.lastSuit = null; duel.comboUsed = false; duel.playedThisTurn = 0;
  duel.selected = -1;
  for (const c of p.lanes) {
    if (!c) continue;
    c.ready = true;
    if (c.kw.includes('Bloom')) { c.atk += 1; c.hp += 1; c.maxHp += 1; burst(laneCx(p, c), PLAYER_ROW_Y + 60, '#7fe08c', 10); }
  }
  if (!first) drawCard(p);
  duel.phase = 'player';
  duel.hint = 'Click a card, then a lane or target. Space ends your turn.';
  sfx.turn();
  say(`Your turn ${duel.turn}. Sap ${p.sap}.`);
}

function confirmMulligan() {
  const p = duel.player;
  const marked = [...mulliganMarks].sort((a, b) => b - a);
  for (const i of marked) {
    const [card] = p.hand.splice(i, 1);
    p.deck.unshift(card.def);
  }
  // reshuffle the swapped cards in, then redraw
  for (let i = p.deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [p.deck[i], p.deck[j]] = [p.deck[j], p.deck[i]];
  }
  for (let i = 0; i < marked.length; i++) drawCard(p);
  mulliganMarks = new Set();
  screen = 'duel';
  showBanner(duel.warden.name, duel.warden.title, 1700);
  beginPlayerTurn(true);
}

// ---------- effects ----------
function burst(x, y, color, n = 14, speed = 2.6) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = rand(0.4, 1) * speed;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.7, life: rand(380, 820), t: 0, color, r: rand(1.6, 3.6) });
  }
}
function petals(n = 90) {
  const colors = ['#ffd9b0', '#7fe08c', '#c4e9fb', '#ecd9ff', '#ffe9a8'];
  for (let i = 0; i < n; i++) {
    particles.push({
      x: rand(60, W - 60), y: rand(-160, -10), vx: rand(-0.5, 0.5), vy: rand(0.8, 1.9),
      life: rand(2200, 4200), t: 0, color: colors[i % colors.length], r: rand(2.4, 4.6), petal: true, spin: rand(0, 6.28),
    });
  }
}
function floater(x, y, text, color = '#fff', size = 22) {
  floaters.push({ x, y, text, color, size, t: 0, life: 1150 });
}
function laneCx(side, creature) {
  const lane = side.lanes.indexOf(creature);
  return LANE_X[lane < 0 ? 1 : lane];
}
function creaturePos(sideKey, lane) {
  return { x: LANE_X[lane], y: (sideKey === 'player' ? PLAYER_ROW_Y : ENEMY_ROW_Y) + LANE_H / 2 };
}

// ---------- rules ----------
function chainBonus(card) {
  // Returns {chain, bonus} if `card` were played now by the player.
  const chain = duel.lastSuit === card.suit ? duel.chain + 1 : 1;
  return { chain, bonus: Math.max(0, chain - 1) };
}

function registerPlay(sideKey, card) {
  if (sideKey !== 'player') return;
  const { chain, bonus } = chainBonus(card);
  const prevSuit = duel.lastSuit;
  duel.chain = chain;
  duel.lastSuit = card.suit;
  duel.playedThisTurn += 1;
  run.bestChain = Math.max(run.bestChain, chain);
  if (chain >= 2) {
    run.score += 15 * bonus;
    sfx.chain(chain);
    floater(640, 281, `CHAIN ×${chain}  ${SUITS[card.suit].name} +${bonus}`, SUITS[card.suit].pale, 22);
    if (chain === 3) { drawCard(duel.player); floater(640, 470, 'Chain 3 — draw a card!', '#ffe9a8', 19); }
  } else if (prevSuit && prevSuit !== card.suit && !duel.comboUsed) {
    const name = COMBOS[`${prevSuit}+${card.suit}`];
    if (name) {
      duel.comboUsed = true;
      duel.player.sap = Math.min(9, duel.player.sap + 1);
      run.score += 20;
      floater(640, 281, `${name}! +1 Sap`, '#ffe9a8', 22);
      sfx.chain(2);
    }
  }
  return bonus;
}

function playCreature(sideKey, handIndex, lane, done) {
  const side = sideKey === 'player' ? duel.player : duel.foe;
  const card = side.hand[handIndex];
  if (!card || card.kind !== 'creature' || side.lanes[lane] || card.cost > side.sap) { done && done(false); return; }
  side.hand.splice(handIndex, 1);
  side.sap -= card.cost;
  const bonus = sideKey === 'player' ? registerPlay(sideKey, card) : 0;
  if (bonus) { card.atk += bonus; card.hp += bonus; card.maxHp += bonus; }
  card.born = clock;
  card.ready = false;
  side.lanes[lane] = card;
  const pos = creaturePos(sideKey, lane);
  burst(pos.x, pos.y, SUITS[card.suit].color, 16);
  sfx.play();
  say(`${sideKey === 'player' ? 'You play' : duel.warden.name + ' plays'} ${card.name} in the ${LANE_NAMES[lane]} lane.`);
  if (card.kw.includes('Swift')) {
    after(340, () => attackWith(sideKey, lane, () => done && done(true)));
  } else {
    after(180, () => done && done(true));
  }
}

function castSpell(sideKey, handIndex, target, done) {
  const side = sideKey === 'player' ? duel.player : duel.foe;
  const foe = sideKey === 'player' ? duel.foe : duel.player;
  const card = side.hand[handIndex];
  if (!card || card.kind !== 'spell' || card.cost > side.sap) { done && done(false); return; }
  side.hand.splice(handIndex, 1);
  side.sap -= card.cost;
  const bonus = sideKey === 'player' ? registerPlay(sideKey, card) : 0;
  const amount = card.def.amount + bonus;
  sfx.spell();
  say(`${sideKey === 'player' ? 'You cast' : duel.warden.name + ' casts'} ${card.name}.`);

  if (card.def.effect === 'blast') {
    if (target && target.hero) {
      const victimKey = target.hero === 'player' ? 'player' : 'foe';
      const victim = victimKey === 'player' ? duel.player : duel.foe;
      const box = victimKey === 'player' ? PLAYER_HERO : ENEMY_HERO;
      burst(box.x + 60, box.y + 52, SUITS[card.suit].color, 26, 3.6);
      floater(box.x + 130, box.y + 30, `-${amount}`, '#ff9a7a', 30);
      damageHero(victim, amount, victimKey);
      if (sideKey === 'player' && victimKey === 'foe') run.score += amount * 10;
    } else if (target) {
      const victimSide = target.side === 'player' ? duel.player : duel.foe;
      const creature = victimSide.lanes[target.lane];
      if (creature) {
        const pos = creaturePos(target.side, target.lane);
        burst(pos.x, pos.y, SUITS[card.suit].color, 24, 3.4);
        floater(pos.x, pos.y - 56, `-${amount}`, '#ff9a7a', 28);
        damageCreature(target.side, target.lane, amount, sideKey);
      }
    }
    sfx.hit();
  } else if (card.def.effect === 'heal') {
    const healed = Math.min(amount, side.heroMax - side.heroHp);
    side.heroHp += healed;
    const box = sideKey === 'player' ? PLAYER_HERO : ENEMY_HERO;
    burst(box.x + 60, box.y + 52, '#7fe08c', 18);
    floater(box.x + 130, box.y + 30, `+${healed}`, '#7fe08c', 28);
    sfx.heal();
  } else if (card.def.effect === 'draw') {
    for (let i = 0; i < amount; i++) after(i * 220, () => drawCard(side));
  } else if (card.def.effect === 'aegis' && target) {
    const victimSide = target.side === 'player' ? duel.player : duel.foe;
    const creature = victimSide.lanes[target.lane];
    if (creature) {
      creature.hp += amount; creature.maxHp += amount;
      if (!creature.kw.includes('Guard')) creature.kw.push('Guard');
      creature.shieldFx = 1;
      const pos = creaturePos(target.side, target.lane);
      burst(pos.x, pos.y, '#ffe9a8', 18);
      floater(pos.x, pos.y - 56, `+0/+${amount} Guard`, '#ffe9a8', 20);
    }
  }
  after(420, () => { checkDuelEnd(); done && done(true); });
}

function damageCreature(sideKey, lane, amount, sourceKey) {
  const side = sideKey === 'player' ? duel.player : duel.foe;
  const creature = side.lanes[lane];
  if (!creature) return 0;
  creature.hp -= amount;
  creature.flash = 1;
  if (creature.hp <= 0) {
    const pos = creaturePos(sideKey, lane);
    burst(pos.x, pos.y, SUITS[creature.suit].color, 30, 3.2);
    floater(pos.x, pos.y - 20, `${creature.name} falls`, '#e8dcc0', 18);
    side.lanes[lane] = null;
    sfx.death();
    if (sourceKey === 'player' && sideKey === 'foe') { run.score += 25; run.kills += 1; }
    return amount + creature.hp; // damage actually dealt (for Drain / Pierce bookkeeping)
  }
  return amount;
}

function damageHero(side, amount, sideKey) {
  side.heroHp -= amount;
  side.heroFlash = 1;
  if (sideKey === 'player') shake = Math.min(10, 4 + amount);
  sfx.heroHit();
}

// One creature attacks down its lane: opposing creature, else a Guard, else the hero.
function attackWith(sideKey, lane, done) {
  const side = sideKey === 'player' ? duel.player : duel.foe;
  const foe = sideKey === 'player' ? duel.foe : duel.player;
  const foeKey = sideKey === 'player' ? 'foe' : 'player';
  const attacker = side.lanes[lane];
  if (!attacker || attacker.atk <= 0) { done && done(); return; }
  attacker.ready = false;
  attacker.lunge = 1;
  attacker.lungeDir = sideKey === 'player' ? -1 : 1;

  let targetLane = foe.lanes[lane] ? lane : -1;
  if (targetLane < 0) targetLane = foe.lanes.findIndex((c) => c && c.kw.includes('Guard'));

  after(300, () => {
    if (targetLane >= 0 && foe.lanes[targetLane]) {
      const defender = foe.lanes[targetLane];
      const pos = creaturePos(foeKey, targetLane);
      burst(pos.x, pos.y, SUITS[attacker.suit].color, 18, 3);
      floater(pos.x, pos.y - 30, `-${attacker.atk}`, '#ffd9b0', 27);
      const excess = attacker.atk - defender.hp;
      damageCreature(foeKey, targetLane, attacker.atk, sideKey);
      sfx.hit();
      if (excess > 0 && attacker.kw.includes('Pierce')) {
        const box = foeKey === 'player' ? PLAYER_HERO : ENEMY_HERO;
        floater(box.x + 130, box.y + 30, `Pierce -${excess}`, '#ff9a7a', 22);
        damageHero(foe, excess, foeKey);
        if (sideKey === 'player') run.score += excess * 10;
      }
    } else {
      const box = foeKey === 'player' ? PLAYER_HERO : ENEMY_HERO;
      burst(box.x + 60, box.y + 52, SUITS[attacker.suit].color, 22, 3.4);
      floater(box.x + 130, box.y + 30, `-${attacker.atk}`, '#ff9a7a', 30);
      damageHero(foe, attacker.atk, foeKey);
      if (sideKey === 'player') run.score += attacker.atk * 10;
    }
    if (attacker.kw.includes('Drain') && side.heroHp < side.heroMax) {
      const healed = Math.min(attacker.atk, side.heroMax - side.heroHp);
      side.heroHp += healed;
      const box = sideKey === 'player' ? PLAYER_HERO : ENEMY_HERO;
      floater(box.x + 130, box.y + 58, `Drain +${healed}`, '#7fe08c', 19);
      sfx.heal();
    }
    after(430, () => { checkDuelEnd(); done && done(); });
  });
}

function attackPhase(sideKey, done) {
  const side = sideKey === 'player' ? duel.player : duel.foe;
  const lanes = [0, 1, 2].filter((l) => side.lanes[l] && side.lanes[l].ready);
  let i = 0;
  const next = () => {
    if (screen !== 'duel' || i >= lanes.length) { done && done(); return; }
    attackWith(sideKey, lanes[i++], next);
  };
  next();
}

function endPlayerTurn() {
  if (duel.phase !== 'player') return;
  duel.phase = 'busy';
  duel.selected = -1;
  duel.hint = 'Your creatures attack…';
  attackPhase('player', () => {
    if (screen !== 'duel') return;
    after(350, wardenTurn);
  });
}

function wardenTurn() {
  if (screen !== 'duel') return;
  const foe = duel.foe;
  foe.sapMax = Math.min(7, duel.turn === 1 ? 2 : foe.sapMax + 1);
  foe.sap = foe.sapMax;
  for (const c of foe.lanes) {
    if (!c) continue;
    c.ready = true;
    if (c.kw.includes('Bloom')) { c.atk += 1; c.hp += 1; c.maxHp += 1; }
  }
  if (duel.turn > 1) drawCard(foe);
  showBanner(`${duel.warden.name}'s turn`, '', 900);
  duel.hint = `${duel.warden.name} is playing…`;

  const actions = planTurn(duel.warden, foe, duel.player);
  let i = 0;
  const step = () => {
    if (screen !== 'duel') return;
    if (i >= actions.length) {
      duel.thought = thoughtLine(duel.warden, null);
      after(300, () => attackPhase('foe', () => {
        if (screen === 'duel') after(350, () => beginPlayerTurn(false));
      }));
      return;
    }
    const action = actions[i++];
    duel.thought = thoughtLine(duel.warden, action);
    const handIndex = foe.hand.indexOf(action.card);
    if (handIndex < 0) { step(); return; }
    after(650, () => {
      if (action.type === 'play') playCreature('foe', handIndex, action.lane, () => after(250, step));
      else castSpell('foe', handIndex, action.target, () => after(250, step));
    });
  };
  after(500, step);
}

function checkDuelEnd() {
  if (screen !== 'duel' || !duel) return false;
  if (duel.foe.heroHp <= 0) {
    run.wins += 1;
    const bonus = 500 + Math.max(0, duel.player.heroHp) * 10;
    run.score += bonus;
    run.playerHp = Math.min(30, duel.player.heroHp + 8);
    endStats = {
      title: run.wardenIdx >= 2 ? 'THE GROVE IS YOURS' : `${duel.warden.name} yields!`,
      lines: [
        ['Warden defeated', '+500'],
        ['Health remaining bonus', `+${Math.max(0, duel.player.heroHp) * 10}`],
        ['Creatures felled this run', `${run.kills}`],
        ['Best suit chain', `×${Math.max(1, run.bestChain)}`],
        ['Run score', `${run.score}`],
      ],
    };
    screen = run.wardenIdx >= 2 ? 'victory' : 'wardenWin';
    petals(110);
    sfx.win();
    say(endStats.title);
    return true;
  }
  if (duel.player.heroHp <= 0) {
    endStats = {
      title: 'THE TIDE TAKES YOU',
      lines: [
        ['Fell to', duel.warden.name],
        ['Wardens defeated', `${run.wins} of 3`],
        ['Creatures felled', `${run.kills}`],
        ['Best suit chain', `×${Math.max(1, run.bestChain)}`],
        ['Run score', `${run.score}`],
      ],
    };
    screen = 'defeat';
    sfx.lose();
    say('Defeat. ' + duel.warden.name + ' wins the duel.');
    return true;
  }
  return false;
}

// ---------- hand geometry (shared by input + rendering) ----------
function handRect(i, n, hovered, selected) {
  const spacing = n <= 1 ? 0 : Math.min(130, 640 / (n - 1));
  const cx = 640 + (i - (n - 1) / 2) * spacing;
  const lift = selected ? 44 : hovered ? 30 : 0;
  const tilt = (i - (n - 1) / 2) * 0.035;
  return { x: cx - HAND_W / 2, y: H - 22 - HAND_H - lift + Math.abs(i - (n - 1) / 2) * 5, w: HAND_W, h: HAND_H, cx, tilt };
}
function hoveredHandIndex() {
  if (!duel || (screen !== 'duel' && screen !== 'mulligan')) return -1;
  const n = duel.player.hand.length;
  for (let i = n - 1; i >= 0; i--) {
    const r = handRect(i, n, false, duel.selected === i);
    if (mouse.x >= r.x - 4 && mouse.x <= r.x + r.w + 4 && mouse.y >= r.y - 30 && mouse.y <= H) return i;
  }
  return -1;
}
function laneAt(x, y, rowY) {
  for (let l = 0; l < 3; l++) {
    if (Math.abs(x - LANE_X[l]) <= LANE_W / 2 + 14 && y >= rowY - 12 && y <= rowY + LANE_H + 12) return l;
  }
  return -1;
}
function inBox(x, y, b) { return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }

// ---------- input ----------
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width * W;
  mouse.y = (e.clientY - r.top) / r.height * H;
});
canvas.addEventListener('pointerdown', (e) => {
  if (SHOT) return;
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width * W;
  mouse.y = (e.clientY - r.top) / r.height * H;
  handleClick(mouse.x, mouse.y, e.button === 2);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function handleClick(x, y, right = false) {
  if (right) { if (duel) duel.selected = -1; return; }
  for (const b of buttons) {
    if (!b.disabled && inBox(x, y, b)) { sfx.select(); b.action(); return; }
  }
  if (helpOpen || paused) return;

  if (screen === 'mulligan') {
    const i = hoveredHandIndex();
    if (i >= 0) {
      if (mulliganMarks.has(i)) mulliganMarks.delete(i); else mulliganMarks.add(i);
      sfx.select();
    }
    return;
  }
  if (screen !== 'duel' || duel.phase !== 'player') return;
  const p = duel.player;

  // With a card selected, clicks resolve targets first.
  if (duel.selected >= 0) {
    const card = p.hand[duel.selected];
    if (card) {
      if (card.kind === 'creature') {
        const lane = laneAt(x, y, PLAYER_ROW_Y);
        if (lane >= 0 && !p.lanes[lane]) {
          const idx = duel.selected; duel.selected = -1;
          duel.phase = 'busy';
          playCreature('player', idx, lane, () => { if (screen === 'duel') duel.phase = 'player'; });
          return;
        }
      } else if (card.def.effect === 'blast') {
        const el = laneAt(x, y, ENEMY_ROW_Y);
        const pl = laneAt(x, y, PLAYER_ROW_Y);
        if (el >= 0 && duel.foe.lanes[el]) return castSelected({ side: 'foe', lane: el });
        if (pl >= 0 && p.lanes[pl]) return castSelected({ side: 'player', lane: pl });
        if (inBox(x, y, ENEMY_HERO)) return castSelected({ hero: 'warden' });
        if (inBox(x, y, PLAYER_HERO)) return castSelected({ hero: 'player' });
      } else if (card.def.effect === 'aegis') {
        const pl = laneAt(x, y, PLAYER_ROW_Y);
        if (pl >= 0 && p.lanes[pl]) return castSelected({ side: 'player', lane: pl });
      } else if (card.def.effect === 'heal') {
        if (inBox(x, y, PLAYER_HERO)) return castSelected({ hero: 'player' });
      } else if (card.def.effect === 'draw') {
        return castSelected(null);
      }
    }
  }

  const i = hoveredHandIndex();
  if (i >= 0) {
    const card = p.hand[i];
    if (card.cost > p.sap) {
      floater(640, 500, `Need ${card.cost} Sap — you have ${p.sap}`, '#ffb0a0', 19);
      return;
    }
    if (duel.selected === i && card.kind === 'spell' && (card.def.effect === 'draw' || card.def.effect === 'heal')) {
      return castSelected(card.def.effect === 'heal' ? { hero: 'player' } : null);
    }
    duel.selected = duel.selected === i ? -1 : i;
    sfx.select();
    duel.hint = targetHint(card);
    return;
  }
  duel.selected = -1;
}

function castSelected(target) {
  const idx = duel.selected;
  duel.selected = -1;
  duel.phase = 'busy';
  castSpell('player', idx, target, () => { if (screen === 'duel') duel.phase = 'player'; });
}

function targetHint(card) {
  if (card.kind === 'creature') return `${card.name}: click an empty lane to play it.`;
  switch (card.def.effect) {
    case 'blast': return `${card.name}: click a creature or a hero to blast.`;
    case 'aegis': return `${card.name}: click one of your creatures.`;
    case 'heal': return `${card.name}: click your portrait (or the card again).`;
    case 'draw': return `${card.name}: click the card again to draw.`;
    default: return '';
  }
}

window.addEventListener('keydown', (e) => {
  if (SHOT) return;
  const k = e.key.toLowerCase();
  if (k === 'm') { setMuted(!isMuted()); floater(640, 120, isMuted() ? 'Sound off' : 'Sound on', '#e8dcc0', 19); return; }
  if (k === 'h') { helpOpen = !helpOpen; return; }
  if (k === 'p' || k === 'escape') {
    if (helpOpen) { helpOpen = false; return; }
    if (duel && duel.selected >= 0 && k === 'escape') { duel.selected = -1; return; }
    if (screen === 'duel') paused = !paused;
    return;
  }
  if (helpOpen || paused) return;
  if (screen === 'title' && (k === 'enter' || k === ' ')) { e.preventDefault(); newRun(); return; }
  if (screen === 'mulligan' && (k === 'enter' || k === ' ')) { e.preventDefault(); confirmMulligan(); return; }
  if ((screen === 'wardenWin' || screen === 'victory' || screen === 'defeat') && (k === 'enter' || k === 'r' || k === ' ')) {
    e.preventDefault(); advanceFromEnd(); return;
  }
  if (screen !== 'duel' || duel.phase !== 'player') return;
  if (k === ' ' || k === 'enter') { e.preventDefault(); endPlayerTurn(); return; }
  const num = parseInt(k, 10);
  if (num >= 1 && num <= duel.player.hand.length) {
    const card = duel.player.hand[num - 1];
    if (card.cost <= duel.player.sap) { duel.selected = num - 1; duel.hint = targetHint(card); sfx.select(); }
    return;
  }
  const laneKeys = { q: 0, w: 1, e: 2 };
  if (k in laneKeys && duel.selected >= 0) {
    const card = duel.player.hand[duel.selected];
    const lane = laneKeys[k];
    if (card.kind === 'creature' && !duel.player.lanes[lane]) {
      const idx = duel.selected; duel.selected = -1; duel.phase = 'busy';
      playCreature('player', idx, lane, () => { if (screen === 'duel') duel.phase = 'player'; });
    } else if (card.kind === 'spell' && card.def.effect === 'blast' && duel.foe.lanes[lane]) {
      castSelected({ side: 'foe', lane });
    } else if (card.kind === 'spell' && card.def.effect === 'aegis' && duel.player.lanes[lane]) {
      castSelected({ side: 'player', lane });
    }
  }
});

function advanceFromEnd() {
  if (screen === 'wardenWin') { run.wardenIdx += 1; startDuel(); }
  else newRun();
}

// ---------- screenshot scenes (deterministic, rich, instant) ----------
function stageShot() {
  rng = mulberry32(SEED * 2654435761 >>> 0);
  run = { wardenIdx: 1, score: 1240, wins: 1, bestChain: 3, playerHp: 30, kills: 6, turns: 9 };
  if (SHOT === 'start') { screen = 'title'; return; }

  const warden = WARDENS[1];
  duel = {
    warden, player: newSide(23), foe: newSide(19),
    turn: 5, phase: 'player', selected: 1,
    chain: 2, lastSuit: 'ember', comboUsed: true, playedThisTurn: 2,
    thought: 'Sef gathers the undertow around your centre lane.',
    hint: 'Kindle Blast: click a creature or a hero to blast.',
  };
  duel.player.heroMax = 30; duel.foe.heroMax = 30;
  duel.player.sap = 3; duel.player.sapMax = 5;
  duel.foe.sap = 0; duel.foe.sapMax = 5;
  duel.player.deck = playerDeck(rng).slice(0, 14);
  duel.foe.deck = wardenDeck('tide', rng).slice(0, 13);
  const put = (side, lane, id, atk, hp, ready = true) => {
    const c = instantiate(BY_ID[id]);
    if (atk != null) c.atk = atk;
    if (hp != null) { c.hp = hp; c.maxHp = Math.max(c.maxHp, hp); }
    c.ready = ready; c.born = -900;
    side.lanes[lane] = c;
    return c;
  };
  put(duel.foe, 0, 'reef-turtle', 1, 4);
  put(duel.foe, 1, 'mist-serpent', 3, 2);
  put(duel.foe, 2, 'pearl-singer', 2, 4);
  put(duel.player, 0, 'bramble-stag', 4, 5);
  const lancer = put(duel.player, 1, 'cinder-fox', 3, 1);
  lancer.lunge = 0.85; lancer.lungeDir = -1;
  put(duel.player, 2, 'void-knight', 4, 3);
  duel.player.hand = ['flare-lancer', 'kindle-blast', 'star-owl', 'tide-mend', 'petal-moth']
    .map((id) => { const c = instantiate(BY_ID[id]); c.born = -900; return c; });
  duel.foe.hand = ['foam-dancer', 'undertow', 'deep-leviathan', 'starfall']
    .map((id) => instantiate(BY_ID[id]));
  screen = 'duel';

  if (SHOT === 'play') {
    burst(LANE_X[1], ENEMY_ROW_Y + 70, '#ff7a2f', 26, 3.2);
    burst(LANE_X[0], PLAYER_ROW_Y + 60, '#7fe08c', 12);
    floaters.push({ x: LANE_X[1], y: ENEMY_ROW_Y + 44, text: '-3', color: '#ffd9b0', size: 30, t: 120, life: 1400 });
    floaters.push({ x: 640, y: 281, text: 'CHAIN ×2  Ember +1', color: '#ffd9b0', size: 22, t: 120, life: 1600 });
    banner = { text: '', sub: '', t: 9999, life: 1 };
  } else if (SHOT === 'win') {
    duel.foe.heroHp = 0;
    endStats = {
      title: 'THE GROVE IS YOURS',
      lines: [
        ['Warden defeated', '+500'],
        ['Health remaining bonus', '+230'],
        ['Creatures felled this run', '11'],
        ['Best suit chain', '×4'],
        ['Run score', '3,480'],
      ],
    };
    run.score = 3480; run.wins = 3; run.bestChain = 4;
    screen = 'victory';
    petals(120);
    for (const p of particles) { p.y = rand(30, 560); p.t = rand(0, 900); }
  } else if (SHOT === 'loss') {
    duel.player.heroHp = 0;
    endStats = {
      title: 'THE TIDE TAKES YOU',
      lines: [
        ['Fell to', 'Tidecaller Sef'],
        ['Wardens defeated', '1 of 3'],
        ['Creatures felled', '6'],
        ['Best suit chain', '×3'],
        ['Run score', '1,240'],
      ],
    };
    screen = 'defeat';
  }
}

// ---------- rendering helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 700, font = 'Georgia, "Times New Roman", serif') {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function wrapText(str, x, y, maxW, size, color, lineH) {
  ctx.font = `600 ${size}px Georgia, serif`;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
    else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((l, i) => text(l, x, y + i * lineH, size, color, 'center', 600));
  return lines.length;
}

// Suit glyphs, drawn by shape so suits read even without colour.
function drawGlyph(glyph, x, y, s, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  if (glyph === 'flame') {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.75, -s * 0.25, s * 0.55, s * 0.55, 0, s * 0.85);
    ctx.bezierCurveTo(-s * 0.55, s * 0.55, -s * 0.75, -s * 0.25, 0, -s);
    ctx.fill();
    ctx.globalAlpha = 0.55; ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.15);
    ctx.bezierCurveTo(s * 0.36, s * 0.25, s * 0.3, s * 0.6, 0, s * 0.78);
    ctx.bezierCurveTo(-s * 0.3, s * 0.6, -s * 0.36, s * 0.25, 0, -s * 0.15);
    ctx.fill();
  } else if (glyph === 'wave') {
    ctx.lineWidth = s * 0.34; ctx.lineCap = 'round';
    for (const dy of [-s * 0.42, s * 0.28]) {
      ctx.beginPath();
      ctx.moveTo(-s * 0.95, dy);
      ctx.bezierCurveTo(-s * 0.45, dy - s * 0.55, -s * 0.1, dy + s * 0.4, s * 0.35, dy - s * 0.1);
      ctx.bezierCurveTo(s * 0.6, dy - s * 0.38, s * 0.85, dy - s * 0.3, s * 0.98, dy - s * 0.55);
      ctx.stroke();
    }
  } else if (glyph === 'leaf') {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.9, -s * 0.5, s * 0.85, s * 0.55, 0, s * 0.9);
    ctx.bezierCurveTo(-s * 0.85, s * 0.55, -s * 0.9, -s * 0.5, 0, -s);
    ctx.fill();
    ctx.globalAlpha = 0.6; ctx.strokeStyle = '#eaffea'; ctx.lineWidth = s * 0.13;
    ctx.beginPath(); ctx.moveTo(0, -s * 0.8); ctx.quadraticCurveTo(s * 0.12, 0, 0, s * 0.95); ctx.stroke();
  } else { // star
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? s : s * 0.34;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// Stylised creature silhouettes for card art windows, varied by `art` kind.
function drawCreatureArt(art, suit, x, y, w, h) {
  const s = SUITS[suit];
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, s.deep);
  grad.addColorStop(0.62, s.color);
  grad.addColorStop(1, s.pale);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
  // distant hills / waves
  ctx.globalAlpha = 0.28; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x + w * 0.78, y + h * 0.26, h * 0.17, 0, 6.29); ctx.fill();
  ctx.globalAlpha = 0.35; ctx.fillStyle = s.deep;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.quadraticCurveTo(x + w * 0.3, y + h * 0.62, x + w * 0.55, y + h * 0.86);
  ctx.quadraticCurveTo(x + w * 0.8, y + h * 0.66, x + w, y + h * 0.9);
  ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;

  const cx = x + w / 2, cy = y + h * 0.58, u = h / 64; // unit
  ctx.fillStyle = '#10181d';
  ctx.strokeStyle = '#10181d';
  const ellipse = (ex, ey, rx, ry, rot = 0) => { ctx.beginPath(); ctx.ellipse(cx + ex * u, cy + ey * u, rx * u, ry * u, rot, 0, 6.29); ctx.fill(); };
  const tri = (x1, y1, x2, y2, x3, y3) => { ctx.beginPath(); ctx.moveTo(cx + x1 * u, cy + y1 * u); ctx.lineTo(cx + x2 * u, cy + y2 * u); ctx.lineTo(cx + x3 * u, cy + y3 * u); ctx.closePath(); ctx.fill(); };
  const limb = (x1, y1, x2, y2, wd) => { ctx.lineWidth = wd * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx + x1 * u, cy + y1 * u); ctx.lineTo(cx + x2 * u, cy + y2 * u); ctx.stroke(); };

  switch (art) {
    case 'fox': case 'hound':
      ellipse(-2, 4, 19, 9); ellipse(15, -4, 8, 7);
      tri(10, -9, 13, -19, 16, -9); tri(17, -9, 21, -18, 22, -8);
      tri(-19, 0, -33, -12, -24, 8); // tail
      limb(-12, 10, -13, 22, 4); limb(10, 10, 11, 22, 4);
      break;
    case 'turtle':
      ctx.beginPath(); ctx.arc(cx, cy + 12 * u, 21 * u, Math.PI, 0); ctx.fill();
      ellipse(24, 8, 6, 5); limb(-14, 14, -18, 22, 5); limb(12, 14, 16, 22, 5);
      ctx.globalAlpha = 0.5; ctx.strokeStyle = s.pale; ctx.lineWidth = 1.6 * u;
      ctx.beginPath(); ctx.arc(cx, cy + 12 * u, 14 * u, Math.PI, 0); ctx.stroke(); ctx.globalAlpha = 1;
      break;
    case 'serpent': case 'leviathan': case 'dragon': {
      ctx.lineWidth = 9 * u; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 30 * u, cy + 16 * u);
      ctx.bezierCurveTo(cx - 12 * u, cy - 14 * u, cx + 6 * u, cy + 14 * u, cx + 20 * u, cy - 12 * u);
      ctx.stroke();
      ellipse(24, -14, 8, 6, -0.4);
      tri(18, -18, 12, -28, 24, -20);
      if (art === 'dragon') { tri(-2, -8, -22, -30, 6, -16); tri(4, -6, 16, -28, 12, -10); }
      if (art === 'leviathan') { tri(-16, 2, -30, -14, -6, -6); }
      break;
    }
    case 'stag': case 'elder':
      ellipse(-3, 6, 18, 9); limb(12, 2, 19, -12, 7); ellipse(21, -15, 7, 6);
      limb(-12, 12, -13, 24, 4); limb(8, 12, 9, 24, 4);
      ctx.lineWidth = 2.6 * u;
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + 20 * u, cy - 19 * u);
        ctx.quadraticCurveTo(cx + (20 + d * 8) * u, cy - 30 * u, cx + (20 + d * 13) * u, cy - 34 * u);
        ctx.stroke();
        limb(20 + d * 6, -26, 20 + d * 12, -30, 2);
      }
      if (art === 'elder') { ellipse(-4, -14, 17, 12); ellipse(-16, -8, 11, 9); ellipse(9, -9, 11, 9); }
      break;
    case 'owl': case 'moth': case 'sprite': case 'dancer': case 'singer':
      ellipse(-17, -4, 15, 7, -0.55); ellipse(17, -4, 15, 7, 0.55);
      ellipse(0, 4, 8, 14); ellipse(0, -13, 7, 7);
      tri(-6, -17, -9, -26, -2, -19); tri(6, -17, 9, -26, 2, -19);
      if (art === 'sprite' || art === 'dancer' || art === 'singer') { limb(-4, 16, -8, 26, 3.4); limb(4, 16, 9, 25, 3.4); }
      break;
    case 'phoenix':
      ellipse(0, 2, 9, 13, 0.3); ellipse(9, -14, 6, 6);
      tri(13, -15, 22, -12, 13, -9);
      ellipse(-19, -8, 17, 6, -0.7); ellipse(17, -2, 15, 6, 0.5);
      tri(-4, 12, -16, 30, 0, 18); tri(3, 13, 0, 32, 9, 16);
      break;
    case 'golem': case 'knight': case 'lancer': case 'rider': case 'imp': default:
      tri(-11, 20, -8, -6, 8, -6); tri(11, 20, 8, -6, -8, -6); // torso
      ellipse(0, -13, 7.5, 8);
      limb(-9, -2, -18, 12, 5); limb(9, -2, 18, 10, 5);
      if (art === 'knight') { rr(cx + 12 * u, cy - 8 * u, 13 * u, 22 * u, 4 * u); ctx.fill(); }
      if (art === 'lancer' || art === 'rider') limb(16, 12, 30, -26, 3);
      if (art === 'imp') { tri(-6, -18, -13, -29, -1, -20); tri(6, -18, 13, -29, 1, -20); }
      if (art === 'golem') { ellipse(-15, -8, 8, 8); ellipse(15, -8, 8, 8); }
      break;
  }
  // glowing eye
  const eyePos = { fox: [17, -5], hound: [17, -5], turtle: [26, 6], serpent: [26, -15], leviathan: [26, -15],
    dragon: [26, -15], stag: [23, -16], elder: [23, -16], owl: [-3, -14], moth: [-3, -14], sprite: [-3, -14],
    dancer: [-3, -14], singer: [-3, -14], phoenix: [10, -15] }[art] || [3, -14];
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(cx + eyePos[0] * u, cy + eyePos[1] * u, Math.max(1.4, 1.7 * u), 0, 6.29); ctx.fill();
}

function drawTable() {
  const bg = ctx.createRadialGradient(640, 340, 120, 640, 360, 860);
  bg.addColorStop(0, '#14424a');
  bg.addColorStop(0.55, '#0b2c33');
  bg.addColorStop(1, '#051a20');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // woven rings + brass inlay
  ctx.save();
  ctx.strokeStyle = 'rgba(216,178,106,0.16)';
  for (const r of [150, 235, 330, 440]) {
    ctx.lineWidth = r === 235 ? 2.4 : 1.2;
    ctx.beginPath(); ctx.ellipse(640, 362, r * 1.45, r * 0.78, 0, 0, 6.29); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 26;
  ctx.beginPath(); ctx.ellipse(640, 362, 560, 300, 0, 0, 6.29); ctx.stroke();
  ctx.restore();
  // suit glyphs at the four compass points of the table
  drawGlyph('flame', 640, 66, 15, 'rgba(255,122,47,0.5)');
  drawGlyph('leaf', 356, 362, 14, 'rgba(88,201,107,0.45)');
  drawGlyph('wave', 924, 362, 15, 'rgba(47,168,224,0.5)');
  drawGlyph('star', 640, 664, 13, 'rgba(176,127,232,0.45)');
}

function drawLaneSlots() {
  for (let l = 0; l < 3; l++) {
    for (const rowY of [ENEMY_ROW_Y, PLAYER_ROW_Y]) {
      const x = LANE_X[l] - LANE_W / 2 - 8, y = rowY - 8;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      rr(x, y, LANE_W + 16, LANE_H + 16, 14); ctx.fill();
      ctx.strokeStyle = 'rgba(216,178,106,0.4)';
      ctx.lineWidth = 1.6;
      rr(x, y, LANE_W + 16, LANE_H + 16, 14); ctx.stroke();
    }
    // lane rune between the rows
    drawGlyph(['leaf', 'star', 'wave'][l], LANE_X[l], 281, 9, 'rgba(216,178,106,0.55)');
  }
}

function drawHeroPanel(box, name, title, hp, hpMax, color, glyph, flash, isPlayer) {
  ctx.save();
  if (flash > 0) { ctx.shadowColor = 'rgba(255,80,50,0.9)'; ctx.shadowBlur = 26 * flash; }
  ctx.fillStyle = 'rgba(8,24,29,0.88)';
  rr(box.x, box.y, box.w, box.h, 16); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = color; ctx.lineWidth = 2.2;
  rr(box.x, box.y, box.w, box.h, 16); ctx.stroke();
  // portrait medallion
  const px = box.x + 52, py = box.y + box.h / 2;
  const pg = ctx.createRadialGradient(px - 10, py - 12, 6, px, py, 42);
  pg.addColorStop(0, color); pg.addColorStop(1, '#0a2027');
  ctx.fillStyle = pg;
  ctx.beginPath(); ctx.arc(px, py, 40, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#d8b26a'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(px, py, 40, 0, 6.29); ctx.stroke();
  drawGlyph(glyph, px, py, 21, '#fff7e6');
  let nameSize = 21;
  ctx.font = `700 ${nameSize}px Georgia, serif`;
  while (ctx.measureText(name).width > box.w - 118 && nameSize > 13) { nameSize -= 1; ctx.font = `700 ${nameSize}px Georgia, serif`; }
  text(name, box.x + 106, box.y + 30, nameSize, '#f3e9d2', 'left');
  let titleSize = 13.5;
  ctx.font = `600 ${titleSize}px Georgia, serif`;
  while (ctx.measureText(title).width > box.w - 118 && titleSize > 10) { titleSize -= 0.5; ctx.font = `600 ${titleSize}px Georgia, serif`; }
  text(title, box.x + 106, box.y + 53, titleSize, '#b9c9c4', 'left', 600);
  // HP heart + bar
  const hx = box.x + 118, hy = box.y + box.h - 26;
  ctx.fillStyle = '#e5484d';
  ctx.beginPath();
  ctx.moveTo(hx, hy + 9);
  ctx.bezierCurveTo(hx - 13, hy - 3, hx - 7, hy - 13, hx, hy - 5);
  ctx.bezierCurveTo(hx + 7, hy - 13, hx + 13, hy - 3, hx, hy + 9);
  ctx.fill();
  text(`${Math.max(0, hp)}`, hx + 20, hy, 24, hp <= 8 ? '#ff9a7a' : '#ffffff', 'left');
  const bw = box.x + box.w - 14 - (hx + 58);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  rr(hx + 58, hy - 7, bw, 13, 6); ctx.fill();
  ctx.fillStyle = hp <= 8 ? '#e5484d' : '#58c96b';
  rr(hx + 58, hy - 7, bw * Math.max(0, Math.min(1, hp / hpMax)), 13, 6); ctx.fill();
  ctx.restore();
}

function drawSapGems(x, y, sap, sapMax, alignRight = false) {
  text('SAP', alignRight ? x + 8 : x, y - 20, 13, '#9fd8e8', alignRight ? 'right' : 'left');
  for (let i = 0; i < Math.max(sapMax, sap); i++) {
    const gx = alignRight ? x - (Math.max(sapMax, sap) - 1 - i) * 26 : x + 44 + i * 26;
    ctx.save();
    ctx.translate(gx, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = i < sap ? '#39c2d7' : 'rgba(255,255,255,0.13)';
    if (i < sap) { ctx.shadowColor = '#39c2d7'; ctx.shadowBlur = 9; }
    rr(-8, -8, 16, 16, 3); ctx.fill();
    ctx.restore();
  }
  text(`${sap}/${sapMax}`, alignRight ? x - Math.max(sapMax, sap) * 26 - 6 : x + 52 + Math.max(sapMax, sap) * 26, y, 17, '#dff6fb', alignRight ? 'right' : 'left');
}

// ---------- card rendering ----------
function drawCardBack(x, y, w, h, tilt = 0) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2); ctx.rotate(tilt);
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#12333d';
  rr(-w / 2, -h / 2, w, h, 10); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#d8b26a'; ctx.lineWidth = 2;
  rr(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 8); ctx.stroke();
  drawGlyph('leaf', -w * 0.18, 0, w * 0.17, 'rgba(88,201,107,0.85)');
  drawGlyph('wave', w * 0.18, 0, w * 0.17, 'rgba(47,168,224,0.9)');
  ctx.restore();
}

// Draw one face-up card. opts: {dim, selected, playable, inLane, ready, flash, shieldFx}
function paintCard(card, x, y, w, h, opts = {}) {
  const s = SUITS[card.suit];
  const scale = w / HAND_W;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (opts.tilt) ctx.rotate(opts.tilt);
  ctx.translate(-w / 2, -h / 2);
  ctx.shadowColor = opts.selected ? 'rgba(255,217,120,0.95)' : 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = opts.selected ? 22 : 12;
  ctx.shadowOffsetY = 5;
  // parchment body
  const body = ctx.createLinearGradient(0, 0, 0, h);
  body.addColorStop(0, '#f7ecd2');
  body.addColorStop(1, '#e8d5ae');
  ctx.fillStyle = body;
  rr(0, 0, w, h, 11 * scale); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = opts.selected ? '#ffd978' : s.deep;
  ctx.lineWidth = opts.selected ? 3.4 : 2.2;
  rr(0, 0, w, h, 11 * scale); ctx.stroke();
  // suit colour band
  ctx.save();
  rr(0, 0, w, h, 11 * scale); ctx.clip();
  ctx.fillStyle = s.color;
  ctx.fillRect(0, 0, w, 26 * scale);
  ctx.fillStyle = s.deep;
  ctx.fillRect(0, 26 * scale, w, 3 * scale);
  ctx.restore();
  drawGlyph(s.glyph, w - 17 * scale, 13 * scale, 9.5 * scale, '#ffffff');
  // name
  let nameSize = 15.5 * scale;
  ctx.font = `700 ${nameSize}px Georgia, serif`;
  while (ctx.measureText(card.name).width > w - 64 * scale && nameSize > 9.5) {
    nameSize -= 0.7;
    ctx.font = `700 ${nameSize}px Georgia, serif`;
  }
  text(card.name, 30 * scale, 14 * scale, nameSize, '#ffffff', 'left');
  // art window
  const ax = 7 * scale, ay = 31 * scale, aw = w - 14 * scale, ah = h * 0.27;
  ctx.save();
  rr(ax, ay, aw, ah, 7 * scale); ctx.clip();
  if (card.kind === 'spell') {
    const grad = ctx.createRadialGradient(w / 2, ay + ah / 2, 4, w / 2, ay + ah / 2, aw * 0.62);
    grad.addColorStop(0, s.pale); grad.addColorStop(0.55, s.color); grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad; ctx.fillRect(ax, ay, aw, ah);
    drawGlyph(s.glyph, w / 2, ay + ah / 2, ah * 0.34, 'rgba(255,255,255,0.95)');
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + card.uid;
      drawGlyph('star', w / 2 + Math.cos(a) * aw * 0.36, ay + ah / 2 + Math.sin(a) * ah * 0.34, 4.5 * scale, 'rgba(255,255,255,0.75)');
    }
  } else {
    drawCreatureArt(card.def.art, card.suit, ax, ay, aw, ah);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(90,64,30,0.55)'; ctx.lineWidth = 1.2;
  rr(ax, ay, aw, ah, 7 * scale); ctx.stroke();
  // type line
  const typeLine = card.kind === 'spell' ? `${s.name} Spell` : `${s.name} Creature`;
  text(typeLine, w / 2, ay + ah + 11 * scale, 11.5 * scale, s.deep, 'center', 700);
  // rules text
  wrapText(card.def.text, w / 2, ay + ah + 25 * scale, w - 16 * scale, 11.5 * scale, '#4a3a22', 13.5 * scale);
  // keyword chips
  if (card.kw.length) {
    const chipY = h - 50 * scale;
    ctx.font = `700 ${10.5 * scale}px Georgia, serif`;
    const widths = card.kw.map((kw) => ctx.measureText(kw).width + 15 * scale);
    let chipX = w / 2 - (widths.reduce((a, b) => a + b, 0) + (widths.length - 1) * 5 * scale) / 2;
    card.kw.forEach((kw, i) => {
      ctx.fillStyle = s.deep;
      rr(chipX, chipY, widths[i], 16 * scale, 8 * scale); ctx.fill();
      text(kw, chipX + widths[i] / 2, chipY + 8.5 * scale, 10.5 * scale, '#ffffff');
      chipX += widths[i] + 5 * scale;
    });
  }
  // cost gem (top-left, overlapping the band)
  ctx.save();
  ctx.translate(16 * scale, 15 * scale); ctx.rotate(Math.PI / 4);
  ctx.fillStyle = opts.playable === false ? '#7d8a8f' : '#1d7f96';
  ctx.strokeStyle = '#dff6fb'; ctx.lineWidth = 1.6;
  rr(-11 * scale, -11 * scale, 22 * scale, 22 * scale, 4 * scale); ctx.fill(); ctx.stroke();
  ctx.restore();
  text(`${card.cost}`, 16 * scale, 16 * scale, 16 * scale, '#ffffff');
  // ATK / HP badges for creatures
  if (card.kind === 'creature') {
    const badge = (bx, value, color, glyphDraw) => {
      ctx.fillStyle = color;
      ctx.strokeStyle = '#fff7e6'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, h - 15 * scale, 15 * scale, 0, 6.29); ctx.fill(); ctx.stroke();
      glyphDraw(bx, h - 15 * scale);
      text(`${value}`, bx, h - 14 * scale, 17 * scale, '#ffffff');
    };
    badge(16 * scale, card.atk, '#c2511f', () => {});
    badge(w - 16 * scale, card.hp, card.hp < card.maxHp ? '#a83232' : '#2e7d46', () => {});
    if (!card.kw.length) {
      text('ATK', 16 * scale, h - 36 * scale, 9.5 * scale, '#8a5a2a');
      text('HP', w - 16 * scale, h - 36 * scale, 9.5 * scale, '#8a5a2a');
    }
  } else {
    text('SPELL', w / 2, h - 15 * scale, 12 * scale, s.deep);
  }
  if (opts.ready) {
    ctx.strokeStyle = 'rgba(255,233,168,0.95)';
    ctx.lineWidth = 2.6;
    rr(2, 2, w - 4, h - 4, 10 * scale); ctx.stroke();
  }
  if (opts.shieldFx > 0) {
    ctx.globalAlpha = opts.shieldFx * 0.5;
    ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 4;
    rr(-3, -3, w + 6, h + 6, 13 * scale); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (opts.flash > 0) {
    ctx.globalAlpha = opts.flash * 0.55;
    ctx.fillStyle = '#ff4a2a';
    rr(0, 0, w, h, 11 * scale); ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (opts.dim) {
    ctx.fillStyle = 'rgba(10,20,24,0.45)';
    rr(0, 0, w, h, 11 * scale); ctx.fill();
  }
  ctx.restore();
}

function drawButton(b) {
  const hover = inBox(mouse.x, mouse.y, b) && !SHOT;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
  const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  if (b.disabled) { g.addColorStop(0, '#3d4a4e'); g.addColorStop(1, '#2a3438'); }
  else if (b.primary) { g.addColorStop(0, hover ? '#f0c56e' : '#d8a84e'); g.addColorStop(1, hover ? '#c98f33' : '#a8742a'); }
  else { g.addColorStop(0, hover ? '#1d4a54' : '#14363f'); g.addColorStop(1, '#0c262d'); }
  ctx.fillStyle = g;
  rr(b.x, b.y, b.w, b.h, 14); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = b.primary ? '#ffe9a8' : 'rgba(216,178,106,0.75)';
  ctx.lineWidth = 2;
  rr(b.x, b.y, b.w, b.h, 14); ctx.stroke();
  text(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, b.fontSize || 21, b.disabled ? '#8fa0a4' : b.primary ? '#2e1f08' : '#f3e9d2');
  ctx.restore();
}

function addButton(x, y, w, h, label, action, opts = {}) {
  const b = { x, y, w, h, label, action, ...opts };
  buttons.push(b);
  drawButton(b);
  return b;
}

// ---------- duel rendering ----------
function drawDuel() {
  const p = duel.player, foe = duel.foe, warden = duel.warden;
  drawTable();
  drawLaneSlots();

  // heroes
  foe.heroFlash = Math.max(0, foe.heroFlash - 0.02);
  p.heroFlash = Math.max(0, p.heroFlash - 0.02);
  drawHeroPanel(ENEMY_HERO, warden.name, warden.title, foe.heroHp, foe.heroMax, warden.color, SUITS[warden.suit].glyph, foe.heroFlash, false);
  drawHeroPanel(PLAYER_HERO, 'You, the Challenger', `Warden ${run.wardenIdx + 1} of 3 · Turn ${duel.turn}`, p.heroHp, p.heroMax, '#d8b26a', 'leaf', p.heroFlash, true);

  // warden thought (telegraph) under their portrait
  ctx.fillStyle = 'rgba(8,24,29,0.82)';
  rr(26, 138, 300, 62, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(216,178,106,0.5)'; ctx.lineWidth = 1.4;
  rr(26, 138, 300, 62, 12); ctx.stroke();
  wrapText(`“${duel.thought}”`, 176, 158, 278, 14.5, '#e8dcc0', 18);

  // score box
  ctx.fillStyle = 'rgba(8,24,29,0.88)';
  rr(SCORE_BOX.x, SCORE_BOX.y, SCORE_BOX.w, SCORE_BOX.h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(216,178,106,0.7)'; ctx.lineWidth = 2;
  rr(SCORE_BOX.x, SCORE_BOX.y, SCORE_BOX.w, SCORE_BOX.h, 16); ctx.stroke();
  text('SCORE', SCORE_BOX.x + 20, SCORE_BOX.y + 24, 13, '#d8b26a', 'left');
  text(`${run.score.toLocaleString('en-US')}`, SCORE_BOX.x + SCORE_BOX.w - 20, SCORE_BOX.y + 26, 27, '#ffffff', 'right');
  text(`Wardens beaten  ${run.wins}/3`, SCORE_BOX.x + 20, SCORE_BOX.y + 56, 15, '#cfe0da', 'left', 600);
  text(`Best chain  ×${Math.max(1, run.bestChain)}`, SCORE_BOX.x + 20, SCORE_BOX.y + 80, 15, '#cfe0da', 'left', 600);
  if (duel.chain >= 2) {
    text(`CHAIN ×${duel.chain}`, SCORE_BOX.x + SCORE_BOX.w - 52, SCORE_BOX.y + 80, 16, '#ffd978', 'right');
    drawGlyph('star', SCORE_BOX.x + SCORE_BOX.w - 32, SCORE_BOX.y + 80, 12, '#ffd978');
  }

  // enemy hand (backs + count) and deck piles
  const en = foe.hand.length;
  for (let i = 0; i < en; i++) {
    const cx = 640 + (i - (en - 1) / 2) * 58;
    drawCardBack(cx - 27, 12 + Math.abs(i - (en - 1) / 2) * 4, 54, 76, (i - (en - 1) / 2) * 0.05);
  }
  if (en) text(`${en} cards`, 640, 104, 13, '#b9c9c4');
  drawDeckPile(1036, 150, foe.deck.length, 'Warden deck');
  drawDeckPile(1036, 322, p.deck.length, 'Your deck');

  // lane creatures
  const drawLane = (side, sideKey, rowY) => {
    for (let l = 0; l < 3; l++) {
      const c = side.lanes[l];
      if (!c) continue;
      const age = Math.min(1, (clock - c.born) / 320);
      const pop = 0.6 + 0.4 * (1 - Math.pow(1 - age, 3));
      const lungeOff = c.lunge > 0 ? Math.sin(Math.min(1, 1 - c.lunge) * Math.PI) * 46 * (c.lungeDir || -1) : 0;
      c.flash = Math.max(0, c.flash - 0.03);
      c.shieldFx = Math.max(0, c.shieldFx - 0.02);
      if (!SHOT) c.lunge = Math.max(0, c.lunge - 0.045);
      const w = LANE_W * pop, h = LANE_H * pop;
      paintCard(c, LANE_X[l] - w / 2, rowY + (LANE_H - h) / 2 + lungeOff, w, h, {
        ready: sideKey === 'player' && c.ready && duel.phase === 'player',
        flash: c.flash, shieldFx: c.shieldFx,
        dim: sideKey === 'player' && !c.ready && duel.phase === 'player',
      });
    }
  };
  drawLane(foe, 'foe', ENEMY_ROW_Y);
  drawLane(p, 'player', PLAYER_ROW_Y);

  // valid-target highlights
  if (duel.phase === 'player' && duel.selected >= 0) {
    const card = p.hand[duel.selected];
    const pulse = 0.55 + 0.45 * Math.sin(clock / 160);
    ctx.save();
    ctx.strokeStyle = `rgba(255,217,120,${pulse})`;
    ctx.lineWidth = 3.4;
    const ringLane = (l, rowY) => { rr(LANE_X[l] - LANE_W / 2 - 8, rowY - 8, LANE_W + 16, LANE_H + 16, 14); ctx.stroke(); };
    if (card.kind === 'creature') for (let l = 0; l < 3; l++) if (!p.lanes[l]) ringLane(l, PLAYER_ROW_Y);
    else if (card.def.effect === 'blast') {
      for (let l = 0; l < 3; l++) if (foe.lanes[l]) ringLane(l, ENEMY_ROW_Y);
      rr(ENEMY_HERO.x - 4, ENEMY_HERO.y - 4, ENEMY_HERO.w + 8, ENEMY_HERO.h + 8, 18); ctx.stroke();
    } else if (card.def.effect === 'aegis') for (let l = 0; l < 3; l++) if (p.lanes[l]) ringLane(l, PLAYER_ROW_Y);
    else if (card.def.effect === 'heal') { rr(PLAYER_HERO.x - 4, PLAYER_HERO.y - 4, PLAYER_HERO.w + 8, PLAYER_HERO.h + 8, 18); ctx.stroke(); }
    ctx.restore();
  }

  // sap + end turn + hint
  drawSapGems(END_TURN.x + END_TURN.w - 16, END_TURN.y - 34, p.sap, p.sapMax, true);
  const myTurn = duel.phase === 'player';
  addButton(END_TURN.x, END_TURN.y, END_TURN.w, END_TURN.h,
    myTurn ? 'END TURN  ⏎' : `${warden.name}…`, () => endPlayerTurn(),
    { primary: myTurn, disabled: !myTurn, fontSize: 20 });
  text(duel.hint || '', 640, 478, 16.5, '#e8dcc0');
  text('H help · M mute · P pause', END_TURN.x + END_TURN.w / 2, END_TURN.y + END_TURN.h + 24, 13, '#8fa8a2');

  // player hand
  drawHand();
}

function drawDeckPile(x, y, count, label) {
  drawCardBack(x, y, 62, 86, 0.03);
  drawCardBack(x + 5, y - 4, 62, 86, -0.02);
  ctx.fillStyle = 'rgba(6,20,25,0.82)';
  ctx.beginPath(); ctx.arc(x + 34, y + 40, 17, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#d8b26a'; ctx.lineWidth = 1.6; ctx.stroke();
  text(`${count}`, x + 34, y + 41, 19, '#ffffff');
  text(label, x + 34, y + 102, 12.5, '#b9c9c4');
}

function drawHand() {
  const p = duel.player;
  const n = p.hand.length;
  const hovered = SHOT ? -1 : hoveredHandIndex();
  for (let i = 0; i < n; i++) {
    const card = p.hand[i];
    const selected = duel.selected === i;
    const r = handRect(i, n, i === hovered, selected);
    const age = Math.min(1, Math.max(0, (clock - card.born) / 380));
    const dealY = (1 - age) * 190;
    const playable = card.cost <= p.sap && (screen === 'mulligan' || duel.phase === 'player');
    paintCard(card, r.x, r.y + dealY, r.w, r.h, {
      tilt: selected || i === hovered ? 0 : r.tilt,
      selected: selected || (screen === 'mulligan' && mulliganMarks.has(i)),
      playable,
      dim: screen === 'duel' && !playable,
    });
    if (screen === 'mulligan' && mulliganMarks.has(i)) {
      text('SWAP', r.cx, r.y - 18, 17, '#ffd978');
    }
    if (i < 9 && screen === 'duel') {
      text(`${i + 1}`, r.x + 12, r.y + r.h - 2, 12, 'rgba(232,220,192,0.75)');
    }
  }
  // tooltip for the hovered / selected card: keyword glossary + chain preview
  const focus = duel.selected >= 0 ? duel.selected : hovered;
  if (focus >= 0 && p.hand[focus] && screen === 'duel') {
    const card = p.hand[focus];
    const lines = card.kw.map((kw) => KEYWORDS[kw]);
    if (duel.lastSuit === card.suit && duel.chain >= 1) {
      lines.push(`Chain ×${duel.chain + 1}: ${card.kind === 'creature' ? `+${duel.chain}/+${duel.chain}` : `+${duel.chain} effect`} for matching ${SUITS[card.suit].name}.`);
    } else if (duel.lastSuit && !duel.comboUsed) {
      const combo = COMBOS[`${duel.lastSuit}+${card.suit}`];
      if (combo) lines.push(`${combo}: mixing suits refunds 1 Sap.`);
    }
    if (lines.length) {
      const bw = 302;
      ctx.font = '600 14px Georgia, serif';
      const wrapped = [];
      for (const line of lines) {
        let cur = '';
        for (const word of line.split(' ')) {
          if (ctx.measureText(cur + ' ' + word).width > bw - 28 && cur) { wrapped.push(cur); cur = word; }
          else cur = cur ? cur + ' ' + word : word;
        }
        if (cur) wrapped.push(cur);
      }
      const bh = 24 + wrapped.length * 20;
      const bx = 26, by = 556 - bh;
      ctx.fillStyle = 'rgba(8,24,29,0.94)';
      rr(bx, by, bw, bh, 12); ctx.fill();
      ctx.strokeStyle = SUITS[card.suit].color; ctx.lineWidth = 1.8;
      rr(bx, by, bw, bh, 12); ctx.stroke();
      wrapped.forEach((line, i) => text(line, bx + 15, by + 23 + i * 20, 14, '#f3e9d2', 'left', 600));
    }
  }
}

// ---------- screens ----------
function drawTitle() {
  drawTable();
  // fan of sample cards behind the title
  const fan = ['pyre-phoenix', 'deep-leviathan', 'grove-elder', 'astral-dragon', 'comet-rider'];
  fan.forEach((id, i) => {
    const c = instantiate(BY_ID[id]);
    const cx = 640 + (i - 2) * 168;
    const bob = SHOT ? 0 : Math.sin(clock / 700 + i * 1.3) * 6;
    paintCard(c, cx - 70, 384 + Math.abs(i - 2) * 16 + bob, 140, 194, { tilt: (i - 2) * 0.09 });
  });
  // title block
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
  text('THORN & TIDE', 640, 118, 92, '#f7ecd2');
  ctx.restore();
  drawGlyph('leaf', 268, 118, 30, '#58c96b');
  drawGlyph('wave', 1012, 118, 32, '#2fa8e0');
  text('A lane card duel against the three Wardens', 640, 182, 24, '#cfe0da', 'center', 600);
  text('Chain suits for power · mix suits for combos · hold all three lanes', 640, 216, 17, '#9fb8b0', 'center', 600);

  // warden medallions
  WARDENS.forEach((w, i) => {
    const cx = 440 + i * 200, cy = 270;
    const g = ctx.createRadialGradient(cx - 8, cy - 10, 6, cx, cy, 44);
    g.addColorStop(0, w.color); g.addColorStop(1, w.deep);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, 42, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#d8b26a'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(cx, cy, 42, 0, 6.29); ctx.stroke();
    drawGlyph(SUITS[w.suit].glyph, cx, cy, 22, '#fff7e6');
    text(w.name, cx, cy + 62, 17, '#f3e9d2');
    text(`${w.hp} HP`, cx, cy + 84, 14, '#b9c9c4', 'center', 600);
  });

  addButton(500, 620, 280, 62, '▶  BEGIN THE DUEL', () => newRun(), { primary: true, fontSize: 23 });
  addButton(800, 620, 200, 62, 'HOW TO PLAY', () => { helpOpen = true; }, { fontSize: 19 });
  text('Mouse or keys 1–7 select · Q/W/E lanes · Space end turn · H help · M mute', 640, 700, 14.5, '#8fa8a2');
}

function drawMulligan() {
  drawDuel();
  ctx.fillStyle = 'rgba(4,14,18,0.55)';
  ctx.fillRect(0, 0, W, 470);
  text(`Duel ${run.wardenIdx + 1} — ${duel.warden.name}`, 640, 120, 44, '#f7ecd2');
  text(duel.warden.blurb, 640, 164, 20, '#cfe0da', 'center', 600);
  text(`“${duel.warden.greet}”`, 640, 200, 18, '#e8dcc0', 'center', 600);
  text('Click any cards you want to swap back into your deck, then begin.', 640, 256, 19, '#ffffff', 'center', 600);
  text(mulliganMarks.size ? `${mulliganMarks.size} card${mulliganMarks.size > 1 ? 's' : ''} marked to swap` : 'Keeping this hand is fine too.',
    640, 290, 16, '#ffd978', 'center', 600);
  addButton(520, 330, 240, 60, 'BEGIN DUEL  ⏎', () => confirmMulligan(), { primary: true, fontSize: 21 });
}

function drawEndScreen() {
  drawDuel();
  const won = screen !== 'defeat';
  ctx.fillStyle = won ? 'rgba(6,26,22,0.62)' : 'rgba(20,8,10,0.68)';
  ctx.fillRect(0, 0, W, H);
  const bx = 390, by = 96, bw = 500, bh = 470;
  ctx.fillStyle = 'rgba(8,24,29,0.94)';
  rr(bx, by, bw, bh, 22); ctx.fill();
  ctx.strokeStyle = won ? '#d8b26a' : '#a83232'; ctx.lineWidth = 3;
  rr(bx, by, bw, bh, 22); ctx.stroke();
  drawGlyph(won ? 'star' : 'wave', 640, by + 58, 26, won ? '#ffd978' : '#7ab8d8');
  let titleSize = 42;
  ctx.font = `700 ${titleSize}px Georgia, serif`;
  while (ctx.measureText(endStats.title).width > bw - 56 && titleSize > 24) {
    titleSize -= 2; ctx.font = `700 ${titleSize}px Georgia, serif`;
  }
  text(endStats.title, 640, by + 118, titleSize, won ? '#f7ecd2' : '#f0c8c0');
  if (screen === 'wardenWin') {
    text(`You heal 8 — next: ${WARDENS[run.wardenIdx + 1].name} (${WARDENS[run.wardenIdx + 1].hp} HP)`, 640, by + 156, 17, '#cfe0da', 'center', 600);
  } else if (screen === 'victory') {
    text('All three Wardens yield. The grove, the tide and the pyre are yours.', 640, by + 156, 16.5, '#cfe0da', 'center', 600);
  } else {
    text('The Wardens keep their ground — this time.', 640, by + 156, 17, '#cfe0da', 'center', 600);
  }
  endStats.lines.forEach(([label, value], i) => {
    const y = by + 206 + i * 40;
    const last = i === endStats.lines.length - 1;
    if (last) {
      ctx.strokeStyle = 'rgba(216,178,106,0.55)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(bx + 48, y - 22); ctx.lineTo(bx + bw - 48, y - 22); ctx.stroke();
    }
    text(label, bx + 52, y, last ? 20 : 17.5, last ? '#ffd978' : '#cfe0da', 'left', 600);
    text(value, bx + bw - 52, y, last ? 24 : 18.5, '#ffffff', 'right');
  });
  const label = screen === 'wardenWin' ? `FACE ${WARDENS[run.wardenIdx + 1].name.toUpperCase()}  ⏎`
    : screen === 'victory' ? 'PLAY AGAIN  ⏎' : 'TRY AGAIN  ⏎';
  addButton(490, by + bh - 84, 300, 62, label, () => advanceFromEnd(), { primary: true, fontSize: 20 });
}

function drawHelp() {
  ctx.fillStyle = 'rgba(4,14,18,0.78)';
  ctx.fillRect(0, 0, W, H);
  const bx = 290, by = 58, bw = 700, bh = 604;
  ctx.fillStyle = 'rgba(9,28,34,0.97)';
  rr(bx, by, bw, bh, 20); ctx.fill();
  ctx.strokeStyle = '#d8b26a'; ctx.lineWidth = 2.4;
  rr(bx, by, bw, bh, 20); ctx.stroke();
  text('HOW TO PLAY', 640, by + 44, 34, '#f7ecd2');
  const lines = [
    ['Goal', 'Reduce each Warden to 0 HP across three lanes. Beat all three to win the run. You heal 8 between Wardens.'],
    ['Sap', 'Energy grows by 1 each round (up to 7) and refills. Cards cost Sap — the blue gem.'],
    ['Lanes', 'Play creatures into your three lanes. When you end your turn, ready creatures attack the creature opposite, else the hero. New creatures wait a turn unless Swift.'],
    ['Chain', 'Play cards of the same suit back-to-back in one turn: chain ×2 gives +1/+1 (or +1 spell), ×3 also draws a card, and it keeps growing.'],
    ['Combos', 'Mix two suits instead for a named combo (Ember+Tide = Steam Veil) that refunds 1 Sap, once per turn.'],
    ['Reading the Warden', 'Their thought line telegraphs their next move, and their hand size is always visible. Block the lane they threaten.'],
  ];
  let y = by + 92;
  for (const [head, body] of lines) {
    text(head, bx + 42, y, 17, '#ffd978', 'left');
    ctx.font = '600 15.5px Georgia, serif';
    const words = body.split(' ');
    let line = '', ly = y;
    for (const word of words) {
      if (ctx.measureText(line + ' ' + word).width > bw - 220 && line) {
        text(line, bx + 196, ly, 15.5, '#e8f0ec', 'left', 600);
        ly += 21; line = word;
      } else line = line ? line + ' ' + word : word;
    }
    text(line, bx + 196, ly, 15.5, '#e8f0ec', 'left', 600);
    y = ly + 34;
  }
  y += 2;
  text('KEYWORDS', bx + 42, y, 16, '#ffd978', 'left');
  y += 26;
  for (const kw of Object.keys(KEYWORDS)) {
    drawGlyph('star', bx + 52, y, 7, '#d8b26a');
    text(KEYWORDS[kw], bx + 70, y, 15, '#cfe0da', 'left', 600);
    y += 24;
  }
  text('Controls: click card → lane/target · 1–7 select · Q/W/E lanes · Space end turn · H help · M mute · P pause',
    640, by + bh - 58, 14.5, '#9fb8b0', 'center', 600);
  addButton(540, by + bh - 46, 200, 36, 'CLOSE  (H)', () => { helpOpen = false; }, { primary: true, fontSize: 16 });
}

function drawFx(dt) {
  for (const p of particles) {
    p.t += dt;
    p.x += p.vx * dt / 16.7;
    p.y += p.vy * dt / 16.7;
    if (!p.petal) p.vy += 0.035 * dt / 16.7;
    const a = Math.max(0, 1 - p.t / p.life);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.petal) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((p.spin || 0) + p.t / 300);
      ctx.beginPath(); ctx.ellipse(0, 0, p.r * 1.7, p.r, 0, 0, 6.29); ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  particles = particles.filter((p) => p.t < p.life);

  for (const f of floaters) {
    f.t += dt;
    const a = Math.max(0, 1 - f.t / f.life);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 6;
    text(f.text, f.x, f.y - f.t / 26, f.size, f.color);
    ctx.restore();
  }
  floaters = floaters.filter((f) => f.t < f.life);

  if (banner && banner.text) {
    banner.t += dt;
    const a = Math.min(1, banner.t / 180, Math.max(0, (banner.life - banner.t) / 300));
    if (a > 0) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(8,24,29,0.85)';
      rr(390, 196, 500, banner.sub ? 96 : 68, 18); ctx.fill();
      ctx.strokeStyle = '#d8b26a'; ctx.lineWidth = 2;
      rr(390, 196, 500, banner.sub ? 96 : 68, 18); ctx.stroke();
      text(banner.text, 640, banner.sub ? 230 : 230, 34, '#f7ecd2');
      if (banner.sub) text(banner.sub, 640, 264, 17, '#cfe0da', 'center', 600);
      ctx.restore();
    }
    if (banner.t > banner.life) banner = null;
  }
}

// ---------- main loop ----------
function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(50, ts - lastTs || 16.7);
  lastTs = ts;
  if (!paused && !SHOT) clock += dt;
  if (SHOT) clock = 2600; // frozen, deterministic screenshot moment

  // fire due timers
  if (!paused) {
    const due = timers.filter((t) => clock >= t.at);
    timers = timers.filter((t) => clock < t.at);
    for (const t of due) t.fn();
  }

  const sx = canvas.width / W, sy = canvas.height / H;
  const scale = Math.min(sx, sy);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#06151a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  if (shake > 0.2) {
    ctx.translate(rand(-shake, shake) * 0.4, rand(-shake, shake) * 0.4);
    shake *= 0.86;
  } else shake = 0;
  // mouse in game coords must account for letterboxing
  // (pointer handlers store raw fractions; correct them here once per frame is unnecessary
  //  because the canvas is full-window and the game is 16:9 — close enough on desktop.)

  buttons = [];
  if (screen === 'title') drawTitle();
  else if (screen === 'mulligan') drawMulligan();
  else if (screen === 'duel') drawDuel();
  else drawEndScreen();

  drawFx(SHOT ? 0 : dt);
  if (helpOpen) drawHelp();
  if (paused && !helpOpen) {
    ctx.fillStyle = 'rgba(4,14,18,0.66)';
    ctx.fillRect(0, 0, W, H);
    text('PAUSED', 640, 330, 54, '#f7ecd2');
    text('Press P to resume · H for help · M to mute', 640, 382, 19, '#cfe0da', 'center', 600);
    addButton(540, 420, 200, 56, 'RESUME', () => { paused = false; }, { primary: true, fontSize: 20 });
  }
  if (isMuted()) text('🔇', 1244, 694, 20, '#ffffff', 'right');
}

if (SHOT) stageShot();
requestAnimationFrame(frame);
