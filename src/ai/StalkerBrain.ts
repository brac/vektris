import type { BrainContext, ClaimerBrain, Dir } from '../game/Claimer.ts';
import { Owner, type Grid, type OwnerValue } from '../game/Grid.ts';
import type { Node } from '../utils/types.ts';
import { logEvent } from '../debug/log.ts';

// --- Personality / tuning knobs ---------------------------------------------
// Balanced opportunist: roughly even split across intents. Bump a weight to
// shift the rival's character (e.g. raid: 3 makes it aggressive).
type Intent = 'expand' | 'raid' | 'roam';
const INTENT_WEIGHTS: Record<Intent, number> = { expand: 1, raid: 1, roam: 1 };

// Strikes worked in one target area before re-rolling intent + picking a new
// far target.
const STRIKES_MIN = 2;
const STRIKES_MAX = 4;

// Strike rectangle size ranges per intent, in cells [depthMin, depthMax,
// widthMin, widthMax]. Raids are quick shallow cuts; expansions grab deep.
const STRIKE_SIZES: Record<Intent, readonly [number, number, number, number]> = {
  expand: [20, 60, 15, 45],
  raid: [8, 28, 6, 22],
  roam: [12, 40, 10, 32],
};

const BOARD_FRACTION = 0.4; // per-strike cap vs board, so the claimed side is the smaller one
const STRIKE_RADIUS = 30; // if we happen to reach within this many cells of the target, strike now
const MIN_TRAVEL_STEPS = 2; // short randomized approach walk toward the target before striking
const MAX_TRAVEL_STEPS = 30; // (the target only biases direction — it isn't a place we must arrive at)
const HARD_TRAVEL_CAP = 300; // safety: abandon a target that can't be progressed toward
const SAMPLE_TRIES = 48; // random cells sampled when picking a target
const MAX_BFS = 12000;

const ZERO: Dir = { dx: 0, dy: 0 };
const CARDINALS: readonly Dir[] = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

type Phase = 'plan' | 'travel' | 'in' | 'lateral' | 'back' | 'return';
const isStrikePhase = (p: Phase): boolean =>
  p === 'in' || p === 'lateral' || p === 'back' || p === 'return';

// Player-like rival: picks an intent, picks a target somewhere on the board,
// travels there over its own safe ground, and carves toward it — then moves on.
// Scattered targets + travel break the robotic edge-sweep; the raid intent makes
// it contest the player's territory.
export class StalkerBrain implements ClaimerBrain {
  private phase: Phase = 'plan';
  private intent: Intent = 'expand';
  private target: Node | null = null;
  private strikesLeft = 0;
  private travelSteps = 0;
  private travelGoal = 0;

  private inDir: Dir = ZERO;
  private latDir: Dir = ZERO;
  private remaining = 0;
  private depthLen = 0;
  private latLen = 0;
  private started = false;
  private loggedStuck = false;
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  reset(): void {
    this.phase = 'plan';
    this.target = null;
    this.strikesLeft = 0;
    this.travelSteps = 0;
    this.started = false;
    this.loggedStuck = false;
  }

  desiredInput(ctx: BrainContext): Dir {
    // A strike ends when the trace reconnects to home base (tracing flips off).
    if (isStrikePhase(this.phase) && this.started && !ctx.tracing) {
      this.started = false;
      this.strikesLeft--;
      if (this.strikesLeft > 0) {
        this.phase = 'travel';
        this.beginTravel();
      } else {
        this.phase = 'plan';
      }
    }
    if (ctx.tracing) this.started = true;

    if (this.phase === 'plan') {
      this.plan(ctx);
      this.phase = 'travel';
    }
    if (this.phase === 'travel') {
      return this.travel(ctx);
    }
    return this.executeStrike();
  }

  private plan(ctx: BrainContext): void {
    if (this.strikesLeft <= 0) {
      this.intent = this.rollIntent();
      this.strikesLeft = this.randInt(STRIKES_MIN, STRIKES_MAX);
    }
    this.target = this.pickTarget(ctx.grid, this.intent);
    this.beginTravel();
    logEvent('stalker', `plan ${this.intent} → (${this.target.i},${this.target.j}) strikes=${this.strikesLeft}`);
  }

  private beginTravel(): void {
    this.travelSteps = 0;
    this.travelGoal = this.randInt(MIN_TRAVEL_STEPS, MAX_TRAVEL_STEPS);
  }

