import { clamp, mix, smooth } from './math.js';
import { CELL, type PageMap } from './page.js';
import { blur, layer, toCanvas } from './pixels.js';
import type { Scene, View } from './scene.js';
import { onlyKnown, warn } from './tell.js';

const STRENGTH = 0.8;

export interface BackgroundOptions {
  /**
   * On light pages, tints the background while the scene runs, so that the scene shows up. Your CSS stays as it is.
   * `false` leaves your background alone. `'pale'` is a gentle tint, `'evening'` a deeper one.
   * Default: true, which picks the one that suits the scene.
   */
  background?: boolean | 'pale' | 'evening';
}

/** The tint, and what lies over it towards the bottom of the screen. */
export type SkyColours = readonly [tint: readonly number[], bottom: string];

export const LAVENDER: SkyColours = [[190, 194, 234], '#fff0'];

/** A scene without a sky and with each of them. All are made once, so React sees the same scene on every render. */
export function withSkies(define: (colours?: SkyColours) => Scene, pale: SkyColours, evening: SkyColours, usual: 'pale' | 'evening') {
  const plain = define(), tinted = { pale: define(pale), evening: define(evening) };
  return (options: BackgroundOptions = {}): Scene => {
    const { background = true } = options;
    onlyKnown(options, ['background']);
    if (![true, false, 'pale', 'evening'].includes(background)) warn(`"background" must be true, false, 'pale' or 'evening'. Got "${background}", so the usual one is used.`);
    return background === 'pale' || background === 'evening' ? tinted[background] : background ? tinted[usual] : plain;
  };
}

/** How much sky a point of the page should have: none on dark areas and strong colours. */
const wanted = (page: PageMap, x: number, y: number) =>
  smooth(0.74, 0.93, page.light(x, y)) * (1 - smooth(0.12, 0.3, page.colour(x, y)));

/** The tint for the whole stretch of page that was read, one pixel per grid cell, with a cell to spare all round. */
function paintTint(page: PageMap, colour: readonly number[]) {
  const w = Math.ceil(page.width / CELL) + 2, h = Math.ceil(page.height / CELL) + 2;
  const a = new Float32Array(w * h * 4), faint = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = clamp((x - 0.5) * CELL, 6, page.width - CELL), py = clamp((y - 0.5) * CELL, 6, page.height - CELL) + page.top;
    const i = (y * w + x) * 4;
    // reach one cell past an edge, or a pale line shows where a light section meets a dark one
    for (const [m, n] of [[0, 0], [CELL, 0], [-CELL, 0], [0, CELL], [0, -CELL]]) a[i] = Math.max(a[i], wanted(page, px + m, py + n));
    faint[i] = page.quiet(px, py) === 0 ? 1 : 0;
    a[i + 3] = faint[i + 3] = 1; // the last channel corrects the blur at the borders
  }
  // Pictures are cut out exactly later, so carry the sky on underneath them. Otherwise they get a pale rim.
  const under = new Uint8Array(w * h);
  for (const [left, y0, pw, ph] of page.pictures) {
    const top = y0 - page.top;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if ((x + 0.5) * CELL > left && (x - 1.5) * CELL < left + pw && (y + 0.5) * CELL > top && (y - 1.5) * CELL < top + ph) under[y * w + x] = 1;
    }
  }
  for (let pass = 0; pass < 4; pass++) {
    const next: [number, number][] = [];
    for (let i = 0; i < under.length; i++) {
      if (!under[i]) continue;
      const x = i % w;
      let n = 0, sum = 0;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= under.length || under[j]) continue;
        n++;
        sum += a[j * 4];
      }
      if (n) next.push([i, sum / n]);
    }
    for (const [i, v] of next) {
      a[i * 4] = v;
      under[i] = 0;
    }
  }
  blur(faint, w, h, 2);
  for (let i = 0; i < a.length; i += 4) {
    const v = a[i] * STRENGTH * (1 - 0.97 * smooth(0, 0.28, faint[i] / faint[i + 3])); // stay clear of faint text
    for (let k = 0; k < 3; k++) a[i + k] = mix(1, colour[k] / 255, v);
  }
  return toCanvas(a, w, h);
}

export type Sky = ReturnType<typeof makeSky>;

