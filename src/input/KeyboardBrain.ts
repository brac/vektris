import { isAnyDown, KEYS } from './Keyboard.ts';
import type { ClaimerBrain, Dir } from '../game/Claimer.ts';

// Drives a Claimer from the keyboard. Stateless — just reads the current keys.
export class KeyboardBrain implements ClaimerBrain {
  desiredInput(): Dir {
    return {
      dx: (isAnyDown(...KEYS.right) ? 1 : 0) - (isAnyDown(...KEYS.left) ? 1 : 0),
      dy: (isAnyDown(...KEYS.down) ? 1 : 0) - (isAnyDown(...KEYS.up) ? 1 : 0),
    };
  }

  reset(): void {
    // no state
  }
}
