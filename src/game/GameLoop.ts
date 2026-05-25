import type { Application } from 'pixi.js';
import { Container } from 'pixi.js';
import { GridBackground } from '../ui/GridBackground.ts';
import { HUD } from '../ui/HUD.ts';
import { GameOver } from '../ui/GameOver.ts';
import { Claimer } from './Claimer.ts';
import { Grid, Owner, type OwnerValue } from './Grid.ts';
import { KeyboardBrain } from '../input/KeyboardBrain.ts';
import { StalkerBrain } from '../ai/StalkerBrain.ts';
import { GlowLine } from '../vfx/GlowLine.ts';
import { ClaimFill } from '../vfx/ClaimFill.ts';
import { Flash } from '../vfx/Flash.ts';
import { COLOR, GAME, SIZE } from '../styles/tokens.ts';
import { logEvent } from '../debug/log.ts';
import type { Node, Rect } from '../utils/types.ts';

type MatchState = 'running' | 'over';

const computePlayfield = (screenWidth: number, screenHeight: number): Rect => {
  const m = SIZE.playfieldMargin;
  return {
    x: m,
    y: m,
    width: Math.max(0, screenWidth - 2 * m),
    height: Math.max(0, screenHeight - 2 * m),
  };
};

const ownerName = (owner: OwnerValue): string => (owner === Owner.Player ? 'player' : 'stalker');

export class GameLoop {
  readonly stage: Container;
  private readonly app: Application;
  private readonly background: GridBackground;
  private readonly grid: Grid;
  private readonly playerFill: ClaimFill;
  private readonly stalkerFill: ClaimFill;
  private readonly playerTrace: GlowLine;
  private readonly stalkerTrace: GlowLine;
  private readonly player: Claimer;
  private readonly stalker: Claimer;
  private readonly hud: HUD;
  private readonly gameOver: GameOver;
  private readonly flash: Flash;
  private playfield: Rect;
  private state: MatchState = 'running';

