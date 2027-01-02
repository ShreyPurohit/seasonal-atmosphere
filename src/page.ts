import { paintImages, type Box } from './backdrop.js';
import { clamp } from './math.js';

/** Marks our own element, so that the page reader and the pointer ignore it. */
export const HOST = 'data-seasonal-atmosphere';
/** Size of one square of the grids, in px. */
export const CELL = 12;
const CLEAR = 'rgba(0, 0, 0, 0)';

export interface PageMap {
  /** The stretch of page that was read. All positions are px from the top left of the page. */
  readonly width: number;
  readonly height: number;
  readonly top: number;
  /** Left, top, width and height of every picture, video, canvas and frame. */
  readonly pictures: readonly (readonly [number, number, number, number])[];
  /** Words and pictures that stay on the screen while the page scrolls, like a header's. In px from the top left of the screen. */
  readonly pinned: readonly Pinned[];
  /** How strong the colour is at a point, 0 for greys to 1. */
  colour(x: number, y: number): number;
  /** How light the page is at a point, 0 to 1. */
  light(x: number, y: number): number;
  /** How visible a particle may be there: 0 over text, 1 in open space. */
  quiet(x: number, y: number): number;
  /** Whether the screen lies in this stretch, with some px to spare unless the page ends there. */
  covers(scrollY: number, spare?: number): boolean;
}

export interface Pinned {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The sky must stay away: a picture, or text with little contrast to spare. */
  clear: boolean;
}

const context = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!;

// A photo is shrunk once and kept while it exists, because shrinking is the slow part.
const thumbs = new WeakMap<HTMLImageElement, { key: string; canvas: HTMLCanvasElement | null }>();
function thumb(img: HTMLImageElement, W: number, H: number) {
  const key = [img.currentSrc, W | 0, H | 0].join();
  const had = thumbs.get(img);
  if (had && had.key === key) return had.canvas;
  let canvas: HTMLCanvasElement | null = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(W / CELL));
  canvas.height = Math.max(1, Math.ceil(H / CELL));
  const g = context(canvas);
  const w = img.naturalWidth, h = img.naturalHeight, k = Math.max(W / w, H / h);
  g.scale(1 / CELL, 1 / CELL);
  g.drawImage(img, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
  try {
    g.getImageData(0, 0, 1, 1);
  } catch {
    canvas = null; // a photo from another site that we may not read
  }
  thumbs.set(img, { key, canvas });
  return canvas;
}

