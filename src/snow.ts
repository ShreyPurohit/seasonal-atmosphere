import { clamp, mix, random, smooth, TAU, type Random } from './math.js';
import { blur, toCanvas } from './pixels.js';
import type { Particle, Scene, SceneDefinition } from './scene.js';
import { makeSky, type Sky, type SkyOptions } from './sky.js';

// Snow: many, light, slow, almost straight down between gusts. Irregular clumps, never perfect circles.

const S = 64; // size of one stored flake
const R = 15; // radius of the flake inside it
const KINDS = 8;
const SOFT = [0, 2, 6]; // amounts of blur

/** A white clump. For light pages it also carries a soft blue shadow, which gives it an edge. */
function flake(rnd: Random, soft: number, onLight: boolean) {
  const px = new Float32Array(S * S * 4), shadow = new Float32Array(S * S * 4);
  const lobes = Array.from({ length: 9 + ((rnd() * 4) | 0) }, (_, i) => {
    const a = i * 2.4 + rnd() * 1.1, d = i ? R * (0.3 + 0.34 * rnd()) : 0; // spread around, so no shape turns into a heart
    return [S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, R * (i ? 0.3 + 0.24 * rnd() : 0.8), 0.75 + 0.25 * rnd()];
  });
  const cover = (x: number, y: number) => {
    let clear = 1;
    for (const [lx, ly, r, k] of lobes) clear *= 1 - k * (1 - smooth(r * 0.15, r * 1.45, Math.hypot(x - lx, y - ly)));
    return 1 - clear;
  };
  if (onLight) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const a = cover(x - 1, y - 1.8) * 0.5, i = (y * S + x) * 4;
      shadow[i] = a * 0.4;
      shadow[i + 1] = a * 0.57;
      shadow[i + 2] = a * 0.83;
      shadow[i + 3] = a;
    }
    blur(shadow, S, S, 3);
  }
  const low = onLight ? 0.97 : 0.89;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, a = cover(x, y);
    const lit = clamp(0.5 + ((S / 2 - x) * 0.55 + (S / 2 - y) * 0.8) / (R * 2.1), 0, 1); // light from the upper left
    for (let k = 0; k < 3; k++) px[i + k] = a * mix(low + 0.03 * k, 1, lit) + shadow[i + k] * (1 - a);
    px[i + 3] = a + shadow[i + 3] * (1 - a);
  }
  return toCanvas(blur(px, S, S, soft || 1), S, S);
}

interface Flake extends Particle {
  /** Index into SOFT: the nearest flakes are out of focus. */
  soft: 0 | 1 | 2;
  strength: number;
  fall: number;
  kind: number;
  turn: number;
  spin: number;
  phase: number;
  pace: number;
  sway: number;
}

interface Art {
  /** Flakes for dark and for light backgrounds, by blur, then by shape. */
  flakes: HTMLCanvasElement[][][];
  sky?: Sky;
}

const define = (withSky: boolean): SceneDefinition<Flake, Art> => ({
  id: 'snow',
  label: 'Snow',
  thin: 0.45,
  turns: [0.74, 0.93],
  count: (w, h) => Math.round(clamp((w * h) / 5000, 62, 290)),
  async paint(breathe) {
    const flakes: Art['flakes'] = [[], []];
    for (const light of [0, 1]) for (const soft of SOFT) {
      const rnd = random(7), set: HTMLCanvasElement[] = [];
      for (let k = 0; k < KINDS; k++) {
        set.push(flake(rnd, soft, !!light));
        await breathe();
      }
      flakes[light].push(set);
    }
    return { flakes, sky: withSky ? makeSky([214, 231, 249], '#fff6') : undefined };
  },
  make(u, _index, rnd) {
    const z = Math.pow(u, 2.05), near = smooth(0.955, 1, z);
    return {
      z,
      r: (1.15 + 5 * z) * (0.8 + 0.4 * rnd()) + 4 * near,
      soft: near > 0.4 ? 2 : near > 0.05 ? 1 : 0,
      strength: mix(0.5, 1, smooth(0, 0.35, z)) * (1 - 0.45 * near),
      fall: (18 + 54 * z + 44 * near) * (0.8 + 0.4 * rnd()),
      kind: (rnd() * KINDS) | 0,
      turn: rnd() * TAU,
      spin: (rnd() - 0.5) * 0.9,
      phase: rnd() * TAU,
      pace: 0.5 + 0.8 * rnd(),
      sway: 5 + 9 * rnd(),
    };
  },
  move(b, dt, wind, time) {
    const swing = time * b.pace;
    b.x += (wind * (0.35 + 0.95 * b.z) + Math.cos(swing + b.phase) * b.sway + Math.cos(swing * 2.3 + b.phase) * b.sway * 0.35) * dt;
    b.y += (b.fall + Math.sin(swing * 1.7 + b.phase) * b.fall * 0.16) * dt;
    b.turn += b.spin * dt;
  },
  under: (art, view) => art.sky?.draw(view),
  leave: (art) => art.sky?.hide(),
  draw(g, b, alpha, art) {
    const s = (b.r / R) * S * (1 + 0.45 * b.tone);
    for (let light = 0; light < 2; light++) {
      const v = alpha * (light ? b.tone * Math.pow(b.strength, 0.4) : (1 - b.tone) * b.strength);
      if (v < 0.015) continue;
      const picture = art.flakes[light][b.soft][b.kind];
      g.globalAlpha = v;
      if (b.r < 2) { // too small for its angle to show
        g.drawImage(picture, b.x - s / 2, b.y - s / 2, s, s);
        continue;
      }
      g.save();
      g.translate(b.x, b.y);
      g.rotate(Math.cos(b.turn) * 0.35);
      g.drawImage(picture, -s / 2, -s / 2, s, s);
      g.restore();
    }
  },
});

const plain = /* @__PURE__ */ define(false), tinted = /* @__PURE__ */ define(true); // made once, so React sees the same scene on every render

/** Soft snow. White flakes hardly show on white pages, so turn on `sky` there. */
export const snow = ({ sky = false }: SkyOptions = {}): Scene => (sky ? tinted : plain);