  constructor(app: Application) {
    this.app = app;
    this.stage = new Container();
    this.playfield = computePlayfield(app.screen.width, app.screen.height);

    this.background = new GridBackground();
    this.background.rebuild(this.playfield);

    this.grid = new Grid(this.playfield);

    this.playerFill = new ClaimFill(Owner.Player, COLOR.claimedFill);
    this.stalkerFill = new ClaimFill(Owner.Stalker, COLOR.thread);
    this.playerTrace = new GlowLine(COLOR.traceLine);
    this.stalkerTrace = new GlowLine(COLOR.thread);

    this.player = new Claimer(this.grid, {
      owner: Owner.Player,
      nodeColor: COLOR.playerNode,
      glowColor: COLOR.playerGlow,
      startAt: () => ({ i: 0, j: 0 }),
      brain: new KeyboardBrain(),
      hooks: {
        onTraceClose: (nodes) => this.handleClaim(nodes, Owner.Player),
        onDeath: () => this.endMatch(Owner.Stalker, 'YOU CROSSED YOUR OWN LINE'),
      },
    });

    this.stalker = new Claimer(this.grid, {
      owner: Owner.Stalker,
      nodeColor: COLOR.thread,
      glowColor: COLOR.thread,
      startAt: (g) => ({ i: g.cols, j: g.rows }),
      brain: new StalkerBrain(),
      hooks: {
        onTraceClose: (nodes) => this.handleClaim(nodes, Owner.Stalker),
        onDeath: () => this.endMatch(Owner.Player, 'RIVAL CROSSED ITS OWN LINE'),
      },
    });

    this.hud = new HUD();
    this.gameOver = new GameOver();
    this.gameOver.resize(app.screen.width, app.screen.height);
    this.flash = new Flash();
    this.flash.resize(app.screen.width, app.screen.height);

    this.stage.addChild(this.background.view);
    this.stage.addChild(this.playerFill.view);
    this.stage.addChild(this.stalkerFill.view);
    this.stage.addChild(this.playerTrace.view);
    this.stage.addChild(this.stalkerTrace.view);
    this.stage.addChild(this.player.view);
    this.stage.addChild(this.stalker.view);
    this.stage.addChild(this.hud.view);
    this.stage.addChild(this.flash.view);
    this.stage.addChild(this.gameOver.view);

    this.app.stage.addChild(this.stage);

    this.app.ticker.add(this.tick);
    this.app.renderer.on('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKey);
  }

  private tick = (): void => {
    const dtMs = this.app.ticker.deltaMS;
    if (this.state === 'running') {
      this.player.update(dtMs);
      this.stalker.update(dtMs);
      this.playerTrace.update(this.player.getTraceWorld());
      this.stalkerTrace.update(this.stalker.getTraceWorld());
    }
    this.flash.update(dtMs);
  };

  private handleClaim = (nodes: readonly Node[], claimer: OwnerValue): void => {
    if (this.state === 'over') return;

    const claimed = this.grid.claimFromTrace(nodes, claimer);
    if (claimed.length === 0) return;

    this.refreshTerritory();
    const pct = this.grid.percentOwned(claimer);
    logEvent(ownerName(claimer), `claim +${claimed.length} cells → ${pct.toFixed(1)}%`);

    // Capture: this claim newly walled in the opponent's head or in-progress line.
    const opponent = claimer === Owner.Player ? this.stalker : this.player;
    const trapNode = this.findTrapped(opponent, claimer, new Set(claimed));
    if (trapNode) {
      logEvent('match', `capture @(${trapNode.i},${trapNode.j}) by ${ownerName(claimer)}`);
      this.endMatch(claimer, claimer === Owner.Player ? 'RIVAL CAPTURED' : 'YOU WERE CAPTURED');
      return;
    }

    // Territory domination.
    if (pct >= GAME.winPercent) {
      this.endMatch(claimer, 'TERRITORY DOMINATED');
    }
  };

  // The opponent is captured if this claim newly walls in their head or any node
  // of their active trace. Returns the offending node, or null.
  private findTrapped(
    opponent: Claimer,
    claimer: OwnerValue,
    newlyClaimed: ReadonlySet<number>,
  ): Node | null {
    const head = opponent.getNode();
    if (this.grid.isTrappedAt(head.i, head.j, claimer, newlyClaimed)) return head;
    for (const n of opponent.getTraceNodes()) {
      if (this.grid.isTrappedAt(n.i, n.j, claimer, newlyClaimed)) return n;
    }
    return null;
  }

  // Any claim can overwrite the other side's cells, so both fills + the HUD refresh.
  private refreshTerritory(): void {
    this.playerFill.redraw(this.grid);
    this.stalkerFill.redraw(this.grid);
    this.hud.setPercents(
      this.grid.percentOwned(Owner.Player),
      this.grid.percentOwned(Owner.Stalker),
    );
  }

  private endMatch(winner: OwnerValue, reason: string): void {
    if (this.state === 'over') return;
    this.state = 'over';
    logEvent('match', `over — ${ownerName(winner)} wins (${reason})`);
    this.gameOver.show(winner === Owner.Player, reason);
    this.flash.trigger();
  }

  private restart(): void {
    this.grid.reset(this.playfield);
    this.player.reset();
    this.stalker.reset();
    this.playerFill.clear();
    this.stalkerFill.clear();
    this.playerTrace.clear();
    this.stalkerTrace.clear();
    this.hud.setPercents(0, 0);
    this.gameOver.hide();
    this.state = 'running';
    logEvent('match', 'restart');
  }

  private handleKey = (e: KeyboardEvent): void => {
    if (this.state === 'over' && (e.code === 'Space' || e.code === 'Enter')) {
      this.restart();
    }
  };

  private handleResize = (): void => {
    this.playfield = computePlayfield(this.app.screen.width, this.app.screen.height);
    this.background.rebuild(this.playfield);
    this.grid.reset(this.playfield);
    this.player.reset();
    this.stalker.reset();
    this.playerFill.clear();
    this.stalkerFill.clear();
    this.playerTrace.clear();
    this.stalkerTrace.clear();
    this.hud.setPercents(0, 0);
    this.gameOver.resize(this.app.screen.width, this.app.screen.height);
    this.gameOver.hide();
    this.flash.resize(this.app.screen.width, this.app.screen.height);
    // A resize fully resets the board, so the match returns to running rather
    // than leaving a stale Game Over overlay frozen over a fresh board.
    this.state = 'running';
  };

  destroy(): void {
    this.app.ticker.remove(this.tick);
    this.app.renderer.off('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKey);
  }
}
