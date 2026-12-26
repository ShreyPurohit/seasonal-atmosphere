import { clamp, mix, random, smooth, TAU } from './math.js';
import { layer, shrink } from './pixels.js';
import type { Particle, Scene, SceneDefinition } from './scene.js';

// Autumn leaves: large, heavy, unhurried. Three species are painted flat, then curled in 3D, lit,
// and stored at every stage of a turn.

const CELL = 80; // size of one stored picture
const FINE = 2; // drawn at twice that size, then averaged down
const N = CELL * FINE;
const FRAMES = 40; // stages of one turn
const T = 160; // size of the flat painting

type Point = [x: number, y: number];
type Colour = [r: number, g: number, b: number];
interface Kind {
  edge: Point[];
  /** How the outline is joined: smooth lobes, or teeth that bow inward. */
  round?: boolean;
  sharp?: boolean;
  /** Tips of the main veins, or the number of side veins. */
  veins?: Point[];
  side?: number;
  /** Where the stalk meets the leaf. */
  from: number;
  a: Colour;
  b: Colour;
  spot: Colour;
  cup: number;
  bend: number;
  twist: number;
  /** Direction of the line it turns about. */
  axis: number;
}

// Right half of each outline, tip first, in units where the blade is about 1.5 tall.
// The left half is mirrored with small differences.
const MAPLE: Point[] = [[0, 0.98], [0.07, 0.8], [0.2, 0.76], [0.15, 0.6], [0.17, 0.42], [0.31, 0.55], [0.36, 0.68], [0.44, 0.57], [0.68, 0.6], [0.6, 0.44], [0.74, 0.32], [0.54, 0.24], [0.4, 0.1], [0.55, 0.08], [0.69, -0.06], [0.47, -0.1], [0.3, -0.21], [0.05, -0.17]];
const OAK: Point[] = [[0, 0.96], [0.15, 0.89], [0.2, 0.74], [0.11, 0.62], [0.27, 0.62], [0.35, 0.48], [0.29, 0.36], [0.15, 0.31], [0.36, 0.28], [0.44, 0.12], [0.36, -0.01], [0.16, -0.03], [0.28, -0.1], [0.31, -0.22], [0.2, -0.32], [0.06, -0.38]];
const BEECH: Point[] = /* @__PURE__ */ Array.from({ length: 23 }, (_, i) => {
  const t = i / 22, w = 0.4 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.86)), 0.85);
  return [w * (i % 2 ? 1.06 : 0.97), 0.98 - 1.42 * t];
});
const MAPLE_VEINS: Point[] = [[0.62, 0.55], [0.6, -0.04]];
const KINDS: Kind[] = [
  { edge: MAPLE, sharp: true, veins: MAPLE_VEINS, from: -0.17, a: [196, 62, 30], b: [232, 128, 38], spot: [140, 36, 26], cup: 0.42, bend: 0.3, twist: 0.25, axis: 0.6 },
  { edge: OAK, round: true, side: 4, from: -0.38, a: [150, 84, 36], b: [198, 128, 58], spot: [104, 58, 30], cup: 0.75, bend: -0.34, twist: 0.2, axis: 1.2 },
  { edge: BEECH, side: 7, from: -0.44, a: [214, 142, 30], b: [240, 188, 66], spot: [168, 98, 28], cup: 0.95, bend: 0.4, twist: -0.3, axis: 1.35 },
  { edge: MAPLE, sharp: true, veins: MAPLE_VEINS, from: -0.17, a: [222, 132, 28], b: [244, 184, 62], spot: [184, 74, 26], cup: 0.6, bend: -0.28, twist: -0.3, axis: -0.5 },
  { edge: BEECH, side: 7, from: -0.44, a: [176, 72, 34], b: [214, 116, 52], spot: [122, 46, 28], cup: 0.8, bend: -0.45, twist: 0.3, axis: 0.9 },
];

const X = (x: number) => T * (0.5 + x * 0.56), Y = (y: number) => T * (0.56 - y * 0.54); // leaf units to painting pixels
const css = (k: number[], a = 1) => `rgba(${k.map(Math.round)},${a})`;

