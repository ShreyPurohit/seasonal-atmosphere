import { clamp, mix, smooth, TAU } from './math.js';
import { layer, shrink } from './pixels.js';
import type { Particle, Scene, SceneDefinition } from './scene.js';

// Blossom: few, each worth looking at. A curved petal is modelled once in 3D, lit, and stored at every stage of a turn.

const CELL = 64; // size of one stored picture
const FINE = 2; // drawn at twice that size, then averaged down
const N = CELL * FINE;
const FRAMES = 40; // stages of one turn

interface Shape { cup: number; bend: number; twist: number; axis: number; wide: number }
const SHAPES: Shape[] = [
  { cup: 0.7, bend: 0.3, twist: 0.12, axis: 0.5, wide: 0.35 },
  { cup: 0.5, bend: -0.4, twist: -0.16, axis: -0.7, wide: 0.32 },
  { cup: 0.9, bend: 0.2, twist: 0.06, axis: 1.1, wide: 0.38 },
];
const BASE = [226, 108, 146], MID = [250, 182, 204], TIP = [255, 218, 229], SHADE = [204, 118, 152];

// The petal as a small mesh of NU by NV squares.
const NU = 24, NV = 18, ROW = NU + 1, POINTS = ROW * (NV + 1);

/** The curved petal before it turns. */
function curve(shape: Shape) {
  return Array.from({ length: POINTS }, (_, o) => {
    const u = ((o % ROW) / NU) * 2 - 1, v = ((o / ROW) | 0) / NV;
    const w = shape.wide * Math.pow(Math.sin(Math.PI * (0.02 + 0.86 * v ** 1.25)), 0.8);
    const top = 1 - 0.1 * u * u - 0.17 * Math.exp(-((u / 0.3) ** 2)); // the notch at the tip
    const x = u * w, y = v * top - 0.52;
    return [x, -y, shape.cup * x * x + shape.bend * (y * y - 0.1) + shape.twist * x * y];
  });
}

/** Draws a petal at one stage of its turn into `out`, with its corner at ox, oy. */
function renderer(out: Uint8ClampedArray, width: number) {
  const P = new Float32Array(POINTS * 3), C = new Float32Array(POINTS * 3);
  const px = new Float32Array(N * N * 4), depth = new Float32Array(N * N);

  function turn(shape: Shape, mesh: number[][], angle: number) {
    const scale = N * 0.8, ca = Math.cos(shape.axis), sa = Math.sin(shape.axis);
    const c = Math.cos(angle), s = Math.sin(angle), ct = Math.cos(0.32), st = Math.sin(0.32);
    mesh.forEach(([x, y, z], i) => { // turn about an axis lying in the petal, then lean slightly toward the viewer
      const p = x * ca + y * sa, q = -x * sa + y * ca, q2 = q * c - z * s, z2 = q * s + z * c, v = p * sa + q2 * ca;
      P[i * 3] = (p * ca - q2 * sa) * scale + N / 2;
      P[i * 3 + 1] = (v * ct - z2 * st) * scale + N / 2;
      P[i * 3 + 2] = (v * st + z2 * ct) * scale;
    });
  }

  function shade() { // light from the upper left, with faint veins and a little shine
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const o = j * ROW + i;
      const l = (o - (i > 0 ? 1 : 0)) * 3, r = (o + (i < NU ? 1 : 0)) * 3, u = (o - (j > 0 ? ROW : 0)) * 3, d = (o + (j < NV ? ROW : 0)) * 3;
      const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2];
      const bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const under = nz < 0, f = (under ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1), v = j / NV;
      const lit = clamp(nx * f * -0.42 + ny * f * -0.5 + nz * f * 0.76, 0, 1), glow = Math.pow(lit, 9) * 0.07, k = smooth(0.18, 0.95, lit);
      const vein = 1 - 0.08 * Math.pow(Math.abs(Math.cos(((i / NU) * 2 - 1) * 8 * (1 - 0.25 * v))), 6) * (1 - v * 0.7);
      const m = under ? clamp(v * 0.7 + 0.35, 0, 1) : v; // the underside is paler
      for (let h = 0; h < 3; h++) {
        const body = m < 0.45 ? mix(BASE[h], MID[h], smooth(0, 0.45, m)) : mix(MID[h], TIP[h], smooth(0.45, 1, m));
        C[o * 3 + h] = clamp((mix(mix(body, SHADE[h], 0.62), body, k) * vein) / 255 + glow, 0, 1);
      }
    }
  }

  function triangle(a: number, b: number, d: number) {
    const ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[d * 3], cy = P[d * 3 + 1];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w1 = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area;
      const w2 = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
      const w0 = 1 - w1 - w2;
      if (w0 < -0.01 || w1 < -0.01 || w2 < -0.01) continue;
      const o = y * N + x, z = w0 * P[a * 3 + 2] + w1 * P[b * 3 + 2] + w2 * P[d * 3 + 2];
      if (z < depth[o]) continue;
      depth[o] = z;
      for (let k = 0; k < 3; k++) px[o * 4 + k] = w0 * C[a * 3 + k] + w1 * C[b * 3 + k] + w2 * C[d * 3 + k];
      px[o * 4 + 3] = 1;
    }
  }

  return (shape: Shape, mesh: number[][], angle: number, ox: number, oy: number) => {
    px.fill(0);
    depth.fill(-1e9);
    turn(shape, mesh, angle);
    shade();
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * ROW + i;
      triangle(a, a + 1, a + ROW);
      triangle(a + 1, a + ROW + 1, a + ROW);
    }
    shrink(px, CELL, FINE, out, width, ox, oy);
  };
}

