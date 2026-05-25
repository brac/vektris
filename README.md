# VEKTRIS

> Claim the grid. A browser-based, competitive reimagining of Qix.

VEKTRIS is a fast, neon territory-control game built with **PixiJS** and **TypeScript**. You and an AI rival — the **Stalker** — both play the *same game*: strike out from safe ground, draw a glowing trace line into open space, and close it off to claim the enclosed territory. The board is a contested grid, and whoever owns more of it is winning.

## How it plays

- Move your node along **safe ground** (the perimeter or territory you already own). Leaving safe ground starts a **trace line**.
- Reconnect the trace to safe ground to **claim** the region it encloses. Only the *smaller* of the two regions a trace divides gets filled.
- Enclosing cells the rival already owns **overwrites them to your color** — taking ground is the aggressive play.
- The Stalker does all of this too, from its own corner. Territory is never permanently safe.

### How a match ends

| Outcome | Trigger |
|---|---|
| **Self-cross** | A claimer crosses its own active trace line — that side loses. |
| **Capture** | A claim walls the opponent's node (or its in-progress trace) completely inside your territory. |
| **Domination** | One side owns 90% of the board. |

## Controls

| Action | Keys |
|---|---|
| Move | Arrow keys or `WASD` |
| Restart (after a match ends) | `Space` or `Enter` |

## Getting started

Requires Node.js 18+.

```bash
npm install
npm run dev      # http://localhost:5173
```

### Scripts

```bash
npm run dev         # Vite dev server
npm run build       # type-check + production build
npm run preview     # serve the production build
npm run type-check  # tsc --noEmit only
```

## Tech & architecture

- **PixiJS 8** (WebGL) for rendering, **pixi-filters** for glow, **Vite 7** + **TypeScript 5** (strict).
- All rendering is procedural — no sprite assets.

The core design is a single shared **`Claimer`** controller that owns all movement and tracing physics; the player and the AI differ only in their **`ClaimerBrain`** (keyboard vs. the `StalkerBrain` state machine). Territory lives in a flat cell grid and claims are resolved by flood fill. See [`CLAUDE.md`](./CLAUDE.md) for a deeper architecture tour, including the node-space-vs-cell-space coordinate model and the in-session AI logging workflow.

```
src/
├── game/     Grid (model + claim engine), Claimer, GameLoop (orchestrator)
├── ai/       StalkerBrain — the rival's plan → travel → strike logic
├── input/    Keyboard + KeyboardBrain (player control)
├── vfx/      GlowLine, ClaimFill, Flash
├── ui/       HUD, GridBackground, GameOver
├── styles/   tokens.ts — colors, sizes, speeds, win condition
└── debug/    log.ts — in-session event log + window.vektris
```

## License

[MIT](./LICENSE) © 2026 Ben Bracamonte
