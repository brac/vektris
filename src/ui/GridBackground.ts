import { Container, Graphics } from 'pixi.js';
import type { Rect } from '../utils/types.ts';
import { ALPHA, COLOR, SIZE } from '../styles/tokens.ts';

export class GridBackground {
  readonly view: Container;
  private readonly grid: Graphics;
  private readonly border: Graphics;

  constructor() {
    this.view = new Container();
    this.grid = new Graphics();
    this.border = new Graphics();
    this.view.addChild(this.grid);
    this.view.addChild(this.border);
  }

  rebuild(playfield: Rect): void {
    this.drawHexGrid(playfield);
    this.drawBorder(playfield);
  }

  private drawHexGrid(playfield: Rect): void {
    const g = this.grid;
    g.clear();

    const spacing = SIZE.hexGridSpacing;
    const hexRadius = spacing / 2;
    const hexHeight = Math.sqrt(3) * hexRadius;
    const horizontalStep = 1.5 * hexRadius;

    const cols = Math.ceil(playfield.width / horizontalStep) + 2;
    const rows = Math.ceil(playfield.height / hexHeight) + 2;

    for (let col = -1; col < cols; col++) {
      for (let row = -1; row < rows; row++) {
        const cx = playfield.x + col * horizontalStep;
        const cy = playfield.y + row * hexHeight + (col % 2 === 0 ? 0 : hexHeight / 2);
        this.tracePointyHex(g, cx, cy, hexRadius);
      }
    }

    g.stroke({ width: SIZE.gridLineWidth, color: COLOR.gridLine, alpha: ALPHA.gridLine });
  }

  private tracePointyHex(g: Graphics, cx: number, cy: number, r: number): void {
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
  }

  private drawBorder(playfield: Rect): void {
    const g = this.border;
    g.clear();
    g.rect(playfield.x, playfield.y, playfield.width, playfield.height);
    g.stroke({
      width: SIZE.playfieldBorderWidth,
      color: COLOR.playfieldBorder,
      alpha: ALPHA.playfieldBorder,
    });
  }
}
