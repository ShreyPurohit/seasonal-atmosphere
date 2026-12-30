import { partsOf, type Day, type Scene, type SceneDefinition } from './scene.js';
import { warn } from './tell.js';

const made: { entries: readonly [string, Scene | null][]; scene: Scene }[] = [];

/**
 * Shows different scenes through the day: `start(byHour({ 6: petals(), 18: fireflies(), 22: null }))`.
 * Each one starts at its hour, from 0 to 23 on the visitor's own clock, and lasts until the next. The last one runs on past midnight.
 * `null` shows nothing. The scenes change while the page is open, one melting slowly into the other.
 * The result is a scene like any other, so it can also be one of the choices in a list.
 */
export function byHour(hours: { readonly [hour: number]: Scene | null }): Scene {
  const entries = Object.entries(hours);
  // The same hours and scenes give the same result, so React sees no change when it renders again.
  const known = made.find((m) => m.entries.length === entries.length && m.entries.every(([h, s], i) => h === entries[i][0] && s === entries[i][1]));
  if (known) return known.scene;
  const day: [number, readonly SceneDefinition[]][] = [];
  for (const [key, scene] of entries) {
    const hour = Number(key);
    if (Number.isInteger(hour) && hour >= 0 && hour < 24) day.push([hour, scene ? partsOf(scene) : []]);
    else warn(`byHour takes whole hours from 0 to 23. Got "${key}", so it is left out.`);
  }
  day.sort((a, b) => a[0] - b[0]);
  const scene: Day = { id: day.map(([h, parts]) => `${h}:${parts.map((s) => s.id).join('+')}`).join(), label: 'Through the day', hours: day };
  made.push({ entries, scene });
  return scene;
}
