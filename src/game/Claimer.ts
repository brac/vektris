import { Container, Graphics } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import { SIZE, SPEED } from '../styles/tokens.ts';
import { Grid, type OwnerValue } from './Grid.ts';
import type { Node, Point } from '../utils/types.ts';

export type Dir = { readonly dx: number; readonly dy: number };

export interface BrainContext {
  readonly grid: Grid;
  readonly owner: OwnerValue;
  readonly node: Node;
  readonly tracing: boolean;
}

// Produces movement intent for a Claimer. Keyboard for the player, AI for rivals.
export interface ClaimerBrain {
  desiredInput(ctx: BrainContext): Dir;
  reset(): void;
}

export interface ClaimerHooks {
  onTraceClose: (traceNodes: readonly Node[]) => void;
  onDeath: () => void;
}

export interface ClaimerConfig {
  owner: OwnerValue;
  nodeColor: number;
  glowColor: number;
  startAt: (grid: Grid) => Node;
  brain: ClaimerBrain;
  hooks: ClaimerHooks;
}

type Mode =
  | { kind: 'safe' }
  | { kind: 'tracing'; traceNodes: Node[]; openSet: Set<number>; lastDir: Dir };

const MAX_STEPS_PER_FRAME = 4096;
const EMPTY_NODES: readonly Node[] = [];

// Shared movement + claiming controller. Travels the lattice 4-directionally,
// strikes into open space (tracing, momentum-locked), and reconnects to home
// base to close. Identical physics for the player and every rival; only the
// brain differs.
export class Claimer {
  readonly view: Container;
  private readonly node2d: Graphics;
  private readonly grid: Grid;
  private readonly cfg: ClaimerConfig;

  private node: Node;
  private target: Node | null = null;
  private progress = 0;
  private dir: Dir | null = null;
  private mode: Mode = { kind: 'safe' };

  constructor(grid: Grid, cfg: ClaimerConfig) {
    this.grid = grid;
    this.cfg = cfg;
    this.node = cfg.startAt(grid);

    this.view = new Container();
    this.node2d = new Graphics();
    this.node2d.circle(0, 0, SIZE.playerRadius);
    this.node2d.fill({ color: cfg.nodeColor });
    this.node2d.filters = [
      new GlowFilter({
        color: cfg.glowColor,
        distance: SIZE.playerGlowDistance,
        outerStrength: SIZE.playerGlowStrength,
        innerStrength: 0,
        quality: 0.3,
      }),
    ];
    this.view.addChild(this.node2d);
    this.syncNode();
  }

  get owner(): OwnerValue {
    return this.cfg.owner;
  }

  getNode(): Node {
    return this.node;
  }

  // Lattice nodes of the active trace (empty when not tracing). Used to detect
  // an in-progress line being walled in.
  getTraceNodes(): readonly Node[] {
    return this.mode.kind === 'tracing' ? this.mode.traceNodes : EMPTY_NODES;
  }

  getTraceWorld(): Point[] {
    if (this.mode.kind !== 'tracing') return [];
    const pts = this.mode.traceNodes.map((n) => this.grid.nodeToWorld(n.i, n.j));
    pts.push(this.worldPos());
    return pts;
  }

  reset(): void {
    this.mode = { kind: 'safe' };
    this.node = this.cfg.startAt(this.grid);
    this.target = null;
    this.dir = null;
    this.progress = 0;
    this.cfg.brain.reset();
    this.syncNode();
  }

  update(dtMs: number): void {
    let remainingPx = (SPEED.playerPxPerSec * dtMs) / 1000;
    let guard = 0;
    while (remainingPx > 0 && guard++ < MAX_STEPS_PER_FRAME) {
      if (this.target === null && !this.beginStep()) break;

      this.progress += remainingPx / this.grid.cell;
      if (this.progress < 1) {
        remainingPx = 0;
      } else {
        remainingPx = (this.progress - 1) * this.grid.cell;
        this.progress = 0;
        if (this.arrive() === 'stop') break;
      }
    }
    this.syncNode();
  }

  private beginStep(): boolean {
    const input = this.cfg.brain.desiredInput({
      grid: this.grid,
      owner: this.cfg.owner,
      node: this.node,
      tracing: this.mode.kind === 'tracing',
    });
    const d = this.chooseDir(input.dx, input.dy);
    if (d === null) return false;

    const cand: Node = { i: this.node.i + d.dx, j: this.node.j + d.dy };
    if (!this.grid.inBoundsNode(cand.i, cand.j)) {
      this.dir = d;
      return false;
    }

    if (this.mode.kind === 'safe' && !this.grid.isSafeNode(cand.i, cand.j, this.cfg.owner)) {
      this.mode = { kind: 'tracing', traceNodes: [this.node], openSet: new Set(), lastDir: d };
    }

    this.dir = d;
    this.target = cand;
    this.progress = 0;
    return true;
  }

  private arrive(): 'continue' | 'stop' {
    const reached = this.target!;
    this.node = reached;
    this.target = null;

    if (this.mode.kind === 'tracing') {
      if (this.grid.isSafeNode(reached.i, reached.j, this.cfg.owner)) {
        this.mode.traceNodes.push(reached);
        const nodes = this.mode.traceNodes;
        this.mode = { kind: 'safe' };
        this.dir = null;
        this.cfg.hooks.onTraceClose(nodes);
        return 'stop';
      }

      const key = this.nodeKey(reached.i, reached.j);
      if (this.mode.openSet.has(key)) {
        this.die();
        return 'stop';
      }
      this.mode.openSet.add(key);
      this.mode.traceNodes.push(reached);
      this.mode.lastDir = this.dir!;
    }

    return 'continue';
  }

  private chooseDir(dx: number, dy: number): Dir | null {
    const cur = this.dir;
    const curH = cur !== null && cur.dx !== 0;
    const curV = cur !== null && cur.dy !== 0;

    let d: Dir | null = null;
    if (curH && dy !== 0) d = { dx: 0, dy: Math.sign(dy) };
    else if (curV && dx !== 0) d = { dx: Math.sign(dx), dy: 0 };
    else if (dx !== 0) d = { dx: Math.sign(dx), dy: 0 };
    else if (dy !== 0) d = { dx: 0, dy: Math.sign(dy) };

    if (this.mode.kind === 'tracing') {
      const last = this.mode.lastDir;
      if (d === null) return last; // momentum — tracing never stops
      if (d.dx === -last.dx && d.dy === -last.dy) return last; // ignore reversal onto own line
    }
    return d;
  }

  private die(): void {
    // Self-cross ends the match (the other side wins). The board freezes until
    // restart, so we don't respawn here — GameLoop resets everything then.
    this.cfg.hooks.onDeath();
  }

  private nodeKey(i: number, j: number): number {
    return j * (this.grid.cols + 1) + i;
  }

  private worldPos(): Point {
    const a = this.grid.nodeToWorld(this.node.i, this.node.j);
    if (this.target === null) return a;
    const b = this.grid.nodeToWorld(this.target.i, this.target.j);
    return {
      x: a.x + (b.x - a.x) * this.progress,
      y: a.y + (b.y - a.y) * this.progress,
    };
  }

  private syncNode(): void {
    const p = this.worldPos();
    this.node2d.position.set(p.x, p.y);
  }
}
