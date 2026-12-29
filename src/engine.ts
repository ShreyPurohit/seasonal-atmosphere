import { patch, wind } from './air.js';
import { addControls, CONTROL_CSS, type Wanted } from './controls.js';
import { inSeason } from './dates.js';
import { clamp, mix, smooth } from './math.js';
import { HOST, readPage, type PageMap } from './page.js';
import { once, partsOf, type Day, type Particle, type Scene, type SceneDefinition, type View } from './scene.js';
import type { Sky } from './sky.js';

export interface StartOptions {
  /** How much is in the air. Default: `medium`. */
  amount?: 'light' | 'medium' | 'heavy';
  /** Show the small visitor button. If you turn it off, give visitors another way to stop the scene. Default: true. */
  controls?: boolean;
  /** Keep the visitor's choice for their next page or visit, in their own browser. Default: true. */
  remember?: boolean;
  /**
   * First and last day of the year to show anything, as month and day: `from: '12-01', to: '02-28'`.
   * Both days count, on the visitor's own calendar, and the range repeats every year. Checked once, on `start`.
   */
  from?: string;
  to?: string;
}

export interface AtmosphereHandle {
  /**
   * Fades out, then removes everything from the page. Resolves once it is gone.
   * Pass `{ fade: false }` to remove it at once, before `stop` returns.
   */
  stop(options?: { fade?: boolean }): Promise<void>;
}

const CANVAS_CSS = `.sheet{position:absolute;top:0;left:0;overflow:hidden;overflow:clip;pointer-events:none}.sheet *{position:absolute;top:0;left:0;width:100%;height:100%}.air{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40}.sheet .air{position:absolute;inset:0 auto auto 0;height:auto}.sky{z-index:39;overflow:hidden;mix-blend-mode:multiply}[hidden]{display:none!important}@media print{*{display:none!important}}`;
const AMOUNTS = ['light', 'medium', 'heavy'];
const DENSITY = [0.45, 1, 1.7];
const KEY = 'seasonal-atmosphere';
const FADE_IN = 3, FADE_OUT = 0.7, MELT = 6; // seconds. A change by the clock is slow: nobody asked for it, so it should not startle

/** A scene that is showing. There are several after `together`, and while one melts into another. */
interface Part {
  scene: SceneDefinition;
  art: unknown;
  particles: Particle[];
  melt: Melt;
}
/** How far something is there, from 0 to 1, and whether it is to stay. */
interface Melt {
  level: number;
  stays: boolean;
}
const NONE: readonly SceneDefinition[] = [];
/** What a scene shows at this moment. The last hours of a day run on past midnight. */
function partsNow(scene: Scene | undefined) {
  if (!scene) return NONE;
  if (!('hours' in scene)) return partsOf(scene);
  const { hours } = scene as Day, hour = new Date().getHours();
  return (hours.filter(([h]) => h <= hour).pop() ?? hours[hours.length - 1])[1];
}
const isEmpty = (scene: Scene) => ('hours' in scene ? !(scene as Day).hours.some(([, parts]) => parts.length) : !partsOf(scene).length);

/** Where the running atmosphere is kept: on the page itself, so that a second copy of this package finds it too. */
const RUNNING: unique symbol = Symbol.for('seasonal-atmosphere') as never;
const here = globalThis as { [RUNNING]?: AtmosphereHandle };

/**
 * Starts a scene over the whole page. Give it several scenes and visitors can choose; the first one shows.
 * There is one atmosphere per page: starting again replaces the last one. Outside its dates it changes nothing.
 */
export function start(scenes: Scene | readonly Scene[], options: StartOptions = {}): AtmosphereHandle {
  const nothing = { stop: async () => {} };
  if (typeof document === 'undefined') return nothing; // on a server
  if (!inSeason(options.from, options.to)) return nothing;
  void here[RUNNING]?.stop();
  return run(once<Scene>(Array.isArray(scenes) ? scenes : [scenes]).filter((s) => !isEmpty(s)), options);
}

