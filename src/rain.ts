import { clamp, mix, smooth } from './math.js';
import { CELL, type PageMap } from './page.js';
import { blur, toCanvas } from './pixels.js';
import type { Particle, Scene, SceneDefinition } from './scene.js';
import { makeSky, type Sky, type SkyOptions } from './sky.js';

// Rain: fine, soft, slanted. Far drops are a faint veil, near ones are rare. One wind tilts all of them together.

const LONG = 64, WIDE = 12; // size of one stored streak
const ON_LIGHT = [84, 98, 114];
const INKS = [[222, 230, 238], ON_LIGHT, [255, 255, 255]]; // on dark, on light, on the rainy sky

/** A drop in motion: a fine line that fades in along the tail and ends softly. */
function streak(ink: number[], soft: boolean, shaded: boolean) {
  const px = new Float32Array(LONG * WIDE * 4);
  for (let y = 0; y < LONG; y++) for (let x = 0; x < WIDE; x++) {
    const v = y / (LONG - 1), body = Math.pow(smooth(0, 0.8, v), 1.2) * (1 - smooth(0.88, 1, v)), r = mix(1, soft ? 2.2 : 1.5, v);
    const a = body * Math.exp(-(((x - WIDE / 2 + 0.5) / r) ** 2)), i = (y * WIDE + x) * 4;
    const s = shaded ? 0.22 * body * Math.exp(-(((x - WIDE / 2 - 1.6) / (r * 1.1)) ** 2)) * (1 - a) : 0; // a shaded side, which gives pale drops an edge
    for (let k = 0; k < 3; k++) px[i + k] = (a * ink[k] + s * ON_LIGHT[k]) / 255;
    px[i + 3] = a + s;
  }
  return toCanvas(px, WIDE, LONG);
}

/** Clear over text, thin beside it. One pixel per grid cell, with a cell to spare all round. */
function paintMask(page: PageMap) {
  const w = Math.ceil(page.width / CELL) + 2, h = Math.ceil(page.height / CELL) + 2;
  const a = new Float32Array(w * h * 4), edge = new Float32Array(w * h * 4).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    a[(y * w + x) * 4 + 3] = page.quiet(clamp((x - 0.5) * CELL, 0, page.width - 1), clamp((y - 0.5) * CELL, 0, page.height - 1) + page.top);
  }
  const far = a.slice(), rim = edge.slice();
  blur(a, w, h, 2);
  blur(edge, w, h, 2);
  blur(far, w, h, 5);
  blur(rim, w, h, 5);
  for (let i = 3; i < a.length; i += 4) a[i] = smooth(0.42, 1, a[i] / edge[i]) * mix(0.12, 1, smooth(0.62, 0.99, far[i] / rim[i]));
  return toCanvas(a, w, h);
}

interface Drop extends Particle {
  near: number;
  strength: number;
  fall: number;
  long: number;
  wide: number;
  /** Where it is heading, in px/s. */
  dx: number;
  dy: number;
}

interface Art {
  /** Sharp and soft streaks for each ink. */
  streaks: HTMLCanvasElement[][];
  sky?: Sky;
  mask?: { page: PageMap; canvas: HTMLCanvasElement };
}

const define = (withSky: boolean): SceneDefinition<Drop, Art> => ({
  id: 'rain',
  label: 'Rain',
  quick: true,
  thin: 0.5,
  turns: [0.3, 0.8],
  count: (w, h) => Math.round(clamp((w * h) / 5200, 50, 280)),
  async paint(breathe) {
    const streaks: HTMLCanvasElement[][] = [];
    for (let i = 0; i < INKS.length; i++) {
      streaks.push([streak(INKS[i], false, i === 2), streak(INKS[i], true, i === 2)]);
      await breathe();
    }
    return { streaks, sky: withSky ? makeSky([204, 213, 221], '#fff3') : undefined };
  },
  make(u, _index, rnd) {
    const z = Math.pow(u, 1.9), near = smooth(0.95, 1, z), fall = (430 + 430 * z + 160 * near) * (0.92 + 0.16 * rnd());
    return {
      z,
      near,
      r: 6,
      fall,
      long: fall * (0.05 + 0.016 * z),
      wide: 0.95 + 0.75 * z + 0.35 * near,
      strength: mix(0.26, 0.72, smooth(0, 0.6, z)) * (1 - 0.5 * near),
      dx: 0,
      dy: 1,
    };
  },
  move(b, dt, wind) {
    b.dx = b.fall * (0.1 + 0.0042 * Math.min(wind, 130));
    b.dy = b.fall;
    b.x += b.dx * dt;
    b.y += b.dy * dt;
  },
  under: (art, view) => art.sky?.draw(view),
  leave: (art) => art.sky?.hide(),
  draw(g, b, alpha, { streaks, sky }, { scroll, scale }) {
    const y = b.y + scroll;
    const pale = !!sky && Math.max(sky.at(b.x, y), sky.at(b.x, y - 26), sky.at(b.x, y + 14)) > 0.3;
    const dx = b.dx + b.vx, dy = b.dy + b.vy, v = Math.hypot(dx, dy) || 1, c = (scale * dy) / v, s = (scale * dx) / v;
    g.setTransform(c, -s, s, c, scale * b.x, scale * b.y); // point the streak along its path, without the cost of save and restore
    // middle greys need stronger ink
    g.globalAlpha = alpha * Math.min(1, b.strength * (pale ? 1.7 : (1 + 1.1 * (1 - Math.abs(2 * b.tone - 1))) * (1.25 - 0.25 * b.tone)));
    const wide = b.wide * (pale ? 4.6 : 3.6);
    g.drawImage(streaks[pale ? 2 : b.tone > 0.5 ? 1 : 0][b.near > 0.3 ? 1 : 0], -wide / 2, -b.long, wide, b.long);
  },
  /** Drops are too fast to fade one by one near words, so the whole picture is masked. */
  over(g, art, { page, scroll, pad, scale }) {
    if (art.mask?.page !== page) art.mask = { page, canvas: paintMask(page) };
    const { canvas } = art.mask;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.imageSmoothingQuality = 'low'; // the mask is soft already, and this halves the work
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(canvas, -CELL, page.top - scroll - CELL, canvas.width * CELL, canvas.height * CELL);
    g.globalCompositeOperation = 'source-over';
    g.imageSmoothingQuality = 'high';
    for (const p of page.pinned) g.clearRect(p.x, p.y + pad, p.w, p.h);
  },
});

const plain = /* @__PURE__ */ define(false), tinted = /* @__PURE__ */ define(true); // made once, so React sees the same scene on every render

/** Fine, slanted rain. It suits dark pages. On white, text-led pages turn on `sky`. */
export const rain = ({ sky = false }: SkyOptions = {}): Scene => (sky ? tinted : plain);
