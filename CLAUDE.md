# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev         # Vite dev server on http://localhost:5173 (does NOT auto-open)
npm run build       # tsc --noEmit && vite build — type-check then production build
npm run type-check  # tsc --noEmit only
npm run preview     # serve the production build
```

There is no linter and no test runner configured. `npm run build` is the only correctness gate — it fails on any type error (strict mode, `exactOptionalPropertyTypes`, `noUnusedLocals/Parameters` all on).

Imports use explicit `.ts` extensions (`allowImportingTsExtensions` + bundler resolution). Keep that convention.

## Inspecting AI / gameplay runs

`logEvent(tag, msg, data?)` in `src/debug/log.ts` is the instrumentation channel, used mainly to tune the Stalker AI. In **dev only** it does two things worth knowing:

- Streams every event to `vektris-session.log` in the repo root via a custom Vite middleware (`vektrisLogPlugin` in `vite.config.ts`). The file is **truncated at the start of each browser session**. Read it directly to review a run instead of copy-pasting the console.
- Exposes `window.vektris` in the browser (`.log`, `.dump()` to download JSON, `.clear()`).

In production builds both the file stream and the `console.debug` mirror are gated off; the in-memory ring buffer still works.

## Architecture

A browser game (PixiJS / WebGL) — **competitive territory control**, Qix-like. The player and an AI "Stalker" are both *claimers* racing to own more of a shared grid by drawing trace lines and enclosing regions. No backend, no build-time codegen.

### The central abstraction: Claimer + Brain

`Claimer` (`src/game/Claimer.ts`) is the shared movement + claiming controller used **identically by both the player and the AI**. It owns all the physics: 4-directional lattice travel, striking into unsafe space (tracing, momentum-locked so you can't reverse onto your own line), reconnecting to home base to close a claim, and dying on self-cross.

The only thing that differs between player and AI is the `ClaimerBrain`, which just returns a desired direction each step:
- `KeyboardBrain` (`src/input/`) — reads `Keyboard.ts`'s pressed-key set.
- `StalkerBrain` (`src/ai/`) — a `plan → travel → strike` state machine (see below).

When adding a new rival, implement `ClaimerBrain`; do **not** duplicate movement/trace logic.

### Node space vs cell space (read this before touching Grid)

`Grid` (`src/game/Grid.ts`) is the model and the trickiest file. Two distinct coordinate spaces coexist:

- **Cells** — ownership units, indexed `[0,cols) × [0,rows)`, stored in a `Uint8Array` (`Owner.Empty/Player/Stalker`). Stride is `cols`.
- **Nodes** — the lattice claimers travel along, indexed `[0,cols] × [0,rows]` (one larger in each axis). Stride is `cols+1`.

A node `(i,j)` borders up to four cells: `(i-1,j-1), (i,j-1), (i-1,j), (i,j)`. Most subtle bugs come from mixing the two strides. A node is **"safe" (home base)** if it's on the perimeter or touches an owned cell; leaving safe ground is what starts a trace.

### Claim resolution

`Grid.claimFromTrace` closes a trace and **always claims the smaller of the two regions** the trace partitions. It flood-fills from the cells flanking a trace segment, using the trace edges + the claimer's own cells + the bounds as walls. Flood uses generation-stamped `visited` (`Uint32Array`) so it never needs clearing between fills. Enclosing opponent cells overwrites them (claim-over-color).

### Match flow

`GameLoop` (`src/game/GameLoop.ts`) is the orchestrator: it owns the grid, both claimers, the render layers, and the Pixi ticker. It wires each claimer's `onTraceClose` → `handleClaim` and `onDeath` → `endMatch`. A match ends three ways:
1. **Self-cross** — a claimer crosses its own active trace (`onDeath`).
2. **Capture** — a claim newly walls in the opponent's head or in-progress trace (`Grid.isTrappedAt`; the "newly claimed" requirement is what distinguishes a fatal trap from merely raiding through existing enemy territory).
3. **Domination** — reaching `GAME.winPercent` (90%) of cells.

Resize fully rebuilds the grid and resets the match.

### Render layers (passive, driven by GameLoop)

`src/vfx/` (`GlowLine` traces, `ClaimFill` territory, `Flash` end-of-match) and `src/ui/` (`HUD`, `GridBackground`, `GameOver`) just render state. Performance notes baked into the code: `ClaimFill` draws merged horizontal row-spans (`Grid.forEachOwnedRowSpan`) rather than per-cell rects and only redraws on a claim, and it deliberately carries **no glow filter** (a full-board glow tanks the framerate). All visual constants live in `src/styles/tokens.ts` (`COLOR`, `SIZE`, `SPEED`, `GAME`, `TIMING`).

### The StalkerBrain state machine

`plan` (roll an intent — expand/raid/roam — and pick a far target cell) → `travel` (walk over safe ground toward the target) → strike phases `in → lateral → back → return` that carve a rectangle and reconnect to the launch node. Tuning knobs (intent weights, strike sizes, travel caps) are the named constants at the top of `src/ai/StalkerBrain.ts`.

## Current scope

The build is an MVP of the competitive-territory-control concept: a single AI rival, grid/flood-fill claiming, and a 90%-domination win (`GAME.winPercent`). There is no roguelike layer (no shield, overdraw, loadouts, upgrades, stages), no particle system, and only the one rival.
