// cards.js — the card pool for Thorn & Tide: four suits told apart by colour AND shape,
// creature and spell definitions, keyword glossary, suit-pair combo names, deck building.
//
// Suits: Ember (flame), Tide (wave), Thorn (leaf), Star (four-point star).
// Keywords: Guard, Swift, Drain, Bloom, Pierce (see KEYWORDS for the player-facing text).

export const SUITS = {
  ember: { name: 'Ember', color: '#ff7a2f', deep: '#8a2c07', pale: '#ffd9b0', glyph: 'flame' },
  tide:  { name: 'Tide',  color: '#2fa8e0', deep: '#0b4a73', pale: '#c4e9fb', glyph: 'wave' },
  thorn: { name: 'Thorn', color: '#58c96b', deep: '#1c5c2a', pale: '#d2f2d6', glyph: 'leaf' },
  star:  { name: 'Star',  color: '#b07fe8', deep: '#4a2478', pale: '#ecd9ff', glyph: 'star' },
};

export const KEYWORDS = {
  Guard:  'Guard — attacks that would hit the hero strike this creature instead.',
  Swift:  'Swift — can attack the turn it is played.',
  Drain:  'Drain — when it deals damage, its hero heals that much.',
  Bloom:  'Bloom — gains +1/+1 at the start of each of its turns.',
  Pierce: 'Pierce — excess damage spills through to the hero.',
};

// Named suit-pair combos: when you Chain two different suits back to back, the pair is named.
export const COMBOS = {
  'ember+tide': 'Steam Veil', 'tide+ember': 'Steam Veil',
  'ember+thorn': 'Wildfire', 'thorn+ember': 'Wildfire',
  'ember+star': 'Nova Flare', 'star+ember': 'Nova Flare',
  'tide+thorn': 'Mangrove', 'thorn+tide': 'Mangrove',
  'tide+star': 'Moonpool', 'star+tide': 'Moonpool',
  'thorn+star': 'Nightgarden', 'star+thorn': 'Nightgarden',
};

// Card definition helper. kind: 'creature' | 'spell'. For spells, `effect` drives resolution:
// blast (damage to a creature or hero), heal (hero), draw, aegis (+0/+3 and Guard on a creature).
function creature(id, name, suit, cost, atk, hp, kw, art, text) {
  return { id, name, suit, cost, atk, hp, kw: kw || [], art, kind: 'creature', text: text || '' };
}
function spell(id, name, suit, cost, effect, amount, art, text) {
  return { id, name, suit, cost, effect, amount, art, kind: 'spell', kw: [], text };
}

export const POOL = [
  // ---- Ember: aggression, Swift and Pierce ----
  creature('cinder-fox', 'Cinder Fox', 'ember', 1, 2, 1, ['Swift'], 'fox', 'Swift. It is already behind you.'),
  creature('ash-hound', 'Ash Hound', 'ember', 2, 3, 2, [], 'hound', 'Loyal to whoever feeds the fire.'),
  creature('ember-sprite', 'Ember Sprite', 'ember', 2, 2, 3, ['Drain'], 'sprite', 'Drain. Warmth, returned.'),
  creature('magma-golem', 'Magma Golem', 'ember', 4, 5, 5, [], 'golem', 'Slow. Certain. Molten.'),
  creature('flare-lancer', 'Flare Lancer', 'ember', 3, 4, 2, ['Pierce'], 'lancer', 'Pierce. The line breaks here.'),
  creature('pyre-phoenix', 'Pyre Phoenix', 'ember', 6, 7, 5, ['Swift', 'Pierce'], 'phoenix', 'Swift, Pierce. Ashes are just a pause.'),
  spell('kindle-blast', 'Kindle Blast', 'ember', 2, 'blast', 3, 'flame', 'Deal 3 damage to a creature or hero.'),
  spell('sunfall', 'Sunfall', 'ember', 4, 'blast', 5, 'sun', 'Deal 5 damage to a creature or hero.'),

  // ---- Tide: control, healing, card flow ----
  creature('reef-turtle', 'Reef Turtle', 'tide', 2, 1, 5, ['Guard'], 'turtle', 'Guard. The reef does not move.'),
  creature('mist-serpent', 'Mist Serpent', 'tide', 3, 3, 4, [], 'serpent', 'You saw it. Probably.'),
  creature('pearl-singer', 'Pearl Singer', 'tide', 3, 2, 4, ['Drain'], 'singer', 'Drain. The tide keeps her tempo.'),
  creature('deep-leviathan', 'Deep Leviathan', 'tide', 6, 6, 8, ['Guard'], 'leviathan', 'Guard. Older than the shoreline.'),
  creature('foam-dancer', 'Foam Dancer', 'tide', 1, 1, 2, ['Swift'], 'dancer', 'Swift. Gone with the next wave.'),
  spell('tide-mend', 'Tide Mend', 'tide', 2, 'heal', 6, 'wave', 'Restore 6 health to your hero.'),
  spell('undertow', 'Undertow', 'tide', 3, 'draw', 2, 'wave', 'Draw 2 cards. The sea provides.'),

  // ---- Thorn: growth and walls ----
  creature('bramble-stag', 'Bramble Stag', 'thorn', 3, 3, 4, ['Bloom'], 'stag', 'Bloom. Antlers first, questions later.'),
  creature('moss-guardian', 'Moss Guardian', 'thorn', 3, 2, 6, ['Guard'], 'golem', 'Guard. It was a hill, once.'),
  creature('thorn-imp', 'Thorn Imp', 'thorn', 1, 2, 1, ['Pierce'], 'imp', 'Pierce. Small thorn, deep point.'),
  creature('grove-elder', 'Grove Elder', 'thorn', 5, 4, 8, ['Bloom', 'Guard'], 'elder', 'Bloom, Guard. Every ring a promise.'),
  creature('petal-moth', 'Petal Moth', 'thorn', 2, 2, 2, ['Swift', 'Drain'], 'moth', 'Swift, Drain. Soft as a held breath.'),
  spell('wild-growth', 'Wild Growth', 'thorn', 1, 'aegis', 3, 'leaf', 'Give a creature +0/+3 and Guard.'),
  spell('sap-surge', 'Sap Surge', 'thorn', 2, 'draw', 2, 'leaf', 'Draw 2 cards. Roots remember.'),

  // ---- Star: precision and shields ----
  creature('star-owl', 'Star Owl', 'star', 2, 2, 3, ['Swift'], 'owl', 'Swift. It read the sky first.'),
  creature('void-knight', 'Void Knight', 'star', 4, 4, 5, ['Guard'], 'knight', 'Guard. The dark, holding a line.'),
  creature('comet-rider', 'Comet Rider', 'star', 4, 5, 3, ['Swift', 'Pierce'], 'rider', 'Swift, Pierce. Do not blink.'),
  creature('oracle-moth', 'Oracle Moth', 'star', 3, 2, 4, ['Drain'], 'moth', 'Drain. It knows how this ends.'),
  creature('astral-dragon', 'Astral Dragon', 'star', 6, 7, 7, ['Pierce'], 'dragon', 'Pierce. A constellation with teeth.'),
  spell('starfall', 'Starfall', 'star', 3, 'blast', 4, 'star', 'Deal 4 damage to a creature or hero.'),
  spell('aegis-of-dawn', 'Aegis of Dawn', 'star', 2, 'aegis', 3, 'shield', 'Give a creature +0/+3 and Guard.'),
  spell('dawn-mend', 'Dawn Mend', 'star', 3, 'heal', 8, 'sun', 'Restore 8 health to your hero.'),
];