/** Contrast of a text colour against white. 0 when the colour cannot be read, to be safe. */
function onWhite(colour: string) {
  const m = colour.match(/^rgba?\((\d+), (\d+), (\d+)\)$/);
  if (!m) return 0;
  const f = (s: string) => {
    const v = +s / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 1.05 / (0.2126 * f(m[1]) + 0.7152 * f(m[2]) + 0.0722 * f(m[3]) + 0.05);
}

/** True for a solid, dark colour. See-through colours count as light, to be safe. */
const isDark = (colour: string) => onWhite(colour) > 7;

/** Reads the page around the screen, `reach` screens up and down, into two coarse grids: how light it is, and how quiet to be. */
export function readPage(reach: number, end: number, scrolls: boolean): PageMap {
  const W = document.documentElement.clientWidth, view = innerHeight;
  const top = Math.max(0, Math.floor(scrollY - view * reach)), H = view * (1 + 2 * reach), dy = scrollY - top;
  const w = Math.ceil(W / CELL) + 1, h = Math.ceil(H / CELL) + 1;
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = context(c);
    g.scale(1 / CELL, 1 / CELL);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    return g;
  };
  const tone = layer(), hush = layer();
  hush.globalCompositeOperation = 'darken';
  const pinned: Pinned[] = [];
  let stays = 0; // inside something that stays on the screen: 1, or 2 when it fills the screen, like a backdrop
  const calm = (r: DOMRect, level: number, pad: number) => {
    if (stays) {
      if (level < 0.5) pinned.push({ x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2, clear: level === 0 });
      return;
    }
    const v = Math.round(level * 255);
    hush.fillStyle = `rgb(${v},${v},${v})`;
    hush.fillRect(r.left - pad, r.top + dy - pad, r.width + pad * 2, r.height + pad * 2);
  };
  const pictures: [number, number, number, number][] = [], range = document.createRange();
  const far = (r: DOMRect) => r.bottom + dy < -40 || r.top + dy > H + 40;

  /** The whole page. A background on the root or the body is laid out over it. */
  const sheet = (): Box => {
    const r = document.documentElement.getBoundingClientRect();
    return [r.left, r.top + dy, r.width, r.height];
  };
  const above: (() => void)[] = []; // what stays on the screen lies over the rest, wherever it is written, so it is read last
  const visit = (n: Node, large: boolean, faint: boolean, dark: boolean, now = false) => {
    if (n.nodeType === 3) {
      if (!(n as Text).data.trim()) return;
      range.selectNodeContents(n);
      // exactly 0 marks text with little contrast to spare
      for (const r of range.getClientRects()) calm(r, faint ? 0 : 0.01, large ? 6 : 16);
      return;
    }
    if (n.nodeType !== 1) return;
    const e = n as Element;
    if (e.matches(`script,style,noscript,template,[${HOST}]`)) return;
    const s = getComputedStyle(e);
    if (s.display === 'none' || s.visibility === 'hidden') return;
    const r = e.getBoundingClientRect(), body = e === document.body;
    const before = stays, fills = r.width > W * 0.9 && r.height > view * 0.9;
    const stuck = s.position === 'fixed' || (s.position === 'sticky' && scrollY > 0 && Math.abs(r.top - parseFloat(s.top)) < 1);
    if (stuck && !now && !stays && !fills && !(parseInt(s.zIndex) < 0)) {
      above.push(() => visit(n, large, faint, dark, true));
      return;
    }
    // A map that stays in use while the page scrolls must not hold what stays behind on the screen.
    if (scrolls && stuck) stays = fills ? 2 : 1;
    if (stays && (r.bottom < 0 || r.top > view)) {
      stays = before;
      return;
    }
    const all = body || (stays === 2 && fills), seen = all || !stays; // a backdrop lies behind the whole page
    const box = [all ? 0 : r.left, all ? 0 : r.top + dy, all ? W : r.width, all ? H : r.height] as const;
    if (!stays && !body && s.display !== 'contents' && r.height && far(r)) return; // skip whole sections that are far away
    if (s.backgroundColor !== CLEAR) {
      tone.fillStyle = s.backgroundColor;
      if (seen) tone.fillRect(...box);
      dark = isDark(s.backgroundColor);
    }
    if (s.backgroundImage !== 'none') {
      dark = false; // it could be anything
      if (seen) paintImages(tone, s, box, body ? sheet() : all ? undefined : box, s.backgroundColor !== CLEAR);
    }
    // A button's words are checked for contrast below, and a tick box has none. What stands in a field cannot be read, so play safe.
    if (e.matches('button,[type=checkbox],[type=radio]')) calm(r, 0.01, 12);
    else if (e.matches('input,select,textarea')) calm(r, 0, 12);
    if (e.matches('img,video,canvas,iframe')) {
      if (seen) pictures.push([box[0], box[1] + top, box[2], box[3]]);
      else pinned.push({ x: r.left, y: r.top, w: r.width, h: r.height, clear: true });
    }
    if (e instanceof HTMLImageElement && e.complete && e.naturalWidth && r.width && seen) {
      if (r.width * r.height < innerWidth * innerHeight * 0.75) calm(r, 0.8, 0); // a full-screen photo is a backdrop
      const t = thumb(e, r.width, r.height);
      if (t) {
        tone.drawImage(t, ...box);
        tone.fillStyle = '#0005';
      } else tone.fillStyle = '#777';
      tone.fillRect(...box); // photos keep the natural, lighter colours for longer
    }
    const big = parseFloat(s.fontSize) >= 30, ink = onWhite(s.color);
    // Only words on light paper can lose contrast. Near-white ones must stand on something dark, whatever it is.
    // See-through letters show nothing themselves: something else is drawn there, like a counter that is still rolling.
    const hollow = /, 0\)$/.test(s.color) && !/text/.test(s.webkitBackgroundClip || s.backgroundClip);
    const pale = !dark && !hollow && ink < (big ? 3.5 : 5.6) && !(ink > 0 && ink < 1.7);
    for (let c = e.firstChild; c; c = c.nextSibling) visit(c, big, pale, dark);
    stays = before;
  };

  const rootStyle = getComputedStyle(document.documentElement), root = rootStyle.backgroundColor;
  if (root !== CLEAR) {
    tone.fillStyle = root;
    tone.fillRect(0, 0, W, H);
  }
  paintImages(tone, rootStyle, [0, 0, W, H], sheet(), root !== CLEAR);
  visit(document.body, false, false, rootStyle.backgroundImage === 'none' && isDark(root));
  for (const read of above) read(); // may grow while it runs

  const grid = (g: CanvasRenderingContext2D, value: (d: Uint8ClampedArray, i: number) => number) => {
    const d = g.getImageData(0, 0, w, h).data, out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = value(d, i * 4);
    return (x: number, y: number) => out[clamp(((y - top) / CELL) | 0, 0, h - 1) * w + clamp((x / CELL) | 0, 0, w - 1)];
  };
  return {
    width: W,
    height: H,
    top,
    pictures,
    pinned,
    colour: grid(tone, (d, i) => (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])) / 255),
    light: grid(tone, (d, i) => (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255),
    quiet: grid(hush, (d, i) => d[i] / 255),
    covers: (y, spare = 0) => (top === 0 || y >= top + spare) && Math.min(y + view + spare, end) <= top + H,
  };
}
