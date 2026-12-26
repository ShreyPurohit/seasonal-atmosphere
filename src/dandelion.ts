import { clamp, mix, random, smooth, TAU } from './math.js';
import { layer } from './pixels.js';
import type { Particle, Scene, SceneDefinition } from './scene.js';

// Dandelion seeds: few, hanging from a round parachute of fine hairs. They sink slowly, and rise when the air moves.

const CELL = 144; // size of one stored picture
const TILTS = 9; // how far the parachute leans towards the viewer
const KINDS = 3;
const TOP = 0.41, FOOT = 0.95; // where the hairs meet the stalk, and where the seed ends, as parts of the cell

/** One seed, seen with its parachute leaning by `tilt`. On light pages the hairs are drawn dark instead of pale. */
function seed(g: CanvasRenderingContext2D, ox: number, oy: number, kind: number, tilt: number, onLight: boolean) {
  const rnd = random(31 + kind * 17), cx = CELL / 2, top = CELL * TOP, foot = CELL * FOOT, reach = CELL * 0.385;
  const hair = onLight ? '104,88,66' : '255,250,236';
  g.save();
  g.translate(ox, oy);
  g.lineCap = 'round';
  // The faint haze that the finest hairs make together.
  const open = Math.abs(Math.sin(tilt)), flat = mix(0.34, 1, open);
  g.save();
  g.translate(cx, top - CELL * 0.1 * (1 - open));
  g.scale(1, flat);
  const haze = g.createRadialGradient(0, 0, 0, 0, 0, reach);
  haze.addColorStop(0, `rgba(${hair},${onLight ? 0.2 : 0.36})`);
  haze.addColorStop(0.7, `rgba(${hair},${onLight ? 0.09 : 0.13})`);
  haze.addColorStop(1, `rgba(${hair},0)`);
  g.fillStyle = haze;
  g.fillRect(-reach, -reach, reach * 2, reach * 2);
  g.restore();
  // Stalk, slightly bent, then the seed with its pointed foot.
  const bend = (rnd() - 0.5) * CELL * 0.08, stem = mix(1, 0.72, open), end = top + (foot - top) * stem, neck = end - CELL * 0.17;
  g.strokeStyle = onLight ? 'rgba(112,90,58,.95)' : 'rgba(226,208,170,.95)';
  g.lineWidth = CELL * 0.0125;
  g.beginPath();
  g.moveTo(cx, top);
  g.quadraticCurveTo(cx + bend, (top + neck) / 2, cx, neck);
  g.stroke();
  const body = g.createLinearGradient(cx - CELL * 0.03, 0, cx + CELL * 0.03, 0);
  body.addColorStop(0, onLight ? '#8a6338' : '#c79a63');
  body.addColorStop(1, onLight ? '#4f3519' : '#7d5630');
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(cx, neck - CELL * 0.02);
  g.bezierCurveTo(cx + CELL * 0.042, neck + CELL * 0.04, cx + CELL * 0.032, end - CELL * 0.05, cx, end);
  g.bezierCurveTo(cx - CELL * 0.032, end - CELL * 0.05, cx - CELL * 0.042, neck + CELL * 0.04, cx, neck - CELL * 0.02);
  g.fill();
  // The hairs: a shallow bowl of them, each a little curved, with finer hairs near the tips.
  const n = 46, c = Math.cos(tilt), s = Math.sin(tilt);
  const at = (a: number, up: number, d: number) => { // a point on the bowl, leaned towards the viewer
    const x = Math.cos(a) * Math.cos(up) * d, z = Math.sin(a) * Math.cos(up) * d, y = -Math.sin(up) * d;
    return [cx + x, top + y * c + z * s, z * c - y * s];
  };
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (rnd() - 0.5) * 0.12, up = 0.36 + (rnd() - 0.5) * 0.34, d = reach * (0.86 + 0.14 * rnd());
    const [mx, my] = at(a, up - 0.12, d * 0.55), [x, y, z] = at(a, up, d), near = 0.5 + 0.5 * clamp(z / reach, -1, 1);
    g.strokeStyle = `rgba(${hair},${mix(onLight ? 0.46 : 0.5, onLight ? 0.86 : 1, near)})`;
    g.lineWidth = CELL * 0.0066;
    g.beginPath();
    g.moveTo(cx, top);
    g.quadraticCurveTo(mx, my, x, y);
    g.stroke();
    g.lineWidth = CELL * 0.0042;
    for (let k = 0; k < 3; k++) {
      const [bx, by] = at(a, up - 0.03, d * (0.62 + 0.13 * k)), [tx, ty] = at(a + (k % 2 ? 0.1 : -0.1), up + 0.05, d * (0.78 + 0.12 * k));
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(tx, ty);
      g.stroke();
    }
  }
  g.fillStyle = onLight ? 'rgba(96,74,46,.9)' : 'rgba(255,244,214,.95)';
  g.beginPath();
  g.arc(cx, top, CELL * 0.014, 0, TAU);
  g.fill();
  g.restore();
}

