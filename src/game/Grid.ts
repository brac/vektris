import { SIZE } from '../styles/tokens.ts';
import type { Node, Point, Rect } from '../utils/types.ts';

export const Owner = {
  Empty: 0,
  Player: 1,
  Stalker: 2,
} as const;
export type OwnerValue = (typeof Owner)[keyof typeof Owner];

type Cell = { readonly ci: number; readonly cj: number };

// The playfield as a grid of owned cells, plus the lattice of nodes claimers
// travel along. Cells are indexed [0,cols)×[0,rows); nodes are [0,cols]×[0,rows].
export class Grid {
  readonly cell: number;
  cols = 0;
  rows = 0;
  private origin: Point = { x: 0, y: 0 };
  private owner = new Uint8Array(0);
  // Generation stamps for flood fill — Uint32 so the stamp never wraps in a session.
  private visited = new Uint32Array(0);
  private gen = 0;

  constructor(playfield: Rect) {
    this.cell = SIZE.cell;
    this.reset(playfield);
  }

  reset(playfield: Rect): void {
    this.cols = Math.max(1, Math.floor(playfield.width / this.cell));
    this.rows = Math.max(1, Math.floor(playfield.height / this.cell));
    this.origin = { x: playfield.x, y: playfield.y };
    this.owner = new Uint8Array(this.cols * this.rows);
    this.visited = new Uint32Array(this.cols * this.rows);
    this.gen = 0;
  }

  nodeToWorld(i: number, j: number): Point {
    return { x: this.origin.x + i * this.cell, y: this.origin.y + j * this.cell };
  }

  inBoundsNode(i: number, j: number): boolean {
    return i >= 0 && i <= this.cols && j >= 0 && j <= this.rows;
  }

  onPerimeterNode(i: number, j: number): boolean {
    return i === 0 || i === this.cols || j === 0 || j === this.rows;
  }

  // A node is safe (home base) for `owner` if it's on the perimeter or touches a
  // cell that owner controls. The perimeter is shared launchable ground.
  isSafeNode(i: number, j: number, owner: OwnerValue): boolean {
    if (this.onPerimeterNode(i, j)) return true;
    return (
      this.cellOwner(i - 1, j - 1) === owner ||
      this.cellOwner(i, j - 1) === owner ||
      this.cellOwner(i - 1, j) === owner ||
      this.cellOwner(i, j) === owner
    );
  }

  // True if the node is walled in by `owner` — all four surrounding cells are
  // theirs AND at least one was just claimed in this op. The "newly claimed"
  // requirement distinguishes being trapped (fatal) from merely standing in /
  // tracing through the opponent's pre-existing territory (raiding, allowed).
  isTrappedAt(i: number, j: number, owner: OwnerValue, newlyClaimed: ReadonlySet<number>): boolean {
    const cells: ReadonlyArray<readonly [number, number]> = [
      [i - 1, j - 1],
      [i, j - 1],
      [i - 1, j],
      [i, j],
    ];
    let anyNew = false;
    for (const [ci, cj] of cells) {
      if (ci < 0 || ci >= this.cols || cj < 0 || cj >= this.rows) return false;
      const idx = cj * this.cols + ci;
      if (this.owner[idx] !== owner) return false;
      if (newlyClaimed.has(idx)) anyNew = true;
    }
    return anyNew;
  }

  ownedCount(owner: OwnerValue): number {
    let n = 0;
    for (let k = 0; k < this.owner.length; k++) {
      if (this.owner[k] === owner) n++;
    }
    return n;
  }

  percentOwned(owner: OwnerValue): number {
    const total = this.cols * this.rows;
    return total > 0 ? (this.ownedCount(owner) / total) * 100 : 0;
  }

  // Emits an owner's territory as merged horizontal spans (one call per contiguous
  // run in a row). Far fewer rects than one-per-cell, so tessellation stays cheap.
  forEachOwnedRowSpan(
    owner: OwnerValue,
    fn: (x: number, y: number, width: number, height: number) => void,
  ): void {
    for (let cj = 0; cj < this.rows; cj++) {
      let ci = 0;
      while (ci < this.cols) {
        if (this.owner[cj * this.cols + ci] !== owner) {
          ci++;
          continue;
        }
        const start = ci;
        while (ci < this.cols && this.owner[cj * this.cols + ci] === owner) ci++;
        fn(
          this.origin.x + start * this.cell,
          this.origin.y + cj * this.cell,
          (ci - start) * this.cell,
          this.cell,
        );
      }
    }
  }