export const BY_ID = Object.fromEntries(POOL.map((c) => [c.id, c]));

// Deck recipes: [cardId, copies]. The player's deck is a balanced 30 across all four suits;
// each Warden leans into their home suit so their plan is readable and counterable.
const PLAYER_RECIPE = [
  ['cinder-fox', 2], ['ash-hound', 2], ['flare-lancer', 1], ['kindle-blast', 2],
  ['reef-turtle', 2], ['mist-serpent', 2], ['foam-dancer', 1], ['tide-mend', 1], ['undertow', 1],
  ['bramble-stag', 2], ['moss-guardian', 1], ['thorn-imp', 2], ['petal-moth', 1], ['wild-growth', 1],
  ['star-owl', 2], ['void-knight', 1], ['comet-rider', 1], ['starfall', 2], ['aegis-of-dawn', 1],
  ['ember-sprite', 1], ['pearl-singer', 1],
]; // 30 cards

const WARDEN_RECIPES = {
  thorn: [
    ['thorn-imp', 3], ['bramble-stag', 3], ['moss-guardian', 3], ['petal-moth', 2],
    ['grove-elder', 2], ['wild-growth', 2], ['sap-surge', 2], ['reef-turtle', 2],
    ['ash-hound', 2], ['star-owl', 2], ['kindle-blast', 2], ['mist-serpent', 2],
    ['cinder-fox', 2], ['tide-mend', 1],
  ],
  tide: [
    ['foam-dancer', 3], ['reef-turtle', 3], ['mist-serpent', 3], ['pearl-singer', 2],
    ['deep-leviathan', 2], ['tide-mend', 2], ['undertow', 3], ['star-owl', 2],
    ['oracle-moth', 2], ['starfall', 2], ['void-knight', 2], ['bramble-stag', 2],
    ['aegis-of-dawn', 2],
  ],
  ember: [
    ['cinder-fox', 3], ['ash-hound', 3], ['ember-sprite', 2], ['flare-lancer', 3],
    ['magma-golem', 2], ['pyre-phoenix', 2], ['kindle-blast', 3], ['sunfall', 2],
    ['comet-rider', 2], ['astral-dragon', 1], ['starfall', 2], ['thorn-imp', 2],
    ['dawn-mend', 1], ['void-knight', 2],
  ],
};

// Build a shuffled deck (array of card definitions) using the supplied rng.
export function buildDeck(recipe, rng) {
  const deck = [];
  for (const [id, copies] of recipe) for (let i = 0; i < copies; i++) deck.push(BY_ID[id]);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function playerDeck(rng) { return buildDeck(PLAYER_RECIPE, rng); }
export function wardenDeck(homeSuit, rng) { return buildDeck(WARDEN_RECIPES[homeSuit], rng); }

// A fresh in-play instance of a card definition (mutable stats live on the instance).
let uid = 1;
export function instantiate(def) {
  return {
    uid: uid++, def, name: def.name, suit: def.suit, kind: def.kind,
    cost: def.cost, atk: def.atk || 0, hp: def.hp || 0, maxHp: def.hp || 0,
    kw: [...(def.kw || [])], ready: false, born: 0, flash: 0, lunge: 0, shieldFx: 0,
  };
}