/** Paints one leaf flat. */
function flat(kind: Kind, seed: number) {
  const rnd = random(seed), g = layer(T, T).getContext('2d', { willReadFrequently: true })!;
  const right = kind.edge;
  const left = right.map(([x, y]): Point => [-x * (0.92 + 0.12 * rnd()), y + (x ? (rnd() - 0.5) * 0.05 : 0)]).reverse();
  const all = [...right, ...left];

  g.beginPath();
  if (kind.round) { // smooth lobes
    const middle = (p: Point, q: Point): Point => [X((p[0] + q[0]) / 2), Y((p[1] + q[1]) / 2)];
    g.moveTo(...middle(all[all.length - 1], all[0]));
    all.forEach((p, i) => g.quadraticCurveTo(X(p[0]), Y(p[1]), ...middle(p, all[(i + 1) % all.length])));
  } else { // teeth, with edges that bow slightly inward
    const by = kind.sharp ? 0.93 : 1;
    g.moveTo(X(all[0][0]), Y(all[0][1]));
    for (let i = 1; i <= all.length; i++) {
      const p = all[i - 1], q = all[i % all.length];
      g.quadraticCurveTo(X(((p[0] + q[0]) / 2) * by), Y(0.2 + ((p[1] + q[1]) / 2 - 0.2) * by), X(q[0]), Y(q[1]));
    }
  }
  g.closePath();
  g.save();
  g.clip();

  const wash = g.createRadialGradient(X(0), Y(0.1), T * 0.04, X(0), Y(0.15), T * 0.5);
  wash.addColorStop(0, css(kind.b));
  wash.addColorStop(0.55, css(kind.a.map((v, i) => mix(v, kind.b[i], 0.5))));
  wash.addColorStop(1, css(kind.a));
  g.fillStyle = wash;
  g.fillRect(0, 0, T, T);
  for (let i = 0; i < 16; i++) { // blotches
    const x = rnd() * T, y = rnd() * T, r = T * (0.04 + 0.12 * rnd());
    const s = g.createRadialGradient(x, y, 0, x, y, r), k = rnd() < 0.55 ? kind.spot : kind.b;
    s.addColorStop(0, css(k, 0.34));
    s.addColorStop(1, css(k, 0));
    g.fillStyle = s;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  const vein = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(X(x0), Y(y0));
    g.quadraticCurveTo(X((x0 + x1) / 2 + (y1 - y0) * 0.04), Y((y0 + y1) / 2 - 0.02), X(x1), Y(y1));
    g.stroke();
  };
  const veins = (dx: number, colour: string) => {
    g.strokeStyle = colour;
    vein(dx, kind.from, dx, 0.93, 3);
    if (kind.veins) {
      for (const [x, y] of kind.veins) for (const s of [-1, 1]) {
        vein(dx, kind.from + 0.02, s * x + dx, y, 2.2);
        for (const f of [0.45, 0.68]) {
          const at = mix(kind.from, y, f);
          vein(s * x * f + dx, at, s * x * (f + 0.12) + dx, at + 0.2, 1.1);
        }
      }
      return;
    }
    const n = kind.side!;
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const y = mix(kind.from + 0.08, 0.7, i / (n - 1));
      vein(dx, y, s * 0.4 + dx, y + 0.24, 1.4);
    }
  };
  g.lineCap = 'round';
  veins(0.012, css(kind.spot, 0.55)); // a shadow, then the vein
  veins(0, css(kind.b.map((v) => mix(v, 255, 0.35)), 0.95));
  g.restore();

  g.strokeStyle = css(kind.spot.map((v, i) => mix(v, kind.a[i], 0.4)));
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath(); // the stalk
  g.moveTo(X(0), Y(kind.from + 0.02));
  g.quadraticCurveTo(X(0.02), Y(kind.from - 0.18), X(0.09), Y(Math.max(-0.76, kind.from - 0.42)));
  g.stroke();
  return g.getImageData(0, 0, T, T).data;
}

// The leaf as a small mesh of NU by NV squares.
const NU = 16, NV = 18, ROW = NU + 1, POINTS = ROW * (NV + 1);

/** The curled leaf before it turns. */
function curl(k: Kind) {
  const mesh = new Float32Array(POINTS * 3);
  for (let j = 0, o = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const x = ((i / NU) * 2 - 1) * 0.89, y = (j / NV - 0.5) * 1.85;
    mesh[o++] = x;
    mesh[o++] = y;
    mesh[o++] = k.cup * x * x * 0.7 + k.bend * (y * y - 0.25) + k.twist * x * y + 0.035 * Math.sin(x * 9 + y * 5);
  }
  return mesh;
}

