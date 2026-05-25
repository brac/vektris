const pressed = new Set<string>();

let attached = false;

const onDown = (e: KeyboardEvent): void => {
  pressed.add(e.code);
};

const onUp = (e: KeyboardEvent): void => {
  pressed.delete(e.code);
};

const onBlur = (): void => {
  pressed.clear();
};

export const attach = (): void => {
  if (attached) return;
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  attached = true;
};

export const detach = (): void => {
  if (!attached) return;
  window.removeEventListener('keydown', onDown);
  window.removeEventListener('keyup', onUp);
  window.removeEventListener('blur', onBlur);
  pressed.clear();
  attached = false;
};

export const isDown = (code: string): boolean => pressed.has(code);

export const isAnyDown = (...codes: readonly string[]): boolean => codes.some((c) => pressed.has(c));

export const KEYS = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
} as const;