/**
 * Snow, rain and fireflies cannot be seen against white paper, so light areas get a sky behind them.
 * The layer multiplies, so dark letters stay dark. It skips photos, dark areas and strong colours.
 */
export function makeSky([colour, bottom]: SkyColours) {
  // It is laid on the page itself, not on the screen, so the browser scrolls both together and it can never trail behind.
  const box = document.createElement('div'), canvas = layer(1, 1), g = canvas.getContext('2d', { alpha: false })!;
  const shade = document.createElement('div'); // paler towards the bottom of the screen
  box.className = 'sky';
  box.dataset.about = 'Tint from seasonal-atmosphere. To turn it off, pass { background: false } to the scene.'; // for whoever inspects the page
  box.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('aria-hidden', 'true');
  box.append(canvas, shade);
  interface Tint { map: HTMLCanvasElement; page: PageMap }
  let last = 1; // `fade` when it was last drawn
  let tint: Tint | undefined, old: Tint | undefined, drawn: HTMLCanvasElement | undefined;
  let fade = 1;

  /** How much sky there is at a point of the page. Pictures never have any. */
  function at(x: number, y: number) {
    if (!tint) return 0;
    for (const [l, t, w, h] of tint.page.pictures) if (x >= l && x < l + w && y >= t && y < t + h) return 0;
    return wanted(tint.page, x, y) * STRENGTH;
  }

  function draw({ sheet, page, scroll, height, pad, scale, arrive, dt }: View) {
    if (!box.isConnected) sheet.append(box);
    box.hidden = false;
    if (tint?.page !== page) {
      let change = 0;
      if (tint) for (let k = 0; k < 40; k++) {
        const x = ((k * 0.618) % 1) * page.width, y = scroll + ((k + 0.5) / 40) * height;
        change += Math.abs(page.light(x, y) - tint.page.light(x, y)) / 40;
      }
      if (change > 0.15) { // a theme switch: cross over gently
        old = tint;
        fade = 0;
      }
      tint = { map: paintTint(page, colour), page };
    }
    fade = Math.min(1, fade + dt * 1.8);
    if (fade === 1) old = undefined;
    const opacity = arrive.toFixed(3);
    if (box.style.opacity !== opacity) box.style.opacity = opacity;
    shade.style.transform = `translateY(${scroll - page.top}px)`;
    if (drawn === tint.map && !old && last === 1) return; // only a new reading of the page changes the picture
    last = fade;
    drawn = tint.map;
    const s = Math.min(scale, Math.sqrt((pad ? 4e6 : 8e6) / (page.width * page.height))); // it is soft, so phones and huge screens can do with fewer pixels
    const w = Math.ceil(page.width * s), h = Math.ceil(page.height * s);
    box.style.top = `${page.top}px`;
    box.style.width = `${w / s}px`;
    box.style.height = `${h / s}px`;
    const seen = height - 2 * pad;
    shade.style.height = `${height * 2}px`;
    shade.style.background = `linear-gradient(#fff0 ${pad + seen * 0.2}px, ${bottom} ${pad + seen}px)`;
    shade.replaceChildren(...page.pinned.filter((p) => p.clear).map((p) => {
      const patch = document.createElement('div');
      patch.style.cssText = `left:${p.x}px;top:${p.y + pad}px;width:${p.w}px;height:${p.h}px;background:#fff`;
      return patch;
    }));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const lay = ({ map, page: p }: Tint, strength: number) => {
      g.globalAlpha = strength;
      g.drawImage(map, -CELL * s, (p.top - page.top - CELL) * s, map.width * CELL * s, map.height * CELL * s);
    };
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    if (old) lay(old, 1);
    lay(tint, fade);
    g.globalAlpha = 1;
    g.fillStyle = '#fff'; // never tint a picture
    for (const [x, y, pw, ph] of page.pictures) {
      const l = Math.round(x * s), t = Math.round((y - page.top) * s);
      g.fillRect(l, t, Math.round((x + pw) * s) - l, Math.round((y - page.top + ph) * s) - t);
    }
  }

  function hide() {
    box.hidden = true;
    tint = old = drawn = undefined;
    fade = 1;
  }
  return { draw, at, hide };
}