/** Draws the leaf at one stage of its turn into `out`, with its corner at ox, oy. */
function renderer(out: Uint8ClampedArray, width: number) {
  const P = new Float32Array(POINTS * 3), light = new Float32Array(POINTS), pale = new Float32Array(POINTS);
  const px = new Float32Array(N * N * 4), depth = new Float32Array(N * N);

  function turn(kind: Kind, mesh: Float32Array, angle: number) {
    const scale = N * 0.5, ca = Math.cos(kind.axis), sa = Math.sin(kind.axis);
    const c = Math.cos(angle), s = Math.sin(angle), ct = Math.cos(0.3), st = Math.sin(0.3);
    for (let o = 0; o < POINTS * 3; o += 3) { // turn about a line lying in the leaf, then lean slightly toward the viewer
      const x = mesh[o], y = mesh[o + 1], z = mesh[o + 2];
      const p = x * ca + y * sa, q = -x * sa + y * ca, q2 = q * c - z * s, z2 = q * s + z * c, v = p * sa + q2 * ca;
      P[o] = (p * ca - q2 * sa) * scale + N / 2;
      P[o + 1] = (v * ct - z2 * st) * scale + N / 2;
      P[o + 2] = (v * st + z2 * ct) * scale;
    }
  }

  function shade() { // light from the upper left; the underside is paler and lets some light through
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const o = j * ROW + i;
      const l = (o - (i > 0 ? 1 : 0)) * 3, r = (o + (i < NU ? 1 : 0)) * 3, u = (o - (j > 0 ? ROW : 0)) * 3, d = (o + (j < NV ? ROW : 0)) * 3;
      const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2];
      const bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const under = nz < 0, f = (under ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
      const lit = clamp((nx * -0.45 + ny * -0.55 + nz * 0.7) * f, 0, 1);
      light[o] = 0.58 + 0.56 * smooth(0.05, 0.95, lit);
      pale[o] = under ? 0.24 : 0;
    }
  }

  function triangle(tex: Uint8ClampedArray, a: number, b: number, d: number) {
    const ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[d * 3], cy = P[d * 3 + 1];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy)));
    const ua = (a % ROW) / NU, va = ((a / ROW) | 0) / NV;
    const ub = (b % ROW) / NU, vb = ((b / ROW) | 0) / NV;
    const ud = (d % ROW) / NU, vd = ((d / ROW) | 0) / NV;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w1 = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area;
      const w2 = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
      const w0 = 1 - w1 - w2;
      if (w0 < -0.01 || w1 < -0.01 || w2 < -0.01) continue;
      const o = y * N + x, z = w0 * P[a * 3 + 2] + w1 * P[b * 3 + 2] + w2 * P[d * 3 + 2];
      if (z < depth[o]) continue;
      const v = Math.min(T - 1, ((w0 * va + w1 * vb + w2 * vd) * T) | 0), u = Math.min(T - 1, ((w0 * ua + w1 * ub + w2 * ud) * T) | 0);
      const t = (v * T + u) * 4;
      if (tex[t + 3] < 102) continue;
      depth[o] = z;
      const l = (w0 * light[a] + w1 * light[b] + w2 * light[d]) / 255, k = w0 * pale[a] + w1 * pale[b] + w2 * pale[d];
      px[o * 4] = clamp(mix(tex[t], 226, k) * l, 0, 1);
      px[o * 4 + 1] = clamp(mix(tex[t + 1], 186, k) * l, 0, 1);
      px[o * 4 + 2] = clamp(mix(tex[t + 2], 130, k) * l, 0, 1);
      px[o * 4 + 3] = 1;
    }
  }

  return (kind: Kind, tex: Uint8ClampedArray, mesh: Float32Array, angle: number, ox: number, oy: number) => {
    px.fill(0);
    depth.fill(-1e9);
    turn(kind, mesh, angle);
    shade();
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * ROW + i;
      triangle(tex, a, a + 1, a + ROW);
      triangle(tex, a + 1, a + ROW + 1, a + ROW);
    }
    shrink(px, CELL, FINE, out, width, ox, oy);
  };
}

