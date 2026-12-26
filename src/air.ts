import { smooth } from './math.js';

/** One wind for everything, in px/s. A gust front travels across the screen, so it reaches neighbours in turn. */
export function wind(x: number, y: number, t: number) {
  const p = t - x / 420;
  const breath = Math.sin(p * 0.31) + 0.6 * Math.sin(p * 0.173 + 1.7) + 0.4 * Math.sin(p * 0.67 + y / 500);
  return 11 + 6 * breath + 46 * smooth(0.75, 1.9, breath);
}

/** Slowly drifting thick and thin patches, 0 to 1. */
export function patch(x: number, y: number, t: number) {
  const a = Math.sin(x / 210 - t * 0.11 + 1.3 * Math.sin(y / 330 + t * 0.05));
  const b = Math.sin(y / 190 - t * 0.17 + 1.1 * Math.sin(x / 390 - t * 0.04) + 2);
  return smooth(-1.1, 1.1, a + b);
}