  private travel(ctx: BrainContext): Dir {
    const { grid, node, owner } = ctx;
    const target = this.target ?? { i: node.i, j: node.j };
    this.travelSteps++;

    const sd = strikeDirToward(grid, node, owner, target);

    // Strike once we've taken a short approach walk and have an opening. The
    // target only biases direction — we never need to *reach* it, so a deep
    // interior target can't trap us in a perimeter crawl.
    if (sd && (this.travelSteps >= this.travelGoal || manhattan(node, target) <= STRIKE_RADIUS)) {
      this.beginStrike(grid, node, sd);
      return this.inDir;
    }

    // Otherwise edge toward the target over safe ground.
    const step = stepToward(grid, node, owner, target);
    if (step) {
      this.loggedStuck = false;
      return step;
    }

    // Can't progress toward the target: strike here if we can, else re-plan.
    if (sd) {
      this.beginStrike(grid, node, sd);
      return this.inDir;
    }
    if (this.travelSteps > HARD_TRAVEL_CAP) {
      this.strikesLeft = 0;
      this.phase = 'plan';
      return ZERO;
    }
    const safe = anySafeNeighbor(grid, node, owner);
    if (safe) return safe;

    this.strikesLeft = 0;
    this.phase = 'plan';
    if (!this.loggedStuck) {
      logEvent('stalker', `boxed @(${node.i},${node.j})`);
      this.loggedStuck = true;
    }
    return ZERO;
  }

  // Four-sided rectangle: in → lateral → back → return-to-launch. The return leg
  // is what guarantees a prompt, clean close — the launch node is safe, so the
  // trace reconnects there instead of driving off across open space. Any leg may
  // close early if it reaches safe ground (the claimer auto-closes); the counts
  // just bound each side.
  private executeStrike(): Dir {
    if (this.phase === 'in' && this.remaining <= 0) {
      this.phase = 'lateral';
      this.remaining = this.latLen;
    }
    if (this.phase === 'lateral' && this.remaining <= 0) {
      this.phase = 'back';
      this.remaining = this.depthLen;
    }
    if (this.phase === 'back' && this.remaining <= 0) {
      this.phase = 'return';
      this.remaining = this.latLen;
    }
    if (this.phase === 'in') {
      this.remaining--;
      return this.inDir;
    }
    if (this.phase === 'lateral') {
      this.remaining--;
      return this.latDir;
    }
    if (this.phase === 'back') {
      this.remaining--;
      return { dx: -this.inDir.dx, dy: -this.inDir.dy };
    }
    this.remaining--;
    return { dx: -this.latDir.dx, dy: -this.latDir.dy }; // return toward the launch node
  }

  private beginStrike(grid: Grid, node: Node, inw: Dir): void {
    const [dMin, dMax, wMin, wMax] = STRIKE_SIZES[this.intent];
    const maxDepthCells = Math.max(2, Math.floor(Math.min(grid.cols, grid.rows) * BOARD_FRACTION));
    const inRoom = availableRun(grid, node, inw);
    const depth = clamp(this.randInt(dMin, dMax), 2, Math.min(maxDepthCells, inRoom - 1));

    const latA: Dir = { dx: inw.dy, dy: inw.dx };
    const latB: Dir = { dx: -inw.dy, dy: -inw.dx };
    const roomA = availableRun(grid, node, latA);
    const roomB = availableRun(grid, node, latB);
    const lat = roomA >= roomB ? latA : latB;
    const maxWidthCells = Math.max(2, Math.floor(Math.max(grid.cols, grid.rows) * BOARD_FRACTION));
    const width = clamp(this.randInt(wMin, wMax), 2, Math.min(maxWidthCells, Math.max(roomA, roomB) - 1));

    this.inDir = inw;
    this.latDir = lat;
    this.depthLen = depth;
    this.latLen = width;
    this.remaining = depth - 1; // travel() already returned the first inward step
    this.phase = 'in';
    this.loggedStuck = false;

    logEvent('stalker', `${this.intent} strike @(${node.i},${node.j}) in(${inw.dx},${inw.dy}) depth=${depth} width=${width}`, {
      intent: this.intent,
      launch: { i: node.i, j: node.j },
      target: this.target,
      depth,
      width,
    });
  }

  private rollIntent(): Intent {
    const intents = Object.keys(INTENT_WEIGHTS) as Intent[];
    const total = intents.reduce((s, k) => s + INTENT_WEIGHTS[k], 0);
    let r = this.rng() * total;
    for (const k of intents) {
      r -= INTENT_WEIGHTS[k];
      if (r < 0) return k;
    }
    return 'expand';
  }