function outOfFocus(src: HTMLCanvasElement) {
  const c = layer(src.width / 2, src.height / 2);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
function onDark(src: HTMLCanvasElement) { // a little more light, so rust and brown hold on a dark page
  const c = layer(src.width, src.height), g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'screen';
  g.fillStyle = '#3a2413';
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(src, 0, 0);
  return c;
}

/** Sharp and soft pictures, for dark and for light backgrounds. One row per kind, one column per stage. */
type Art = [dark: [HTMLCanvasElement, HTMLCanvasElement], light: [HTMLCanvasElement, HTMLCanvasElement]];

async function paint(breathe: () => Promise<void>): Promise<Art> {
  const c = layer(CELL * FRAMES, CELL * KINDS.length), g = c.getContext('2d')!;
  const picture = g.createImageData(c.width, c.height), render = renderer(picture.data, c.width);
  for (let row = 0; row < KINDS.length; row++) {
    const kind = KINDS[row], tex = flat(kind, 31 + row * 7), mesh = curl(kind);
    await breathe();
    for (let f = 0; f < FRAMES; f++) {
      render(kind, tex, mesh, (f / FRAMES) * TAU, f * CELL, row * CELL);
      await breathe();
    }
  }
  g.putImageData(picture, 0, 0);
  await breathe();
  const dark = onDark(c);
  await breathe();
  return [[dark, outOfFocus(dark)], [c, outOfFocus(c)]];
}

interface Leaf extends Particle {
  kind: number;
  /** 1 for the nearest leaves, which are out of focus. */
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

const definition: SceneDefinition<Leaf, Art> = {
  id: 'leaves',
  label: 'Leaves',
  thin: 0.9,
  turns: [0.4, 0.7],
  count: (w, h) => Math.round(clamp((w * h) / 36000, 9, 42)),
  paint,
  make(u, index, rnd) {
    const z = Math.pow(u, 1.1), near = smooth(0.93, 1, z);
    return {
      z,
      r: (10 + 10 * z) * (0.88 + 0.24 * rnd()) + 6 * near,
      soft: near > 0.3 ? 1 : 0,
      strength: mix(0.74, 1, smooth(0, 0.4, z)) * (1 - 0.25 * near),
      kind: index % KINDS.length, // dealt out in turn, so no visitor gets a screen of one colour
      fall: 30 + 40 * z + 20 * rnd() + 20 * near,
      stray: (rnd() - 0.5) * 14,
      phase: rnd() * TAU,
      pace: 0.95 + 0.6 * rnd(),
      rock: 0.65 + 0.55 * rnd(),
      side: rnd() < 0.5 ? -1 : 1,
      lean: rnd() * TAU,
      base: rnd() * TAU,
      goal: 0,
      turned: 0,
      next: rnd() * 8,
      angle: 0,
    };
  },
  move(b, dt, wind, time, rnd) {
    // Swing like a pendulum, slow at each end of the swing, and now and then roll right over.
    if ((b.next -= dt * (0.6 + wind / 30 + b.push / 60)) < 0) {
      b.goal += TAU * b.side;
      b.next = 4 + 8 * rnd();
    }
    const spin = clamp((b.goal - b.turned) * 0.9, -4.2, 4.2);
    b.turned += spin * dt;
    const swing = time * b.pace + b.phase, angle = b.base * 0.12 + b.turned + Math.sin(swing) * b.rock;
    b.angle = angle - 0.42 * Math.sin(2 * angle);
    const facing = Math.abs(Math.cos(b.angle));
    b.x += (wind * (0.6 + 0.8 * b.z) + b.stray + Math.cos(swing) * b.rock * 58 * (0.5 + b.z * 0.7)) * dt;
    b.y += (b.fall * (1.5 - 0.7 * facing) - Math.abs(Math.sin(swing)) * b.rock * 16) * dt;
    b.lean += (0.12 * b.side + Math.cos(swing) * 0.5 * b.rock + spin * 0.15) * dt;
  },
  draw(g, b, alpha, art) {
    const at = ((((b.angle / TAU) * FRAMES) % FRAMES) + FRAMES) % FRAMES, f = at | 0, blend = at - f, s = b.r * 2.25;
    const a = smooth(0.12, 0.62, alpha); // leave and return quickly near words: a half-faded leaf looks like a stain
    const q = b.soft ? CELL / 2 : CELL;
    g.save();
    g.translate(b.x, b.y);
    g.rotate(b.lean);
    for (let light = 0; light < 2; light++) {
      const v = a * b.strength * (light ? b.tone : 1 - b.tone);
      if (v < 0.015) continue;
      const picture = art[light][b.soft];
      g.globalAlpha = v;
      g.drawImage(picture, f * q, b.kind * q, q, q, -s / 2, -s / 2, s, s);
      g.globalAlpha = v * blend; // blend into the next stage, so slow turns do not step
      g.drawImage(picture, ((f + 1) % FRAMES) * q, b.kind * q, q, q, -s / 2, -s / 2, s, s);
    }
    g.restore();
  },
};

/** Autumn leaves: maple, oak and beech, falling slowly and turning as they go. */
export const leaves = (): Scene => definition;
