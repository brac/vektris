import { Container, Text } from 'pixi.js';
import { COLOR, FONT } from '../styles/tokens.ts';

const formatPercent = (pct: number): string => pct.toFixed(1).padStart(5, ' ');

export class HUD {
  readonly view: Container;
  private readonly youText: Text;
  private readonly rivalText: Text;

  constructor() {
    this.view = new Container();

    this.youText = new Text({
      text: 'YOU     0.0%',
      style: { fontFamily: FONT.family, fontSize: 13, fill: COLOR.playerNode, letterSpacing: 2 },
    });
    this.youText.alpha = 0.85;
    this.youText.position.set(24, 20);

    this.rivalText = new Text({
      text: 'RIVAL   0.0%',
      style: { fontFamily: FONT.family, fontSize: 13, fill: COLOR.thread, letterSpacing: 2 },
    });
    this.rivalText.alpha = 0.85;
    this.rivalText.position.set(24, 40);

    this.view.addChild(this.youText);
    this.view.addChild(this.rivalText);
  }

  setPercents(player: number, stalker: number): void {
    this.youText.text = `YOU   ${formatPercent(player)}%`;
    this.rivalText.text = `RIVAL ${formatPercent(stalker)}%`;
  }
}
