import { Container, Graphics, Text } from 'pixi.js';
import { COLOR, FONT } from '../styles/tokens.ts';

export class GameOver {
  readonly view: Container;
  private readonly backdrop: Graphics;
  private readonly title: Text;
  private readonly subtitle: Text;
  private readonly hint: Text;

  constructor() {
    this.view = new Container();
    this.view.visible = false;

    this.backdrop = new Graphics();

    this.title = new Text({
      text: '',
      style: { fontFamily: FONT.family, fontSize: 64, fill: COLOR.hudText, letterSpacing: 6 },
    });
    this.subtitle = new Text({
      text: '',
      style: { fontFamily: FONT.family, fontSize: 18, fill: COLOR.hudText, letterSpacing: 3 },
    });
    this.hint = new Text({
      text: 'PRESS SPACE TO RESTART',
      style: { fontFamily: FONT.family, fontSize: 14, fill: COLOR.hudText, letterSpacing: 4 },
    });
    this.title.anchor.set(0.5);
    this.subtitle.anchor.set(0.5);
    this.hint.anchor.set(0.5);
    this.subtitle.alpha = 0.7;
    this.hint.alpha = 0.45;

    this.view.addChild(this.backdrop, this.title, this.subtitle, this.hint);
  }

  resize(width: number, height: number): void {
    this.backdrop.clear();
    this.backdrop.rect(0, 0, width, height);
    this.backdrop.fill({ color: COLOR.background, alpha: 0.8 });
    const cx = width / 2;
    const cy = height / 2;
    this.title.position.set(cx, cy - 44);
    this.subtitle.position.set(cx, cy + 18);
    this.hint.position.set(cx, cy + 72);
  }

  show(playerWon: boolean, reason: string): void {
    this.title.text = playerWon ? 'YOU WIN' : 'RIVAL WINS';
    this.title.style.fill = playerWon ? COLOR.playerNode : COLOR.thread;
    this.subtitle.text = reason;
    this.view.visible = true;
  }

  hide(): void {
    this.view.visible = false;
  }
}
