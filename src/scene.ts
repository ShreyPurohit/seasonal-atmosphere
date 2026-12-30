import type { Random } from './math.js';
import type { PageMap } from './page.js';
import { warn } from './tell.js';

/** A scene to pass to `start`, such as the result of `leaves()`. */
export interface Scene {
  readonly id: string;
  /** The name visitors see in the small control. */
  readonly label: string;
}

/** What the engine keeps for every particle. Scenes add their own fields. */
export interface Particle {
  x: number;
  y: number;
  /** Speed given by the visitor's pointer, which dies away. */
  vx: number;
  vy: number;
  /** Radius in px, and depth from 0 (far) to 1 (near). */
  r: number;
  z: number;
  /** Everything pushing it besides the wind. */
  push: number;
  /** Shown strength and lightness of the background, both eased towards `quiet` and `light`. */
  alpha: number;
  tone: number;
  quiet: number;
  light: number;
  wind: number;
  density: number;
}

/** What is on screen in this frame. */
export interface View {
  /** Lies over the page and scrolls with it. A scene can add layers of its own, placed in page px. They go when the atmosphere goes. */
  readonly sheet: HTMLElement;
  page: PageMap;
  /** Page px at the top of the canvas. */
  scroll: number;
  width: number;
  height: number;
  /** How far the canvas reaches past the screen, above and below. */
  pad: number;
  /** Canvas pixels for each CSS px. */
  scale: number;
  /** 0 to 1 while the scene fades in or out. */
  arrive: number;
  /** Seconds since the last frame. */
  dt: number;
}

export type NewParticle<P extends Particle> = Omit<P, Exclude<keyof Particle, 'r' | 'z'>>;

/** Everything the engine needs from a scene. Internal: this can change in any release. */
export interface SceneDefinition<P extends Particle = Particle, Art = unknown> extends Scene {
  /** Opacity in the thinnest patches of air. */
  readonly thin: number;
  /** Background lightness at which the darker artwork starts and finishes taking over. */
  readonly turns: readonly [number, number];
  /** Too fast for each particle to fade near words: they share one wind, and `over` keeps the words clear. */
  readonly quick?: boolean;
  /** Its pictures are stored near the size they are drawn at, so they need no fine smoothing, which is slow. */
  readonly ready?: boolean;
  count(width: number, height: number): number;
  /**
   * Paints the artwork, once per `start`, so it can also hold what the scene must remember. Call `breathe` often, so the page never stalls.
   * If it has a `sky`, the engine draws that: there is one for the whole page, so scenes shown together are handed the same one.
   */
  paint(breathe: () => Promise<void>): Promise<Art>;
  make(depth: number, index: number, random: Random): NewParticle<P>;
  move(p: P, dt: number, wind: number, time: number, random: Random): void;
  draw(g: CanvasRenderingContext2D, p: P, alpha: number, art: Art, view: View): void;
  /** Runs after the particles are drawn. It may wipe the canvas, so scenes that have it are drawn before the others. */
  over?(g: CanvasRenderingContext2D, art: Art, view: View): void;
}

/** Several scenes at the same time, made by `together`. Internal too. */
export interface Mix extends Scene {
  readonly parts: readonly SceneDefinition[];
}

/** Different scenes through the day, made by `byHour`. Internal too. */
export interface Day extends Scene {
  /** Each hour at which something changes, in order, and what shows from then on. */
  readonly hours: readonly (readonly [hour: number, parts: readonly SceneDefinition[]])[];
}

/** What a scene is made of. A whole day cannot be part of something else. */
export function partsOf(scene: Scene): readonly SceneDefinition[] {
  if ('hours' in scene) {
    warn('byHour cannot go inside together or another byHour, so it is left out. Put together inside byHour instead.');
    return [];
  }
  return 'parts' in scene ? (scene as Mix).parts : [scene as SceneDefinition];
}

/** Scenes are told apart by id, so a second one with the same id is left out. */
export function once<S extends Scene>(scenes: readonly S[]): S[] {
  return scenes.filter((scene, i) => {
    const first = scenes.findIndex((s) => s.id === scene.id) === i;
    if (!first) warn(`"${scene.label}" is there more than once. Only the first one is used.`);
    return first;
  });
}
