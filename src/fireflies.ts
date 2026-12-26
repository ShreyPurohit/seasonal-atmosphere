import { clamp, mix, smooth, TAU } from './math.js';
import { layer } from './pixels.js';
import type { Particle, SceneDefinition } from './scene.js';
import { LAVENDER, makeSky, withSkies, type Sky, type SkyColours } from './sky.js';

// Fireflies: very few, each on its own path, glowing slowly up and slowly down. For dark pages: over light ones they fade away, unless there is a sky.

const CELL = 128;

/** The gold glow, and apart from it the pale hot middle, which goes out first. `core` is how much of the light is middle. */
function lamp(core: number, middle: boolean, onLight = false) {
  const c = layer(CELL, CELL), g = c.getContext('2d')!, d = g.createImageData(CELL, CELL), R = CELL / 2;
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const q = Math.hypot(x + 0.5 - R, y + 0.5 - R) / R, i = (y * CELL + x) * 4;
    const hot = Math.exp(-((q / core) ** 2)), near = Math.exp(-((q / (core * 2.5)) ** 2)), far = Math.exp(-q * 4.6);
    const a = middle ? hot : clamp(near * 0.8 + far * 0.42 - 0.02, 0, 1) * (1 - smooth(0.4, 0.86, q)); // ends well inside the picture
    d.data[i] = middle ? 255 : mix(onLight ? 255 : 210, 255, near); // the glow turns a little greener outwards
    d.data[i + 1] = middle ? 248 : onLight ? mix(188, 152, near) : mix(206, 210, near); // against a light sky it has to be amber
    d.data[i + 2] = middle ? 205 : onLight ? 24 : 78;
    d.data[i + 3] = a * 255 + ((x * 7 + y * 13) % 8) / 8 * (a > 0.002 ? 1 : 0); // a trace of grain, so the soft edge shows no rings
  }
  g.putImageData(d, 0, 0);
  return c;
}

interface Firefly extends Particle {
  /** 1 for the nearest, which are out of focus. */
  soft: 0 | 1;
  strength: number;
  heading: number;
  speed: number;
  a: number;
  b: number;
  /** Seconds from one glow to the next, and how far it is, from 0 to 1. */
  cycle: number;
  at: number;
  /** How bright it is now, and how undisturbed. */
  lit: number;
  calm: number;
}

interface Art {
  /** Glow and middle for each `soft`, for dark pages and for the sky. */
  dark: HTMLCanvasElement[][];
  light: HTMLCanvasElement[][];
  sky?: Sky;
}

const define = (colours?: SkyColours): SceneDefinition<Firefly, Art> => ({
  id: 'fireflies',
  label: 'Fireflies',
  thin: 1,
  turns: [0.3, 0.55],
  count: (w, h) => Math.round(clamp((w * h) / 30000, 15, 42)),
  async paint(breathe) {
    const art: Art = { dark: [], light: [], sky: colours && makeSky(colours) };
    for (const core of [0.085, 0.17]) {
      const middle = lamp(core, true);
      art.dark.push([lamp(core, false), middle]);
      if (art.sky) art.light.push([lamp(core, false, true), middle]);
      await breathe();
    }
    return art;
  },
  make(u, _index, rnd) {
    const z = Math.pow(u, 1.3), near = smooth(0.92, 1, z);
    return {
      z,
      r: (15 + 17 * z) * (0.85 + 0.3 * rnd()) + 14 * near, // what counts as its size near words. The faintest glow reaches further
      soft: near > 0.4 ? 1 : 0,
      strength: mix(0.6, 1, smooth(0, 0.45, z)) * (1 - 0.4 * near),
      heading: rnd() * TAU,
      speed: (9 + 15 * z) * (0.8 + 0.4 * rnd()),
      a: rnd() * TAU,
      b: rnd() * TAU,
      // One glow and the dark after it. All different, so they never fall into step.
      cycle: 5.5 + 5 * rnd(),
      at: rnd(),
      lit: 0,
      calm: 1,
    };
  },
  move(b, dt, wind, time) {
    b.at = (b.at + dt / b.cycle) % 1;
    // Up over about a second, held, then down more slowly. Dark for more than half of the time.
    const s = b.at * b.cycle, glow = smooth(0, 1.15, s) * (1 - smooth(1.5, 3.4, s));
    // A gust or a click startles it: the light goes out gently and stays out until the air is still.
    const still = b.push > 45 ? 0 : 1;
    b.calm += (still - b.calm) * (1 - Math.exp(-dt / (still ? 1.8 : 0.45)));
    b.lit = glow * b.calm;
    // It wanders on its own, and climbs a little while it glows.
    b.heading += (Math.sin(time * 0.63 + b.a) + Math.sin(time * 0.37 + b.b) * 1.3) * 0.75 * dt;
    const pace = b.speed * (0.65 + 0.35 * Math.sin(time * 0.5 + b.b)), blown = Math.max(0, wind - 24) * 0.5;
    b.x += (Math.cos(b.heading) * pace + blown) * dt;
    b.y += (Math.sin(b.heading) * pace * 0.6 - glow * 7 + 1.7) * dt;
  },
  under: (art, view) => art.sky?.draw(view),
  leave: (art) => art.sky?.hide(),
  draw(g, b, alpha, art, view) {
    const s = b.r * 3.2 * mix(0.8, 1, b.lit);
    const show = (set: HTMLCanvasElement[][], v: number) => {
      if (v < 0.012) return;
      g.globalAlpha = v;
      g.drawImage(set[b.soft][0], b.x - s / 2, b.y - s / 2, s, s);
      g.globalAlpha = v * v * v;
      g.drawImage(set[b.soft][1], b.x - s / 2, b.y - s / 2, s, s);
    };
    const v = alpha * b.strength * b.lit;
    show(art.dark, v * (1 - b.tone));
    if (art.sky) show(art.light, v * b.tone * smooth(0.1, 0.6, art.sky.at(b.x, b.y + view.scroll)));
  },
});

/** A few slow, warm lights. On light pages they tint the background, and with `background: false` they only show on dark ones. */
export const fireflies = /* @__PURE__ */ withSkies(define, [[212, 216, 244], '#fff6'], LAVENDER, 'evening');
