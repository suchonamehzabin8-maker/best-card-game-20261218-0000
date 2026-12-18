// ai.js — the three Wardens of Thorn & Tide and how they play.
//
// Each Warden has a home suit (their deck leans into it), a colour identity, a personality
// that biases card choices, and spoken "thought" lines so their plan is readable: the line
// shown above their portrait telegraphs what they are about to do, and the player can counter it.
//
// planTurn(state) is pure decision-making: it returns a list of actions for main.js to animate
// one by one: { type:'play', handIndex, lane } | { type:'spell', handIndex, target } where
// target is { side:'player'|'warden', lane } or { hero:'player'|'warden' }.

export const WARDENS = [
  {
    name: 'Bramble Warden', title: 'Keeper of the First Grove', suit: 'thorn',
    hp: 24, color: '#58c96b', deep: '#14351d', aggression: 0.35, blurb: 'Grows walls, then grows over them.',
    greet: 'The grove remembers every visitor. Most are compost.',
    thoughts: {
      play: 'The Warden plants something in the {lane} lane…',
      blast: 'The Warden eyes your {lane} lane — thorns are coming.',
      heal: 'The Warden drinks deep from the roots.',
      draw: 'The Warden listens to the sap rise.',
      idle: 'The Warden waits, patient as winter.',
    },
  },
  {
    name: 'Tidecaller Sef', title: 'Voice of the Drowned Bell', suit: 'tide',
    hp: 30, color: '#2fa8e0', deep: '#0a2e47', aggression: 0.55, blurb: 'Heals, draws, and lets the sea decide.',
    greet: 'You hear the bell under the water? It tolls for challengers.',
    thoughts: {
      play: 'Sef sends a servant into the {lane} lane…',
      blast: 'Sef gathers the undertow around your {lane} lane.',
      heal: 'Sef lets the tide close her wounds.',
      draw: 'Sef reads the foam for omens.',
      idle: 'Sef hums, and the water hums back.',
    },
  },
  {
    name: 'Ember Herald', title: 'Last Speaker of the Pyre Court', suit: 'ember',
    hp: 38, color: '#ff7a2f', deep: '#471a05', aggression: 0.85, blurb: 'Everything burns, starting with you.',
    greet: 'Thorn and tide both bow to fire in the end. Kneel early.',
    thoughts: {
      play: 'The Herald hurls fire into the {lane} lane!',
      blast: 'The Herald is about to burn your {lane} lane down.',
      heal: 'The Herald stokes its own heart.',
      draw: 'The Herald feeds the pyre for answers.',
      idle: 'The Herald smoulders, watching you.',
    },
  },
];

export const LANE_NAMES = ['left', 'centre', 'right'];

function creatureValue(c) {
  let v = c.atk * 1.15 + c.hp;
  if (c.kw.includes('Guard')) v += 1.6;
  if (c.kw.includes('Swift')) v += 1.2;
  if (c.kw.includes('Drain')) v += 1.0;
  if (c.kw.includes('Bloom')) v += 1.4;
  if (c.kw.includes('Pierce')) v += 0.9;
  return v;
}

