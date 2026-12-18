# Thorn & Tide

[![make.fun competition](https://make.fun/badge/best-card-game-20261218-0000.svg?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)](https://make.fun/c/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/suchonamehzabin8-maker/best-card-game-20261218-0000/rank.svg?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)](https://make.fun/c/best-card-game-20261218-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/suchonamehzabin8-maker/best-card-game-20261218-0000/reward.svg?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)](https://make.fun/c/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)

A lane card battler against three Wardens, built as a single offline web page — no
libraries, no assets, no network. Every card, glyph, portrait and sound is drawn or
synthesised in code.

![Mid-duel against Tidecaller Sef](screenshots/1-cover.jpg)

## How to play

You and the Warden each defend a hero across **three lanes**. Your **Sap** (energy) grows
by 1 every round and refills; spend it to play creatures into lanes and spells at targets.
When you end your turn, your ready creatures attack down their lane — the creature
opposite, a **Guard**, or the hero behind them. New creatures wait a turn unless they are
**Swift**. Reduce the Warden to 0 HP, heal 8, and face the next one: the Bramble Warden,
Tidecaller Sef, and the Ember Herald. Beat all three to win the run.

- **Chain** — play cards of the same suit back-to-back in one turn for growing bonuses:
  chain ×2 gives +1/+1 (or +1 spell power), ×3 also draws a card, and it keeps scaling.
- **Combos** — mix two suits instead for a named combo (Ember + Tide = *Steam Veil*,
  Thorn + Star = *Nightgarden*, …) that refunds 1 Sap, once per turn.
- **Read the Warden** — their thought line telegraphs their next move and their hand size
  is always visible, so you can block the lane they are about to threaten.
- **Mulligan** — swap any cards from your opening hand before each duel.

The four suits are told apart by colour **and** shape: **Ember** (flame), **Tide** (wave),
**Thorn** (leaf) and **Star** (four-point star). Keywords: Guard, Swift, Drain, Bloom,
Pierce — hover any card for its glossary and a live chain/combo preview.

## Controls

| Input | Action |
|---|---|
| Click card, then lane/target | Play a creature or cast a spell |
| `1`–`7` | Select a card in hand |
| `Q` / `W` / `E` | Play into / target the left, centre, right lane |
| `Space` / `Enter` | End turn |
| `H` | Help overlay |
| `M` | Mute |
| `P` / `Esc` | Pause / cancel selection |

## Run it

```sh
node serve.ts          # preview at http://127.0.0.1:8080
```

Or just open `game/index.html` in a browser. Add `?seed=N` for a reproducible shuffle, or
`?shot=play|start|win|loss&seed=7` for the staged screenshot scenes.

## Layout

- `game/src/cards.js` — the 30-card pool, four suits, keywords, combos, deck recipes.
- `game/src/ai.js` — the three Wardens: personalities, telegraphed thoughts, turn planning.
- `game/src/audio.js` — WebAudio synth for every sound effect; no audio files.
- `game/src/main.js` — state, turn flow, input, canvas rendering, animation, shot scenes.
- `main.ts` — hands the entry in: copies `game/` + `screenshots/` out and writes `dossier.json`.
- `serve.ts` — tiny local preview server.