const smaller = (src: HTMLCanvasElement, by: number) => {
  const c = layer(src.width / by, src.height / by), g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
};

interface Seed extends Particle {
  /** The nearest seeds are out of focus. */
  soft: boolean;
  strength: number;
  kind: number;
  fall: number;
  phase: number;
  pace: number;
  drift: number;
  /** Its angle, how fast that changes, and how far the parachute leans towards the viewer. */
  lean: number;
  swing: number;
  tilt: number;
  /** How strongly the moving air carries it, in px/s. */
  lift: number;
}

/** Pictures for dark and for light backgrounds, each at full size, at half size, and blurred. */
type Art = HTMLCanvasElement[][];

const definition: SceneDefinition<Seed, Art> = {
  id: 'dandelion',
  label: 'Dandelion',
  thin: 0.88,
  turns: [0.62, 0.86],
  count: (w, h) => Math.round(clamp((w * h) / 42000, 8, 34)),
  async paint(breathe) {
    const art: Art = [];
    for (const light of [false, true]) {
      const c = layer(CELL * TILTS, CELL * KINDS), g = c.getContext('2d')!;
      for (let k = 0; k < KINDS; k++) for (let t = 0; t < TILTS; t++) {
        seed(g, t * CELL, k * CELL, k, mix(-0.75, 0.75, t / (TILTS - 1)), light);
        await breathe();
      }
      const half = smaller(c, 2); // far seeds are drawn from a picture near their own size, or thin hairs would sparkle
      await breathe();
      art.push([c, half, smaller(smaller(half, 2), 1.5)]);
      await breathe();
    }
    return art;
  },
  make(u, _index, rnd) {
    const z = Math.pow(u, 1.2), near = smooth(0.93, 1, z);
    return {
      z,
      r: (11.5 + 15.5 * z) * (0.9 + 0.2 * rnd()) + 12 * near, // half the height
      soft: near > 0.3,
      strength: mix(0.62, 1, smooth(0, 0.45, z)) * (1 - 0.35 * near),
      kind: (rnd() * KINDS) | 0,
      fall: 7 + 9 * z + 6 * rnd(),
      phase: rnd() * TAU,
      pace: 0.55 + 0.4 * rnd(),
      drift: 0.14 + 0.12 * rnd(),
      lean: 0,
      swing: 0,
      lift: 0,
      tilt: 0,
    };
  },
  move(b, dt, wind, time) {
    const slow = time * b.drift + b.phase, sway = time * b.pace + b.phase;
    // Moving air carries it up. It takes a moment to answer, and longer to settle again.
    const wanted = clamp((wind - 14) * 0.55 + (b.push - Math.abs(wind - 11) * 0.2) * 0.42, 0, 110);
    b.lift += (wanted - b.lift) * (1 - Math.exp(-dt / (wanted > b.lift ? 0.35 : 1.6)));
    const across = wind * (0.8 + 0.7 * b.z) + Math.cos(sway) * 7;
    b.x += across * dt;
    b.y += (b.fall + Math.sin(slow) * 9 - b.lift * (0.7 + 0.4 * b.z)) * dt;
    // The seed is the weight: the parachute goes ahead and the seed swings after it, like a slow pendulum.
    const goal = clamp((across + b.vx * 0.5) / 130, -0.75, 0.75);
    b.swing += ((goal - b.lean) * 5.2 - b.swing * 1.5) * dt;
    b.lean += b.swing * dt;
    b.tilt = Math.sin(sway * 0.7 + 1.3) * 0.62 + Math.sin(slow * 2.1) * 0.3;
  },
  draw(g, b, alpha, art, view) {
    const size = (b.r * 2) / 0.9, wide = size * view.scale;
    const which = b.soft ? 2 : wide < CELL * 0.62 ? 1 : 0, q = b.soft ? CELL / 6 : which ? CELL / 2 : CELL;
    const t = Math.round(clamp((b.tilt + 0.75) / 1.5, 0, 1) * (TILTS - 1));
    g.save();
    g.translate(b.x, b.y);
    g.rotate(b.lean + Math.sin(b.phase) * 0.12);
    for (let light = 0; light < 2; light++) {
      const v = alpha * b.strength * (light ? b.tone : 1 - b.tone);
      if (v < 0.015) continue;
      g.globalAlpha = v;
      g.drawImage(art[light][which], t * q, b.kind * q, q, q, -size / 2, -size / 2, size, size);
    }
    g.restore();
  },
};

/** A few dandelion seeds. They sink slowly, and rise when the air moves. */
export const dandelion = (): Scene => definition;
