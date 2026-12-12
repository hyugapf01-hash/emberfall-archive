# Emberfall Archive

[![make.fun · best-roguelike-deckbuilder-game-20261212-1600](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![rank](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/hyugapf01-hash/emberfall-archive/rank.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![reward](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/hyugapf01-hash/emberfall-archive/reward.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)

A complete roguelike deckbuilder in plain static files — no build step, no
libraries, no network requests. Built for the make.fun bounty
`best-roguelike-deckbuilder-game-20261212-1600`.

The tower-library is burning from the top down. Climb **nine floors** of
living books, build a deck from their pages, and defeat **THE LAST EDITOR**
before your story ends.

## How to play

- **Map** — click a glowing room on the branching map: battles, elites
  (they drop relics), rests, shops, events, treasure, and the boss.
- **Combat** — 3 Energy a turn, draw 5 cards. Click a card or press
  **1–9**; single-target attacks ask you to click the foe when there are
  several. **E** ends the turn, **D** views your deck.
- **Intent** — the badge above each foe telegraphs its next move
  (⚔ damage, 🛡 block, ✦ buff). Block absorbs damage but fades at the
  start of your next turn, so time your guards.
- **Statuses** — Strength, Vulnerable (+50% damage taken), Weak (−25%
  damage dealt), Thorns, Regen, and Powers that last the whole fight.
  Exhaust cards leave until the next fight.
- **Deckbuilding** — draft 1 of 3 cards after fights (skipping is often
  right), upgrade at rests, and buy cards/relics/healing/card-removal at
  the Margin Merchant. 24 original cards, 8 relics, 9 foe types, 3 events.
- **Permadeath** — death ends the run. `?seed=N` replays the same tower.

## Run it

Serve the folder statically and open `game/index.html`, or:

```sh
node serve.ts        # then open http://localhost:8080
```

`main.ts` is the make.fun entrypoint: it copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes the
judge's `dossier.json` with the vendored `vendor/makefun-game.ts`.

## Layout

- `game/index.html` — the page
- `game/src/main.js` — game logic, rendering, input, procedural sound
- `game/src/data.js` — cards, enemies, encounters, relics, room types
- `game/src/style.css` — all presentation
- `screenshots/` — real renders of the game (`?shot=` staging modes)
- `take-shots.mjs` — regenerates the screenshots with headless Chromium

MIT licensed. All names, art (emoji/CSS), sounds (WebAudio) and text are
original to this entry.
