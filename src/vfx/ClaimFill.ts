import { Container, Graphics } from 'pixi.js';
import { Grid, type OwnerValue } from '../game/Grid.ts';

export class ClaimFill {
  readonly view: Container;
  private readonly graphics: Graphics;
  private readonly owner: OwnerValue;
  private readonly color: number;

  constructor(owner: OwnerValue, color: number) {
    this.owner = owner;
    this.color = color;
    this.view = new Container();
    this.graphics = new Graphics();
    // No filter: the fill is a solid opaque mass that can cover most of the
    // screen, and a per-frame glow over that area tanks the framerate.
    this.view.addChild(this.graphics);
  }

  // Redraw this owner's territory as merged horizontal spans — cheap at full board.
  redraw(grid: Grid): void {
    this.graphics.clear();
    grid.forEachOwnedRowSpan(this.owner, (x, y, width, height) => {
      this.graphics.rect(x, y, width, height);
    });
    this.graphics.fill({ color: this.color });
  }

  clear(): void {
    this.graphics.clear();
  }
}
