import { clamp } from './math.js';

/** Premultiplied colours, 0 to 1, four numbers for each pixel. */
export type Pixels = Float32Array;

export function layer(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/** Softens in place, reaching `r` pixels. Two box blurs in each direction. */
export function blur(px: Pixels, w: number, h: number, r: number) {
  const out = new Float32Array(px.length);
  for (let pass = 0; pass < 4; pass++) {
    const across = pass % 2 === 0, n = across ? w : h, m = across ? h : w;
    const step = (across ? 1 : w) * 4, line = (across ? w : 1) * 4;
    for (let j = 0; j < m; j++) for (let c = 0; c < 4; c++) {
      const o = j * line + c;
      let sum = 0;
      for (let i = -r; i < n; i++) {
        if (i + r < n) sum += px[o + (i + r) * step];
        if (i - r - 1 >= 0) sum -= px[o + (i - r - 1) * step];
        if (i >= 0) out[o + i * step] = sum / (2 * r + 1);
      }
    }
    px.set(out);
  }
  return px;
}

export function toCanvas(px: Pixels, w: number, h: number) {
  const c = layer(w, h), g = c.getContext('2d')!, d = g.createImageData(w, h);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a < 0.002) continue;
    for (let k = 0; k < 3; k++) d.data[i + k] = clamp((px[i + k] / a) * 255, 0, 255);
    d.data[i + 3] = clamp(a * 255, 0, 255);
  }
  g.putImageData(d, 0, 0);
  return c;
}

/** Moves the pen to a place and turns it. One call costs far less than save, translate, rotate and restore. */
export function turnTo(g: CanvasRenderingContext2D, scale: number, x: number, y: number, angle: number) {
  const c = scale * Math.cos(angle), s = scale * Math.sin(angle);
  g.setTransform(c, s, -s, c, scale * x, scale * y);
}

/** Averages a picture drawn `fine` times too large into one square cell of `out`, with its corner at ox, oy. */
export function shrink(px: Pixels, cell: number, fine: number, out: Uint8ClampedArray, width: number, ox: number, oy: number) {
  for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
    let r = 0, g = 0, b = 0, w = 0;
    for (let j = 0; j < fine; j++) for (let i = 0; i < fine; i++) {
      const o = ((y * fine + j) * cell * fine + x * fine + i) * 4;
      r += px[o];
      g += px[o + 1];
      b += px[o + 2];
      w += px[o + 3];
    }
    if (!w) continue;
    const o = ((oy + y) * width + ox + x) * 4;
    out[o] = (r / w) * 255;
    out[o + 1] = (g / w) * 255;
    out[o + 2] = (b / w) * 255;
    out[o + 3] = (w / (fine * fine)) * 255;
  }
}
