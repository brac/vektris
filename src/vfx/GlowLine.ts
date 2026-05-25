import { Container, Graphics } from 'pixi.js';
import { GlowFilter } from 'pixi-filters';
import { SIZE } from '../styles/tokens.ts';
import type { Point } from '../utils/types.ts';

export class GlowLine {
  readonly view: Container;
  private readonly line: Graphics;
  private readonly color: number;

  constructor(color: number) {
    this.color = color;
    this.view = new Container();
    this.line = new Graphics();
    this.line.filters = [
      new GlowFilter({
        color,
        distance: SIZE.traceGlowDistance,
        outerStrength: SIZE.traceGlowStrength,
        innerStrength: 0,
        quality: 0.3,
      }),
    ];
    this.view.addChild(this.line);
  }

  update(points: readonly Point[]): void {
    this.line.clear();
    if (points.length < 2) return;

    this.line.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 1; i < points.length; i++) {
      this.line.lineTo(points[i]!.x, points[i]!.y);
    }
    this.line.stroke({ width: SIZE.traceWidth, color: this.color, alpha: 0.95 });
  }

  clear(): void {
    this.line.clear();
  }
}
