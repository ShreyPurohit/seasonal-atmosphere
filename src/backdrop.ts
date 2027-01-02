/** Left, top, width and height. */
export type Box = readonly [number, number, number, number];
/** Red, green and blue from 0 to 255, and how solid from 0 to 1. */
type Colour = readonly number[];
type Stop = [at: number, colour: Colour];

const pieces = new Map<string, readonly string[]>();
/** Splits at the commas that are not inside brackets. Sites repeat the same few styles, so the answers are kept. */
function split(css: string) {
  const had = pieces.get(css);
  if (had) return had;
  const parts: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= css.length; i++) {
    const c = css[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (i === css.length || (c === ',' && !depth)) {
      parts.push(css.slice(from, i).trim());
      from = i + 1;
    }
  }
  if (pieces.size > 500) pieces.clear(); // a page may animate its gradients
  pieces.set(css, parts);
  return parts;
}

// The browser works out every way to write a colour. Each one is asked for once.
const known = new Map<string, Colour>();
let probe: CanvasRenderingContext2D | undefined;
function rgba(css: string) {
  let c = known.get(css);
  if (!c) {
    probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = css;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    if (known.size > 500) known.clear(); // a page may animate its colours
    known.set(css, (c = [r, g, b, a / 255]));
  }
  return c;
}
const write = ([r, g, b, a]: Colour) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** Between two colours the way CSS does it: a colour that fades to nothing does not pass through grey. */
function between(p: Colour, q: Colour, t: number): Colour {
  const a = p[3] * (1 - t) + q[3] * t;
  return [0, 1, 2].map((i) => (a ? (p[i] * p[3] * (1 - t) + q[i] * q[3] * t) / a : 0)).concat(a);
}

/** A length in px, or a share of `whole`. Undefined for anything else. */
function px(css: string | undefined, whole: number) {
  const m = css?.match(/^(-?[\d.]+(?:e-?\d+)?)(px|%)$/);
  return m ? (m[2] === '%' ? (+m[1] / 100) * whole : +m[1]) : undefined;
}

/** `right 20%` or `top` as two lengths, across and down. Some browsers keep the words as they were written. */
function spot(css: string) {
  const words = css.split(' ');
  if (!words[1]) words.push('center');
  if (/top|bottom/.test(words[0]) || /left|right/.test(words[1])) words.reverse();
  return words.map((word) => ({ left: '0%', top: '0%', center: '50%', right: '100%', bottom: '100%' })[word] ?? word);
}

/** The colours along a line of `length` px. Those without a place are spread evenly between the others. */
function readStops(parts: string[], length: number): Stop[] {
  const stops: [number | undefined, Colour][] = [];
  for (const part of parts) {
    const m = part.match(/^([a-z-]+\(.*\))(.*)$/);
    if (!m) continue; // a hint about where the middle lies
    const places = m[2].trim().split(' ');
    for (const place of places) stops.push([px(place, length), rgba(m[1])]);
  }
  if (!stops.length) return [];
  stops[0][0] ??= 0;
  stops[stops.length - 1][0] ??= length;
  let from = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i][0] === undefined) continue;
    const a = stops[from][0]!, b = (stops[i][0] = Math.max(a, stops[i][0]!));
    for (let k = from + 1; k < i; k++) stops[k][0] = a + ((b - a) * (k - from)) / (i - from);
    from = i;
  }
  return stops.map(([at, colour]) => [length ? at! / length : 0, colour]);
}

/** Cuts the line to what a canvas takes, from 0 to 1. */
function addStops(line: CanvasGradient, stops: Stop[]) {
  const colourAt = (t: number) => {
    const i = stops.findIndex(([at]) => at > t);
    if (i < 1) return i ? stops[stops.length - 1][1] : stops[0][1];
    const [a, p] = stops[i - 1], [b, q] = stops[i];
    return between(p, q, (t - a) / (b - a));
  };
  line.addColorStop(0, write(colourAt(0)));
  stops.forEach(([at, colour], i) => {
    if (i) {
      const [before, last] = stops[i - 1];
      if (last[3] !== colour[3]) for (const t of [0.25, 0.5, 0.75]) {
        const here = before + (at - before) * t;
        if (here > 0 && here < 1) line.addColorStop(here, write(between(last, colour, t)));
      }
    }
    if (at >= 0 && at <= 1) line.addColorStop(at, write(colour));
  });
  line.addColorStop(1, write(colourAt(1)));
}

