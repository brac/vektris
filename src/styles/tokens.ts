export const COLOR = {
  background: 0x050508,
  gridLine: 0x1a2240,
  playfieldBorder: 0x2a3260,
  playerNode: 0x00f5ff,
  playerGlow: 0x00f5ff,
  traceLine: 0x00f5ff,
  claimedFill: 0x0a1aff,
  thread: 0xff40ff,
  overdrawLow: 0x00f5ff,
  overdrawHigh: 0xff7a00,
  overdrawCritical: 0xff2233,
  shieldHit: 0xff2233,
  hudText: 0xffffff,
} as const;

export const ALPHA = {
  gridLine: 0.12,
  playfieldBorder: 0.6,
  hudText: 0.7,
} as const;

export const SIZE = {
  playerRadius: 6,
  playerGlowDistance: 18,
  playerGlowStrength: 2,
  hexGridSpacing: 36,
  gridLineWidth: 1,
  playfieldBorderWidth: 2,
  playfieldMargin: 48,
  traceWidth: 2,
  traceGlowDistance: 12,
  traceGlowStrength: 1.5,
  // Edge length of one ownership cell, in pixels. Smaller = smoother
  // territory + crisper turns, but more cells to flood-fill.
  cell: 6,
} as const;

export const SPEED = {
  playerPxPerSec: 320,
} as const;

export const TIMING = {
  durationFast: 150,
  durationNormal: 300,
} as const;

export const GAME = {
  winPercent: 90,
} as const;

export const FONT = {
  family: '"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace',
} as const;