function onWhite(src: HTMLCanvasElement) { // the same petals, deepened so they hold on a white page
  const c = layer(src.width, src.height), g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = '#fdeaf0';
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(src, 0, 0);
  return c;
}
function outOfFocus(src: HTMLCanvasElement) { // shrink in two steps, then let the browser smooth it back up
  const half = layer(src.width / 2, src.height / 2), c = layer(src.width / 4, src.height / 4);
  half.getContext('2d')!.drawImage(src, 0, 0, half.width, half.height);
  c.getContext('2d')!.drawImage(half, 0, 0, c.width, c.height);
  return c;
}

/** Sharp and soft pictures, for dark and for light backgrounds. One row per shape, one column per stage. */
type Art = [dark: [HTMLCanvasElement, HTMLCanvasElement], light: [HTMLCanvasElement, HTMLCanvasElement]];

async function paint(breathe: () => Promise<void>): Promise<Art> {
  const c = layer(CELL * FRAMES, CELL * SHAPES.length), g = c.getContext('2d')!;
  const picture = g.createImageData(c.width, c.height), render = renderer(picture.data, c.width);
  for (let row = 0; row < SHAPES.length; row++) {
    const mesh = curve(SHAPES[row]);
    for (let f = 0; f < FRAMES; f++) {
      render(SHAPES[row], mesh, (f / FRAMES) * TAU, f * CELL, row * CELL);
      await breathe();
    }
  }
  g.putImageData(picture, 0, 0);
  await breathe();
  const light = onWhite(c);
  await breathe();
  const soft = outOfFocus(c);
  await breathe();
  return [[c, soft], [light, outOfFocus(light)]];
}

interface Petal extends Particle {
  shape: number;
  /** 1 for the nearest petals, which are out of focus. */
  soft: 0 | 1;
  strength: number;
  fall: number;
  stray: number;
  phase: number;
  pace: number;
  rock: number;
  side: 1 | -1;
  lean: number;
  base: number;
  goal: number;
  turned: number;
  next: number;
  angle: number;
}

const definition: SceneDefinition<Petal, Art> = {
  id: 'petals',
  label: 'Petals',
  thin: 0.86,
  turns: [0.5, 0.8],
  count: (w, h) => Math.round(clamp((w * h) / 26000, 13, 56)),
  paint,
  make(u, _index, rnd) {
    const z = Math.pow(u, 1.15), near = smooth(0.92, 1, z);
    return {
      z,
      r: (5 + 8.5 * z) * (0.88 + 0.24 * rnd()) + 7 * near,
      soft: near > 0.25 ? 1 : 0,
      strength: mix(0.76, 1, smooth(0, 0.4, z)) * (1 - 0.2 * near),
      shape: (rnd() * SHAPES.length) | 0,
      fall: 18 + 34 * z + 24 * rnd() + 22 * near,
      stray: (rnd() - 0.5) * 16,
      phase: rnd() * TAU,
      pace: 1.1 + 0.9 * rnd(),
      rock: 0.55 + 0.6 * rnd(),
      side: rnd() < 0.5 ? -1 : 1,
      lean: rnd() * TAU,
      base: rnd() * TAU,
      goal: 0,
      turned: 0,
      next: rnd() * 9,
      angle: 0,
    };
  },
  move(b, dt, wind, time, rnd) {
    // Rock from side to side, and now and then, more often in a gust, tumble right over.
    if ((b.next -= dt * (0.6 + wind / 30 + b.push / 60)) < 0) {
      b.goal += TAU * b.side;
      b.next = 5 + 9 * rnd();
    }
    const spin = clamp((b.goal - b.turned) * 1.1, -5.5, 5.5);
    b.turned += spin * dt;
    const swing = time * b.pace + b.phase, tilt = Math.sin(swing) * b.rock, angle = b.base * 0.12 + b.turned + tilt;
    b.angle = angle - 0.36 * Math.sin(2 * angle); // pass quickly through edge-on, where a petal is only a line
    const flat = Math.abs(Math.cos(b.angle)); // flat to the air: floats. Edge on: slips.
    b.x += (wind * (0.7 + 0.9 * b.z) + b.stray + Math.cos(swing) * b.rock * 34 * (0.5 + b.z * 0.7)) * dt;
    b.y += (b.fall * (1.45 - 0.75 * flat) - Math.abs(tilt) * 7) * dt;
    b.lean += (0.16 * b.side + tilt * 0.35 + spin * 0.12) * dt;
  },
  draw(g, b, alpha, art) {
    const f = ((Math.round((b.angle / TAU) * FRAMES) % FRAMES) + FRAMES) % FRAMES, s = (b.r * 2) / 0.8, q = b.soft ? CELL / 4 : CELL;
    g.save();
    g.translate(b.x, b.y);
    g.rotate(b.lean);
    for (let light = 0; light < 2; light++) {
      const v = alpha * b.strength * (light ? b.tone : 1 - b.tone);
      if (v < 0.015) continue;
      g.globalAlpha = v;
      g.drawImage(art[light][b.soft], f * q, b.shape * q, q, q, -s / 2, -s / 2, s, s);
    }
    g.restore();
  },
};

/** Pink blossom petals, floating and tumbling. They suit any page, white ones included. */
export const petals = (): Scene => definition;