/** Lays a gradient over `area`. `place` is the element it belongs to, or undefined when it stays still while the page scrolls. */
function paintGradient(g: CanvasRenderingContext2D, css: string, area: Box, place?: Box) {
  const kind = css.slice(0, css.indexOf('(')), args = [...split(css.slice(kind.length + 1, -1))];
  const isStop = /^[a-z-]+\(/;
  const how = isStop.test(args[0]) ? '' : args.shift()!;
  if (!place || !/^(linear|radial)-gradient$/.test(kind)) {
    // Its place is not known, or it goes round or repeats: one even colour will do. Thin lines on nothing are left out.
    const stops = readStops(args, 1), even = stops.reduce<Colour>((sum, [, c], i) => between(sum, c, 1 / (i + 1)), [0, 0, 0, 0]);
    if (place && stops.some(([, c]) => c[3] < 1)) return;
    g.fillStyle = write(even);
    g.fillRect(...area);
    return;
  }
  const [left, top, w, h] = place;
  let line: CanvasGradient, x = left + w / 2, y = top + h / 2, squash = 1;
  if (kind[0] === 'l') {
    const turn = how.match(/(-?[\d.]+)(deg|grad|rad|turn)/);
    let dx = 0, dy = 1;
    if (turn) {
      const angle = +turn[1] * { deg: Math.PI / 180, grad: Math.PI / 200, rad: 1, turn: Math.PI * 2 }[turn[2] as 'deg' | 'grad' | 'rad' | 'turn'];
      dx = Math.sin(angle);
      dy = -Math.cos(angle);
    } else if (how.includes('to ')) {
      dx = +how.includes('right') - +how.includes('left');
      dy = +how.includes('bottom') - +how.includes('top');
      if (dx && dy) { // the middle colour runs from corner to corner
        const long = Math.hypot(w, h) || 1;
        dx *= h / long;
        dy *= w / long;
      }
    }
    const length = Math.abs(w * dx) + Math.abs(h * dy), stops = readStops(args, length);
    if (!stops.length) return;
    line = g.createLinearGradient((-dx * length) / 2, (-dy * length) / 2, (dx * length) / 2, (dy * length) / 2);
    addStops(line, stops);
  } else {
    const [shape, at = '50% 50%'] = how.split(/ ?\bat /), [ax, ay] = spot(at);
    const cx = px(ax, w) ?? w / 2, cy = px(ay, h) ?? h / 2;
    x = left + cx;
    y = top + cy;
    const pick = shape.includes('closest') ? Math.min : Math.max;
    let rx = pick(Math.abs(cx), Math.abs(w - cx)), ry = pick(Math.abs(cy), Math.abs(h - cy));
    const given = shape.split(' ').filter((s) => /^[\d.]/.test(s));
    if (given.length) {
      rx = px(given[0], w) ?? rx;
      ry = given[1] ? px(given[1], h) ?? ry : rx;
    } else if (shape.includes('circle')) rx = ry = shape.includes('side') ? pick(rx, ry) : Math.hypot(rx, ry);
    else if (!shape.includes('side')) {
      rx *= Math.SQRT2;
      ry *= Math.SQRT2;
    }
    if (!(rx > 0 && ry > 0)) return;
    const stops = readStops(args, rx);
    if (!stops.length) return;
    squash = ry / rx;
    line = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    addStops(line, stops);
  }
  g.save();
  g.translate(x, y);
  g.scale(1, squash);
  g.fillStyle = line;
  g.fillRect(area[0] - x, (area[1] - y) / squash, area[2], area[3] / squash);
  g.restore();
}

/**
 * Adds the gradients and pictures of `background-image` to a map of how light the page is.
 * What is in a picture cannot be read, so a large one counts as dim: then nothing gets a tint that might darken pale words.
 */
export function paintImages(g: CanvasRenderingContext2D, s: CSSStyleDeclaration, area: Box, place: Box | undefined, coloured: boolean) {
  if (s.backgroundImage === 'none' || /text/.test(s.webkitBackgroundClip || s.backgroundClip)) return;
  const images = split(s.backgroundImage.replace(/url\("[^"\\]*(?:\\.[^"\\]*)*"\)/g, 'url()'));
  const sizes = split(s.backgroundSize), repeats = split(s.backgroundRepeat), fixed = split(s.backgroundAttachment);
  for (let i = images.length - 1; i >= 0; i--) { // the first one lies on top
    const image = images[i], size = sizes[i % sizes.length].split(' ');
    // A pattern, an underline or an icon says little about the whole.
    if (image === 'none' || !size.every((v) => /^(auto|cover|contain)$/.test(v) || (v.endsWith('%') && parseFloat(v) >= 100))) continue;
    if (/^[a-z-]*gradient\(/.test(image)) {
      paintGradient(g, image, area, fixed[i % fixed.length] === 'fixed' ? undefined : place);
      continue;
    }
    // An icon, or a texture on a colour that the site has chosen to go with it.
    if (size.every((v) => v === 'auto') && (coloured || repeats[i % repeats.length] === 'no-repeat')) continue;
    g.save();
    g.globalCompositeOperation = 'darken';
    g.fillStyle = '#777';
    g.fillRect(...area);
    g.restore();
  }
}
