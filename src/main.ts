import { Application } from 'pixi.js';
import { COLOR } from './styles/tokens.ts';
import { attach as attachKeyboard } from './input/Keyboard.ts';
import { GameLoop } from './game/GameLoop.ts';
import { installDebugApi } from './debug/log.ts';

async function boot(): Promise<void> {
  const app = new Application();

  await app.init({
    resizeTo: window,
    antialias: true,
    backgroundColor: COLOR.background,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1,
    preference: 'webgl',
  });

  const host = document.getElementById('app');
  if (!host) throw new Error('#app host element not found');
  host.appendChild(app.canvas);

  attachKeyboard();
  installDebugApi();

  new GameLoop(app);
}

boot().catch((err: unknown) => {
  console.error('[vektris] boot failed', err);
});