// Decide the Warden's whole turn up front (main.js animates it step by step, re-checking
// legality as the board changes). `me`/`foe` are side objects: { heroHp, sap, hand, lanes[3], deck }.
export function planTurn(warden, me, foe) {
  const actions = [];
  let sap = me.sap;
  const hand = [...me.hand];
  const myLanes = [...me.lanes];
  const foeLanes = [...foe.lanes];
  const emptyLanes = () => myLanes.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);

  // 1) Removal first: blast the player's most threatening creature if it is worth it,
  //    or finish the hero if the blast is lethal.
  for (let i = hand.length - 1; i >= 0; i--) {
    const card = hand[i];
    if (card.kind !== 'spell' || card.def.effect !== 'blast' || card.cost > sap) continue;
    const dmg = card.def.amount;
    if (foe.heroHp <= dmg) {
      actions.push({ type: 'spell', card, target: { hero: 'player' }, thought: 'blast', lane: 1 });
      sap -= card.cost; hand.splice(i, 1);
      continue;
    }
    let bestLane = -1, bestVal = 0;
    foeLanes.forEach((c, lane) => {
      if (!c) return;
      const killable = c.hp <= dmg;
      const v = creatureValue(c) * (killable ? 1 : 0.35);
      if (v > bestVal) { bestVal = v; bestLane = lane; }
    });
    if (bestLane >= 0 && bestVal >= 4.2) {
      actions.push({ type: 'spell', card, target: { side: 'player', lane: bestLane }, thought: 'blast', lane: bestLane });
      sap -= card.cost; hand.splice(i, 1);
      if (foeLanes[bestLane] && foeLanes[bestLane].hp <= dmg) foeLanes[bestLane] = null;
    }
  }

  // 2) Heal when hurt, draw when the hand is thin.
  for (let i = hand.length - 1; i >= 0; i--) {
    const card = hand[i];
    if (card.kind !== 'spell' || card.cost > sap) continue;
    if (card.def.effect === 'heal' && me.heroHp <= me.heroMax - card.def.amount + 2) {
      actions.push({ type: 'spell', card, target: { hero: 'warden' }, thought: 'heal', lane: 1 });
      sap -= card.cost; hand.splice(i, 1);
    } else if (card.def.effect === 'draw' && hand.length <= 3) {
      actions.push({ type: 'spell', card, target: null, thought: 'draw', lane: 1 });
      sap -= card.cost; hand.splice(i, 1);
    }
  }

  // 3) Play creatures: biggest value first, into the lane that best answers the player —
  //    aggressive Wardens prefer open lanes (hero damage), patient ones prefer blocking.
  let guard = 0;
  while (guard++ < 8) {
    const lanes = emptyLanes();
    if (!lanes.length) break;
    let best = null;
    hand.forEach((card) => {
      if (card.kind !== 'creature' || card.cost > sap) return;
      const v = creatureValue(card) - card.cost * 0.4;
      if (!best || v > best.v) best = { card, v };
    });
    if (!best) break;
    let lane = lanes[0], laneScore = -Infinity;
    for (const l of lanes) {
      const foeC = foeLanes[l];
      let s = 0;
      if (!foeC) s += warden.aggression * 3;                 // open lane = hero damage
      else {
        s += Math.min(foeC.atk, 5) * (1 - warden.aggression) * 1.4; // blocking value
        if (best.card.atk >= foeC.hp) s += 2;                // favourable trade
        if (foeC.atk >= best.card.hp) s -= 1;
      }
      if (best.card.kw.includes('Guard')) s += foeC ? 0.5 : 1.5;
      if (s > laneScore) { laneScore = s; lane = l; }
    }
    actions.push({ type: 'play', card: best.card, lane, thought: 'play' });
    sap -= best.card.cost;
    myLanes[lane] = best.card;
    hand.splice(hand.indexOf(best.card), 1);
  }

  // 4) Aegis on the most valuable friendly creature if sap remains.
  for (let i = hand.length - 1; i >= 0; i--) {
    const card = hand[i];
    if (card.kind !== 'spell' || card.def.effect !== 'aegis' || card.cost > sap) continue;
    let lane = -1, bestVal = 0;
    myLanes.forEach((c, l) => { if (c && creatureValue(c) > bestVal) { bestVal = creatureValue(c); lane = l; } });
    if (lane >= 0) {
      actions.push({ type: 'spell', card, target: { side: 'warden', lane }, thought: 'play' });
      sap -= card.cost; hand.splice(i, 1);
    }
  }

  return actions;
}

export function thoughtLine(warden, action) {
  const key = action ? action.thought : 'idle';
  const laneName = LANE_NAMES[action && action.lane != null ? action.lane : 1];
  return (warden.thoughts[key] || warden.thoughts.idle).replace('{lane}', laneName);
}