function load(scenes: readonly Scene[]): Partial<Wanted> {
  const kept: Partial<Wanted> = {};
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (v.scene === null || scenes.some((s) => s.id === v.scene)) kept.scene = v.scene;
    if ([0, 1, 2].includes(v.amount)) kept.amount = v.amount;
  } catch {
    // storage is blocked or damaged: carry on without it
  }
  return kept;
}

function run(scenes: Scene[], { amount = 'medium', controls = true, remember = true }: StartOptions): AtmosphereHandle {
  // Everything that outlives a function call is released through this one controller, or in `remove`.
  const life = new AbortController(), { signal } = life;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let frame = 0, stopping = false;
  let gone!: () => void;
  const removed = new Promise<void>((resolve) => (gone = resolve));

  const host = document.createElement('div');
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  /** Lies over the whole page and scrolls with it, but never makes it longer. */
  const sheet = document.createElement('div');
  // A finger scrolls the page before scripts hear of it, so on touch screens the canvas lies on the page too, and reaches past the screen.
  const glued = matchMedia('(pointer: coarse)').matches, reach = glued ? 2 : 1;

  const later = (f: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.delete(id);
      f();
    }, ms);
    timers.add(id);
    return id;
  };
  function remove() {
    if (signal.aborted) return;
    life.abort();
    cancelAnimationFrame(frame);
    timers.forEach(clearTimeout);
    timers.clear();
    host.remove();
    for (const c of [canvas, ...(host.shadowRoot?.querySelectorAll('canvas') ?? [])]) c.width = c.height = 0; // hands the memory back now, not at some later clean-up
    playing = [];
    art.clear();
    if (here[RUNNING] === atmosphere) delete here[RUNNING];
    gone();
  }
  const atmosphere: AtmosphereHandle = {
    stop({ fade = true } = {}) {
      const visible = playing.length && shown > 0 && !document.hidden;
      if (!fade || !visible) remove();
      else if (!stopping) {
        stopping = true;
        panel?.remove();
        later(remove, FADE_OUT * 1000 + 800); // browsers may pause animation, and then the fade would never end
      }
      return removed;
    },
  };

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // Without the visitor button there is no way to change a remembered choice, so it is not used.
  const memory = remember && controls;
  const kept = memory ? load(scenes) : {};
  let chosen = kept.scene !== undefined;
  // Reduced motion means off, unless the visitor turns it on here themselves.
  const want: Wanted = {
    scene: kept.scene !== undefined ? kept.scene : calm.matches ? null : (scenes[0]?.id ?? null),
    amount: kept.amount ?? Math.max(0, AMOUNTS.indexOf(amount)),
  };
  let now: Wanted = { scene: null, amount: 1 };
  let playing: Part[] = [], current = NONE; // `current` is what is meant to show, once nothing melts any more
  const tints = new Map<Sky, Melt>(); // one, or two while one melts into the other
  const art = new Map<SceneDefinition, unknown>();
  let painting = false, melting = false, preparing = false, turn = 0, clock: ReturnType<typeof setTimeout> | undefined;
  const byClock = scenes.some((s) => 'hours' in s);
  let panel: ReturnType<typeof addControls> | undefined;

  let W = 0, H = 0, scale = 1, page: PageMap;
  let time = 40, shown = 0, last = 0, scroll = 0, tick = 0, gust = 0;
  let readTimer: ReturnType<typeof setTimeout> | undefined, lastRead = 0, asked = 0, tall = 0, pad = 0, shiftX = 0, shiftY = 0;
  let pace = 1 / 60, late = 0, share = 1; // how long frames take, and the share of particles a slow device keeps
  const hand = { x: -999, y: -999, vx: 0, vy: 0, at: 0 };

  /** Makes the sheet as large as the page. Folded up first, or it would hold a page open that has become shorter. */
  function fit() {
    sheet.style.height = '0';
    const r = sheet.getBoundingClientRect();
    tall = document.documentElement.scrollHeight;
    shiftX -= r.left + scrollX;
    shiftY -= r.top + scrollY;
    Object.assign(sheet.style, { left: `${shiftX}px`, top: `${shiftY}px`, width: `${W}px`, height: `${tall}px` });
  }

  function readNow() {
    if (readTimer !== undefined) {
      clearTimeout(readTimer);
      timers.delete(readTimer);
      readTimer = undefined;
    }
    fit();
    page = readPage(reach, tall, glued);
    lastRead = performance.now();
  }
  function read() {
    if (signal.aborted) return;
    if (readTimer !== undefined) {
      clearTimeout(readTimer);
      timers.delete(readTimer);
    } else asked = performance.now();
    readTimer = later(() => {
      readTimer = undefined;
      if (playing.length) readNow();
    }, glued ? 250 : 120); // longer on touch screens, so it does not fall between two swipes
  }

  /** Two scenes together have 70% each of what they have alone, three have 58%, and so on: fuller than one, but never crowded. */
  const goal = (scene: SceneDefinition) => Math.max(1, Math.round(((scene.count(W, H - 2 * pad) * H) / (H - 2 * pad)) * DENSITY[now.amount] * share / Math.sqrt(current.length)));
  function quietAt(p: Particle) {
    const y = p.y + scroll;
    let q = page.quiet(p.x, y);
    if (p.r > 6) { // large particles also check their edges
      const e = p.r * 1.2;
      q = Math.min(q, page.quiet(p.x + e, y), page.quiet(p.x - e, y), page.quiet(p.x, y + e), page.quiet(p.x, y - e));
    }
    const e = p.r > 6 ? p.r * 1.2 : 0, on = p.y - pad;
    for (const b of page.pinned) if (p.x + e > b.x && p.x - e < b.x + b.w && on + e > b.y && on - e < b.y + b.h) q = 0;
    return q;
  }
  const lightAt = (p: Particle, { turns }: SceneDefinition) => smooth(turns[0], turns[1], page.light(p.x, p.y + scroll));
  function look(p: Particle, scene: SceneDefinition) {
    p.wind = wind(p.x, p.y, time);
    p.density = patch(p.x, p.y, time);
    p.light = lightAt(p, scene);
    p.quiet = quietAt(p);
  }
  function fill(part: Part, n = goal(part.scene)) {
    const { scene } = part, rnd = Math.random;
    const particles = part.particles = Array.from({ length: n }, (_, i) => {
      const p = scene.make((i + rnd()) / n, i, rnd) as Particle;
      p.x = rnd() * W;
      p.y = rnd() * H;
      return p;
    });
    // Start well spread out: of a few random places, take the one furthest from the others.
    particles.forEach((p, i) => {
      let best = -1;
      for (let tries = 0; tries < 6; tries++) {
        const x = rnd() * W, y = rnd() * H;
        let near = 1e9;
        for (let j = 0; j < i; j++) near = Math.min(near, (particles[j].x - x) ** 2 + (particles[j].y - y) ** 2);
        near *= 0.35 + patch(x, y, time);
        if (near > best) {
          best = near;
          p.x = x;
          p.y = y;
        }
      }
      p.vx = p.vy = p.push = 0;
      look(p, scene);
      p.alpha = p.quiet;
      p.tone = p.light;
    });
  }

  function size() {
    const w = document.documentElement.clientWidth, h = innerHeight;
    const was = H - 2 * pad;
    if (w === W && Math.abs(h - was) <= 90) return read(); // ignore the small height change of a mobile address bar
    const wide = Math.abs(w - W) > 40 || Math.abs(h - was) > 90, sx = W ? w / W : 1, sy = H ? h / was : 1;
    W = w;
    pad = glued ? Math.round(h * 0.3) : 0;
    H = h + 2 * pad;
    scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * scale;
    canvas.height = H * scale;
    if (glued) canvas.style.height = `${H}px`;
    g!.setTransform(scale, 0, 0, scale, 0, 0);
    g!.imageSmoothingQuality = 'high';
    if (!playing.length) return;
    for (const { particles } of playing) for (const p of particles) {
      p.x *= sx;
      p.y *= sy;
    }
    readNow();
    if (wide) {
      if (melting) melted();
      for (const part of playing) if (goal(part.scene) !== part.particles.length) fill(part);
    }
    draw(0); // resizing empties the canvas, so redraw at once
  }

  function step(dt: number, scrolled: number) {
    time += dt;
    tick++;
    gust *= Math.exp(-dt / 1.6);
    hand.vx *= Math.exp(-dt / 0.12);
    hand.vy *= Math.exp(-dt / 0.12);
    const stir = Math.hypot(hand.vx, hand.vy) > 20, slow = Math.exp(-dt / 0.9);
    const ease = 1 - Math.exp(-dt / 0.4), hush = 1 - Math.exp(-dt / 0.14); // quieten quickly, return slowly
    const every = dt < 1 / 40 ? 3 : 1; // the air changes slowly, so a third of the particles look each frame. After a long frame they all do, or they drift onto words
    const shared = wind(W / 2, H / 2, time);
    for (const { scene, particles } of playing) particles.forEach((p, i) => {
      const turn = (tick + i) % every === 0;
      if (scene.quick) {
        p.wind = shared;
        p.tone = p.light = lightAt(p, scene);
        p.alpha = p.quiet = 1;
        if (turn) p.density = patch(p.x, p.y, time);
      } else if (turn) look(p, scene);
      if (stir) {
        const dx = p.x - hand.x, dy = p.y - hand.y, d2 = dx * dx + dy * dy;
        if (d2 < 25600) {
          const f = (1 - Math.sqrt(d2) / 160) ** 2 * (0.5 + 0.7 * p.z) * dt * 7;
          p.vx += clamp(hand.vx, -900, 900) * f;
          p.vy += clamp(hand.vy, -900, 900) * f;
        }
      }
      p.vx = clamp(p.vx, -420, 420) * slow;
      p.vy = clamp(p.vy, -420, 420) * slow;
      const blow = gust > 0.02 ? gust * 330 * (0.45 + 0.75 * p.z) * (0.75 + 0.25 * Math.sin(p.y / 90 + time * 3)) : 0;
      p.push = Math.abs(p.vx) + Math.abs(p.vy) + blow;
      scene.move(p, dt, p.wind + blow, time, Math.random);
      p.x += p.vx * dt;
      p.y += p.vy * dt - scrolled * (glued ? 1 : 0.12 + 0.5 * p.z); // nearer things move more when the page scrolls. On a glued canvas they would shake
      const m = p.r * 2 + 12;
      if (glued && (p.y < -m || p.y > H + m) && Math.abs(scrolled) > 1) { // back in at the other side, and quiet at once if it lands on words
        const all = H + 2 * m;
        p.y = ((((p.y + m) % all) + all) % all) - m;
        look(p, scene);
        p.alpha = p.quiet;
        p.tone = p.light;
      }
      if (p.x > W + m) p.x -= W + 2 * m;
      else if (p.x < -m) p.x += W + 2 * m;
      if (p.y > H + m) {
        p.y -= H + 2 * m;
        p.x = Math.random() * W;
        p.vx = p.vy = 0;
      } else if (p.y < -m) p.y += H + 2 * m;
      p.tone += (p.light - p.tone) * ease;
      p.alpha += (p.quiet - p.alpha) * (p.quiet < p.alpha ? hush : ease);
    });
  }

  function draw(dt: number) {
    g!.clearRect(0, 0, W, H);
    const arrive = smooth(0, 1, shown);
    if (glued) canvas.style.transform = `translateY(${scroll}px)`;
    const view: View = { sheet, page, scroll, width: W, height: H, pad, scale, arrive, dt };
    for (const [sky, { level }] of tints) sky.draw({ ...view, arrive: arrive * smooth(0, 1, level) });
    playing.forEach(({ scene, art, particles, melt }, i) => {
      const there = arrive * smooth(0, 1, melt.level);
      for (const p of particles) {
        const a = there * p.alpha * mix(scene.thin, 1, p.density);
        if (a > 0.015) scene.draw(g!, p, a, art, view);
      }
      g!.globalAlpha = 1;
      if (playing[i + 1]?.scene !== scene) scene.over?.(g!, art, view);
    });
  }

  /** Below about 27 frames a second, let one particle in five go, down to two fifths of them. */
  function keepUp(real: number) {
    if (real > 0.25) return; // a pause, not a slow frame
    pace = mix(pace, real, 0.05);
    late = pace > 1 / 27 ? late + 1 : 0;
    if (late < 60 || share < 0.5) return;
    late = 0;
    share *= 0.8;
    for (const part of playing) part.particles = part.particles.filter((_, i) => i % 5 !== 2);
  }

  /** Re-reads the page after it grows or shrinks. A ResizeObserver on the whole page would collide with a site's own in Safari. */
  function measure() {
    const height = tall;
    fit();
    if (tall !== height) read();
  }

  const settled = () => !stopping && want.scene === now.scene && want.amount === now.amount;

  /** Paints the artwork that is still missing. */
  async function prepare(coming: readonly SceneDefinition[]) {
    for (const scene of coming) {
      if (art.has(scene)) continue;
      // Painting is split into short slices so the page never stalls.
      let slice = performance.now();
      const picture = await scene.paint(async () => {
        if (signal.aborted) throw signal.reason;
        if (performance.now() - slice > 6) {
          await new Promise<void>((r) => later(r, 0)); // if stopped here, the timer is cancelled and the painting simply never goes on
          slice = performance.now();
        }
      }).catch((error) => {
        if (signal.aborted) return;
        remove(); // leave the page as it was, and let the site's own error reports see why
        throw error;
      });
      if (signal.aborted) return; // stopped while painting
      art.set(scene, picture);
    }
  }

  /** Puts scenes in the air. Whatever already plays and stays keeps moving; the rest melts in or away. */
  function bring(coming: readonly SceneDefinition[]) {
    current = coming;
    for (const { melt } of playing) melt.stays = false;
    for (const melt of tints.values()) melt.stays = false;
    const sky = coming.map((s) => (art.get(s) as { sky?: Sky }).sky).find(Boolean); // two tints would darken the page twice, so all of them use the first one
    const start = () => ({ level: melting ? 0 : 1, stays: true });
    if (sky) tints.set(sky, { ...start(), ...tints.get(sky), stays: true });
    for (const scene of coming) {
      const its = art.get(scene) as { sky?: Sky }, mine = its.sky ? { ...its, sky } : its;
      const old = playing.find((p) => p.scene === scene), n = goal(scene), have = old?.particles.length ?? 0;
      if (old) {
        old.art = mine;
        old.melt.stays = true;
        if (have > n) { // too many now that it is not alone: an even share of them goes
          const goes = (_: Particle, i: number) => Math.floor(((i + 1) * n) / have) === Math.floor((i * n) / have);
          playing.push({ scene, art: mine, particles: old.particles.filter(goes), melt: { level: old.melt.level, stays: false } });
          old.particles = old.particles.filter((p, i) => !goes(p, i));
        }
      }
      if (have < n) {
        const part: Part = { scene, art: mine, particles: [], melt: start() };
        fill(part, n - have);
        playing.push(part);
      }
    }
    // Scenes that wipe the canvas come first, and the parts of one scene stay side by side.
    const place = ({ scene }: Part) => (scene.over ? 0 : 100) + playing.findIndex((p) => p.scene === scene);
    playing = playing.map((p) => [place(p), p] as const).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  }

  /** The change is over: let go of what has left, and join up what belongs together. */
  function melted() {
    melting = false;
    const all = playing.filter((p) => p.melt.stays);
    playing = all.filter((p, i) => all.findIndex((o) => o.scene === p.scene) === i);
    for (const p of playing) {
      p.particles = all.filter((o) => o.scene === p.scene).flatMap((o) => o.particles).sort((a, b) => a.z - b.z);
      p.melt.level = 1;
    }
    for (const [sky, melt] of tints) {
      if (melt.stays) melt.level = 1;
      else {
        sky.hide();
        tints.delete(sky);
      }
    }
    canvas.hidden = !playing.length;
  }

  /** The old scene has faded out: bring in the new one. */
  async function swap() {
    painting = true;
    melting = preparing = false;
    turn++; // a change by the clock that is still being painted is out of date now
    const next = { ...want }, coming = partsNow(scenes.find((s) => s.id === next.scene));
    await prepare(coming);
    if (signal.aborted) return;
    now = next;
    playing = [];
    for (const sky of tints.keys()) sky.hide();
    tints.clear();
    shown = 0;
    painting = false;
    canvas.hidden = !coming.length;
    if (coming.length) {
      size();
      readNow();
    }
    bring(coming);
    resume();
    onTheHour();
  }

  /** Looks at the clock, at least once a minute, since it may be set anew or have slept. When it is time, one scene melts into the next. */
  function onTheHour() {
    if (!byClock || signal.aborted) return;
    clearTimeout(clock);
    timers.delete(clock!);
    label();
    if (document.hidden || stopping) return;
    const d = new Date();
    clock = later(onTheHour, Math.min(60_000, 3_600_000 - (d.getMinutes() * 60 + d.getSeconds()) * 1000 - d.getMilliseconds()));
    if (melting || preparing || painting || !settled()) return;
    const coming = partsNow(scenes.find((s) => s.id === want.scene));
    if (coming.length === current.length && coming.every((s, i) => s === current[i])) return;
    if (!playing.length) return void swap(); // out of an empty hour, a scene arrives as usual
    preparing = true;
    const mine = ++turn;
    void prepare(coming).then(() => {
      if (signal.aborted || mine !== turn) return;
      preparing = false;
      melting = true;
      bring(coming);
    });
  }

  function label() {
    const found = scenes.find((s) => s.id === want.scene), names = partsNow(found).map((s) => s.label).join(' + ');
    panel?.show(want, names || found?.label, scenes.length === 1 && !partsNow(scenes[0]).length);
  }

  function loop(at: number) {
    frame = requestAnimationFrame(loop);
    const real = (at - (last || at)) / 1000, y = scrollY - pad, moved = y - scroll;
    last = at;
    scroll = y;
    // On touch screens, read on well before a swipe gets to the end of what is known.
    if (!page.covers(scrollY, glued ? innerHeight * 0.9 : 0) && performance.now() - lastRead > (glued ? 150 : 250)) readNow();
    shown = clamp(shown + (settled() ? real / FADE_IN : -real / FADE_OUT), 0, 1); // timed by the clock, so slow devices are not left waiting
    if (tick % 30 === 0) measure();
    if (melting) {
      let busy = false;
      const part = Math.min(real, 0.25) / MELT; // a computer that wakes up still shows the whole change
      for (const melt of [...playing.map((p) => p.melt), ...tints.values()]) {
        melt.level = clamp(melt.level + (melt.stays ? part : -part), 0, 1);
        busy ||= melt.level !== Number(melt.stays);
      }
      if (!busy) {
        melted();
        onTheHour();
      }
    }
    const dt = Math.min(real, 0.1);
    step(dt, moved);
    draw(dt);
    keepUp(real);
    if (playing.length && (settled() || shown > 0)) return;
    cancelAnimationFrame(frame);
    frame = 0;
    if (stopping) remove();
    else if (!settled()) void swap();
  }
  function resume() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    scroll = scrollY - pad;
    if (document.hidden && stopping) return remove();
    if (document.hidden || painting) return;
    if (playing.length) frame = requestAnimationFrame(loop);
    else if (!settled()) void swap();
  }

  function set(change: Partial<Wanted>, byVisitor = true) {
    Object.assign(want, change);
    if (byVisitor) {
      chosen = true;
      if (memory) {
        try {
          localStorage.setItem(KEY, JSON.stringify(want));
        } catch {
          // storage is blocked: the choice lasts for this page only
        }
      }
    }
    label();
    if (!frame) resume();
  }

  function puff(x: number, y: number) {
    for (const { particles } of playing) for (const p of particles) {
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1;
      if (d >= 230) continue;
      const f = (1 - d / 230) * 380 * (0.6 + 0.6 * p.z);
      p.vx += (dx / d) * f;
      p.vy += (dy / d) * f - 60 * (1 - d / 230);
    }
  }

  function begin() {
    host.setAttribute(HOST, '');
    host.style.setProperty('display', 'contents', 'important'); // no box of its own, so the site's layout cannot trap or shift it
    const root = host.attachShadow({ mode: 'open' }), css = CANVAS_CSS + (controls ? CONTROL_CSS : '');
    try {
      const sheet = new CSSStyleSheet(); // allowed even where a site's security rules block style tags
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
    } catch {
      root.append(Object.assign(document.createElement('style'), { textContent: css }));
    }
    canvas.setAttribute('aria-hidden', 'true');
    canvas.hidden = true;
    canvas.className = 'air';
    sheet.className = 'sheet';
    root.append(sheet);
    (glued ? sheet : root).append(canvas);
    if (controls) {
      panel = addControls(root, scenes, signal, set, () => (gust = 1));
      label();
    }
    size();
    document.body.append(host);

    const passive = { passive: true, signal };
    addEventListener('resize', size, { signal });
    addEventListener('scroll', read, passive); // once it settles
    addEventListener('pointermove', (e) => {
      const s = (e.timeStamp - hand.at) / 1000;
      if (s > 0 && s < 0.1 && e.pointerType !== 'touch') {
        hand.vx = mix(hand.vx, (e.clientX - hand.x) / s, 0.5);
        hand.vy = mix(hand.vy, (e.clientY + pad - hand.y) / s, 0.5);
      }
      hand.x = e.clientX;
      hand.y = e.clientY + pad;
      hand.at = e.timeStamp;
    }, passive);
    addEventListener('click', (e) => {
      const on = e.target instanceof Element ? e.target : null;
      if (e.detail && !on?.closest(`a,button,input,select,textarea,label,dialog,[${HOST}]`)) puff(e.clientX, e.clientY + pad);
    }, { signal });
    document.addEventListener('load', read, { capture: true, signal }); // pictures that arrive late
    document.addEventListener('visibilitychange', () => {
      resume();
      onTheHour();
    }, { signal });
    void document.fonts?.ready.then(read);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', read, { signal });
    calm.addEventListener('change', () => {
      if (!chosen) set({ scene: calm.matches ? null : (scenes[0]?.id ?? null) }, false);
    }, { signal });

    const themed = new MutationObserver(() => { // a light or dark theme switch, which may itself be animated
      read();
      later(read, 1200);
    });
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    const changed = new MutationObserver(() => { // new content, such as the next page of a single-page site
      if (readTimer === undefined || performance.now() - asked < 600) read(); // a page that never stops changing is still read now and then
    });
    changed.observe(document.documentElement, {
      childList: true, characterData: true, subtree: true,
      attributeFilter: ['class', 'hidden', 'open'], // something opened or closed. Not style, which animations change all the time
    });
    signal.addEventListener('abort', () => {
      changed.disconnect();
      themed.disconnect();
    });
    resume();
    onTheHour();
  }

  here[RUNNING] = atmosphere;
  if (!g || !scenes.length || !host.attachShadow) remove(); // show nothing rather than something broken
  else if (document.body) begin();
  else document.addEventListener('DOMContentLoaded', begin, { once: true, signal });
  return atmosphere;
}