  private pickTarget(grid: Grid, intent: Intent): Node {
    if (intent === 'roam') return this.randomNode(grid);
    const want: OwnerValue = intent === 'raid' ? Owner.Player : Owner.Empty;
    for (let n = 0; n < SAMPLE_TRIES; n++) {
      const ci = this.randInt(0, grid.cols - 1);
      const cj = this.randInt(0, grid.rows - 1);
      if (grid.cellOwnerAt(ci, cj) === want) return { i: ci, j: cj };
    }
    return this.randomNode(grid); // nothing of that kind found — fall back to anywhere
  }

  private randomNode(grid: Grid): Node {
    return { i: this.randInt(0, grid.cols), j: this.randInt(0, grid.rows) };
  }

  private randInt(lo: number, hi: number): number {
    return lo + Math.floor(this.rng() * (hi - lo + 1));
  }
}

const manhattan = (a: Node, b: Node): number => Math.abs(a.i - b.i) + Math.abs(a.j - b.j);

// An open (claimable) direction from `node`, preferring the one pointing toward
// `target`. Null if the node is fully surrounded by home base.
const strikeDirToward = (grid: Grid, node: Node, owner: OwnerValue, target: Node): Dir | null => {
  let best: Dir | null = null;
  let bestScore = -Infinity;
  for (const d of CARDINALS) {
    const ni = node.i + d.dx;
    const nj = node.j + d.dy;
    if (!grid.inBoundsNode(ni, nj) || grid.isSafeNode(ni, nj, owner)) continue;
    const score = d.dx * Math.sign(target.i - node.i) + d.dy * Math.sign(target.j - node.j);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
};

// Greedy step toward target over safe ground; BFS fallback when greedy stalls.
const stepToward = (grid: Grid, node: Node, owner: OwnerValue, target: Node): Dir | null => {
  let best: Dir | null = null;
  let bestDist = manhattan(node, target);
  for (const d of CARDINALS) {
    const ni = node.i + d.dx;
    const nj = node.j + d.dy;
    if (!grid.inBoundsNode(ni, nj) || !grid.isSafeNode(ni, nj, owner)) continue;
    const dist = manhattan({ i: ni, j: nj }, target);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best ?? stepToFrontier(grid, node, owner);
};

const anySafeNeighbor = (grid: Grid, node: Node, owner: OwnerValue): Dir | null => {
  for (const d of CARDINALS) {
    const ni = node.i + d.dx;
    const nj = node.j + d.dy;
    if (grid.inBoundsNode(ni, nj) && grid.isSafeNode(ni, nj, owner)) return d;
  }
  return null;
};

// BFS over safe nodes to the nearest frontier (safe node with an opening),
// returning the first step toward it. Bounded so a big territory can't stall.
const stepToFrontier = (grid: Grid, start: Node, owner: OwnerValue): Dir | null => {
  const stride = grid.cols + 1;
  const visited = new Set<number>([start.j * stride + start.i]);
  const queue: { i: number; j: number; first: Dir | null }[] = [{ i: start.i, j: start.j, first: null }];
  let head = 0;

  while (head < queue.length && head < MAX_BFS) {
    const cur = queue[head++]!;
    if (cur.first !== null && hasOpening(grid, cur, owner)) return cur.first;
    for (const d of CARDINALS) {
      const ni = cur.i + d.dx;
      const nj = cur.j + d.dy;
      if (!grid.inBoundsNode(ni, nj) || !grid.isSafeNode(ni, nj, owner)) continue;
      const k = nj * stride + ni;
      if (visited.has(k)) continue;
      visited.add(k);
      queue.push({ i: ni, j: nj, first: cur.first ?? d });
    }
  }
  return null;
};

const hasOpening = (grid: Grid, node: { i: number; j: number }, owner: OwnerValue): boolean => {
  for (const d of CARDINALS) {
    const ni = node.i + d.dx;
    const nj = node.j + d.dy;
    if (grid.inBoundsNode(ni, nj) && !grid.isSafeNode(ni, nj, owner)) return true;
  }
  return false;
};

const availableRun = (grid: Grid, node: Node, dir: Dir): number => {
  let steps = 0;
  let i = node.i;
  let j = node.j;
  while (steps < 256) {
    const ni = i + dir.dx;
    const nj = j + dir.dy;
    if (!grid.inBoundsNode(ni, nj)) break;
    i = ni;
    j = nj;
    steps++;
  }
  return steps;
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
