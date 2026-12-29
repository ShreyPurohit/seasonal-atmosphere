import { once, type Mix, type Scene, type SceneDefinition } from './scene.js';

const made: { from: readonly Scene[]; scene: Scene }[] = [];

/**
 * Shows several scenes at the same time: `start(together(snow(), fireflies()))`.
 * The result is a scene like any other, so it can also be one of the choices in a list.
 * Each scene has a little less in the air than it has alone, so that the page does not get crowded.
 * There is one background tint: that of the first scene that has one.
 */
export function together(...from: readonly Scene[]): Scene {
  // The same scenes give the same result, so React sees no change when it renders again.
  const known = made.find((m) => m.from.length === from.length && m.from.every((s, i) => s === from[i]));
  if (known) return known.scene;
  const parts = once((from as readonly (SceneDefinition | Mix)[]).flatMap((s) => ('parts' in s ? s.parts : s)));
  const mix: Mix = { id: parts.map((s) => s.id).join('+'), label: parts.map((s) => s.label).join(' + '), parts };
  const scene = parts.length === 1 ? parts[0] : mix;
  made.push({ from, scene });
  return scene;
}