  // Close a trace and claim the smaller enclosed region for `claimer`. The region
  // may include opponent cells, which are overwritten (claim-over-color).
  // Returns the indices of the cells claimed (empty if nothing was enclosed).
  claimFromTrace(traceNodes: readonly Node[], claimer: OwnerValue): number[] {
    if (traceNodes.length < 2) return [];

    const hBlocked = new Set<number>();
    const vBlocked = new Set<number>();
    this.buildBlockedEdges(traceNodes, hBlocked, vBlocked);

    for (let s = 0; s + 1 < traceNodes.length; s++) {
      const flanks = this.flankCells(traceNodes[s]!, traceNodes[s + 1]!);
      if (!flanks) continue;
      const [f1, f2] = flanks;
      if (!this.isClaimable(f1.ci, f1.cj, claimer) || !this.isClaimable(f2.ci, f2.cj, claimer)) {
        continue;
      }

      const regionA = this.flood(f1, claimer, hBlocked, vBlocked);
      // If f2 was reached by A's flood, this segment didn't separate the sides.
      if (this.visited[f2.cj * this.cols + f2.ci] === this.gen) continue;
      const regionB = this.flood(f2, claimer, hBlocked, vBlocked);

      const smaller = regionA.length <= regionB.length ? regionA : regionB;
      if (smaller.length === 0) return [];
      for (const idx of smaller) this.owner[idx] = claimer;
      return smaller;
    }
    return [];
  }

  cellOwnerAt(ci: number, cj: number): OwnerValue {
    return this.cellOwner(ci, cj);
  }

  private cellOwner(ci: number, cj: number): OwnerValue {
    if (ci < 0 || ci >= this.cols || cj < 0 || cj >= this.rows) return Owner.Empty;
    return this.owner[cj * this.cols + ci] as OwnerValue;
  }

  // A cell is claimable by `claimer` if it's in bounds and not already theirs
  // (empty or opponent — opponent cells get overwritten when enclosed).
  private isClaimable(ci: number, cj: number, claimer: OwnerValue): boolean {
    return (
      ci >= 0 &&
      ci < this.cols &&
      cj >= 0 &&
      cj < this.rows &&
      this.owner[cj * this.cols + ci] !== claimer
    );
  }

  private flankCells(a: Node, b: Node): readonly [Cell, Cell] | null {
    if (a.j === b.j && Math.abs(a.i - b.i) === 1) {
      const i = Math.min(a.i, b.i);
      return [
        { ci: i, cj: a.j - 1 },
        { ci: i, cj: a.j },
      ];
    }
    if (a.i === b.i && Math.abs(a.j - b.j) === 1) {
      const j = Math.min(a.j, b.j);
      return [
        { ci: a.i - 1, cj: j },
        { ci: a.i, cj: j },
      ];
    }
    return null;
  }

  private buildBlockedEdges(
    traceNodes: readonly Node[],
    hBlocked: Set<number>,
    vBlocked: Set<number>,
  ): void {
    for (let s = 0; s + 1 < traceNodes.length; s++) {
      const a = traceNodes[s]!;
      const b = traceNodes[s + 1]!;
      if (a.j === b.j && Math.abs(a.i - b.i) === 1) {
        hBlocked.add(a.j * this.cols + Math.min(a.i, b.i));
      } else if (a.i === b.i && Math.abs(a.j - b.j) === 1) {
        vBlocked.add(Math.min(a.j, b.j) * (this.cols + 1) + a.i);
      }
    }
  }

  // Flood claimable cells from a seed; the claimer's own cells, bounds, and
  // blocked trace edges are walls. Returns the cell indices (stamps `visited`).
  private flood(
    seed: Cell,
    claimer: OwnerValue,
    hBlocked: Set<number>,
    vBlocked: Set<number>,
  ): number[] {
    this.gen++;
    const region: number[] = [];
    if (!this.isClaimable(seed.ci, seed.cj, claimer)) return region;

    const stack: Cell[] = [seed];
    this.visited[seed.cj * this.cols + seed.ci] = this.gen;
    region.push(seed.cj * this.cols + seed.ci);

    while (stack.length > 0) {
      const c = stack.pop()!;
      if (!hBlocked.has(c.cj * this.cols + c.ci)) this.tryVisit(c.ci, c.cj - 1, claimer, region, stack);
      if (!hBlocked.has((c.cj + 1) * this.cols + c.ci)) this.tryVisit(c.ci, c.cj + 1, claimer, region, stack);
      if (!vBlocked.has(c.cj * (this.cols + 1) + c.ci)) this.tryVisit(c.ci - 1, c.cj, claimer, region, stack);
      if (!vBlocked.has(c.cj * (this.cols + 1) + c.ci + 1)) this.tryVisit(c.ci + 1, c.cj, claimer, region, stack);
    }
    return region;
  }

  private tryVisit(
    ci: number,
    cj: number,
    claimer: OwnerValue,
    region: number[],
    stack: Cell[],
  ): void {
    if (ci < 0 || ci >= this.cols || cj < 0 || cj >= this.rows) return;
    const idx = cj * this.cols + ci;
    if (this.owner[idx] === claimer) return; // own territory is a wall
    if (this.visited[idx] === this.gen) return;
    this.visited[idx] = this.gen;
    region.push(idx);
    stack.push({ ci, cj });
  }
}
