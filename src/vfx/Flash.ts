import { Container, Graphics } from 'pixi.js';

const FADE_MS = 280;

export class Flash {
  readonly view: Container;
  private readonly rect: Graphics;
  private remainingMs = 0;

  constructor() {
    this.view = new Container();
    this.rect = new Graphics();
    this.view.addChild(this.rect);
    this.view.visible = false;
  }

  resize(width: number, height: number): void {
    this.rect.clear();
    this.rect.rect(0, 0, width, height);
    this.rect.fill({ color: 0xffffff });
  }

  trigger(): void {
    this.remainingMs = FADE_MS;
    this.view.visible = true;
    this.view.alpha = 0.75;
  }

  update(dtMs: number): void {
    if (this.remainingMs <= 0) return;
    this.remainingMs = Math.max(0, this.remainingMs - dtMs);
    if (this.remainingMs <= 0) {
      this.view.visible = false;
      this.view.alpha = 0;
      return;
    }
    this.view.alpha = (this.remainingMs / FADE_MS) * 0.75;
  }
}
