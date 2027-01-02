import { patch, wind } from './air.js';
import { CONTROL_CSS, type Wanted } from './controls.js';
import { inSeason } from './dates.js';
import { clamp, mix, smooth } from './math.js';
import { CELL, HOST, readPage, type PageMap } from './page.js';
import { once, partsOf, type Day, type Particle, type Scene, type SceneDefinition, type View } from './scene.js';
import type { Sky } from './sky.js';
import { hint, note, onlyKnown, warn } from './tell.js';
import { join, KEY, leave, load, refresh, save, type Member } from './visitor.js';

export type Amount = 'light' | 'medium' | 'heavy';
/**
 * `on`: it shows, or is about to. `off`: a visitor or the site turned it off, or the device asks for less motion.
 * `waiting`: the element that `in` names is not on the page. `out-of-season`: today is outside its dates.
 * `stopped`: it is gone, or it could not start.
 */
export type State = 'on' | 'off' | 'waiting' | 'out-of-season' | 'stopped';
/** What an atmosphere does at the moment. */
export interface Status {
  readonly state: State;
  readonly amount: Amount;
}

export interface StartOptions {
  /** How much is in the air. Default: `medium`. */
  amount?: Amount | undefined;
  /** Show the small visitor button: `true` on the right, `'left'` on the left. If you turn it off, give visitors another way to stop the scene. Default: true. */
  controls?: boolean | 'left' | undefined;
  /** Keep the visitor's choice for their next page or visit, in their own browser. Default: true, or false without the visitor button. */
  remember?: boolean | undefined;
  /** `false` starts it switched off, until `turnOn` or the visitor button. A choice that was kept goes first. Default: true. */
  on?: boolean | undefined;
  /** Hears when something else shows than you asked for, or when that changes later: by the visitor button, for one. */
  onChange?: ((now: Status) => void) | undefined;
  /**
   * First and last day of the year to show anything, as month and day: `from: '12-01', to: '02-29'`.
   * Both days count, on the visitor's own calendar, and the range repeats every year. Checked once, on `start`.
   */
  from?: string | undefined;
  to?: string | undefined;
  /**
   * Keeps the scene inside one element: `in: '#hero'`, or the element itself. Default: the whole page.
   * Each element can have a scene of its own. A selector means the first element that it matches, also when that appears later.
   */
  in?: string | Element | undefined;
}

export interface AtmosphereHandle extends Status {
  /** For a switch of your own. Only call it when the visitor asks for it: it also shows on a device that asks for less motion. */
  turnOn(): void;
  /** Fades out, but can come back with `turnOn`. */
  turnOff(): void;
  /** Another scene or amount, while it runs. One blends into the other. It goes before what the visitor chose earlier. */
  change(to: { scene?: Scene | readonly Scene[] | undefined; amount?: Amount | undefined }): void;
  /**
   * Fades out, then removes everything from the page. Resolves once it is gone.
   * Pass `{ fade: false }` to remove it at once, before `stop` returns.
   */
  stop(options?: { fade?: boolean }): Promise<void>;
}

const CANVAS_CSS = `.sheet{position:absolute;top:0;left:0;overflow:hidden;overflow:clip;pointer-events:none}.sheet *{position:absolute;top:0;left:0;width:100%;height:100%}.air{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40}.sheet .air{position:absolute;inset:0 auto auto 0;height:auto}.sky{z-index:39;overflow:hidden;mix-blend-mode:multiply}.sheet.in{overflow:visible}.place{overflow:hidden;overflow:clip}[hidden]{display:none!important}@media print{*{display:none!important}}`;
const AMOUNTS: readonly Amount[] = ['light', 'medium', 'heavy'];
const OPTIONS = ['amount', 'controls', 'remember', 'on', 'onChange', 'from', 'to', 'in'];
const DENSITY = [0.45, 1, 1.7];
const FADE_IN = 3, FADE_OUT = 0.7, MELT = 6, CHANGE = 1.4; // seconds. A change by the clock is slow: nobody asked for it, so it should not startle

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
const SECTIONS: unique symbol = Symbol.for('seasonal-atmosphere.sections') as never;
const here = globalThis as { [RUNNING]?: AtmosphereHandle; [SECTIONS]?: WeakMap<Element, AtmosphereHandle> };
/** Sections that read the page at the same moment share the result. */
let lately: { at: number; scroll: number; side: number; page: PageMap } | undefined;

/**
 * Starts a scene over the whole page, or inside one element with `in`. Give it several scenes and visitors can choose; the first one shows.
 * There is one atmosphere for the page and one for each element: starting again replaces the last one there. Outside its dates it changes nothing.
 */
export function start(scenes: Scene | readonly Scene[], options: StartOptions = {}): AtmosphereHandle {
  const none = (state: State): AtmosphereHandle => {
    if (typeof document !== 'undefined') queueMicrotask(() => typeof options.onChange === 'function' && options.onChange({ state, amount: options.amount ?? 'medium' }));
    return { state, amount: options.amount ?? 'medium', turnOn() {}, turnOff() {}, change() {}, stop: async () => {} };
  };
  if (typeof document === 'undefined') return none('stopped'); // on a server
  const list = usable(scenes);
  if (!list) return none('stopped');
  options = checked(options);
  const today = inSeason(options.from, options.to);
  if (!today) return none(today === false ? 'out-of-season' : 'stopped');
  const { in: where } = options;
  if (where !== undefined) {
    try {
      if (typeof where === 'string') document.querySelector(where);
      else if (!(where instanceof Element)) throw where;
    } catch {
      warn(`"in" must be a CSS selector such as "#hero", or an element. Got ${typeof where === 'string' ? `"${where}"` : String(where)}, so nothing is shown.`);
      return none('stopped');
    }
  } else void here[RUNNING]?.stop();
  return run(list, options);
}

/** Names mistakes in the options, and leaves out what cannot be used. */
function checked(options: StartOptions) {
  onlyKnown(options, OPTIONS);
  const good: Record<string, unknown> = { ...options };
  const check = (name: string, fits: (value: unknown) => boolean, wanted: string) => {
    if (good[name] === undefined || fits(good[name])) return;
    warn(`"${name}" must be ${wanted}. Got "${String(good[name])}", so it is left out.`);
    delete good[name];
  };
  const yesOrNo = (value: unknown) => typeof value === 'boolean';
  check('controls', (value) => yesOrNo(value) || value === 'left', "true, false or 'left'");
  check('remember', yesOrNo, 'true or false');
  check('on', yesOrNo, 'true or false');
  check('onChange', (value) => typeof value === 'function', 'a function');
  return good as StartOptions;
}

/** The scenes that can be shown, or nothing at all after a mistake. */
function usable(scenes: Scene | readonly Scene[], then = 'Nothing is shown.') {
  const all: readonly unknown[] = Array.isArray(scenes) ? scenes : [scenes];
  if (all.some((s) => typeof s === 'function')) warn('a scene has to be called, as in start(snow()), not start(snow). ' + then);
  else if (!all.length || !all.every((s) => s && typeof (s as Scene).id === 'string')) warn('there is no scene to show. Pass one, as in start(snow()). ' + then);
  else return once<Scene>(all as Scene[]).filter((s) => !isEmpty(s));
  return undefined;
}

function amountOf(amount: Amount) {
  const at = AMOUNTS.indexOf(amount);
  if (at < 0) warn(`"amount" must be 'light', 'medium' or 'heavy'. Got "${amount}", so it is medium.`);
  return at < 0 ? 1 : at;
}

function run(scenes: Scene[], { amount = 'medium', controls = true, remember, in: where, on = true, onChange }: StartOptions): AtmosphereHandle {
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
  // Inside an element it always does, or it would slip out while the page scrolls.
  const local = where !== undefined, glued = local || matchMedia('(pointer: coarse)').matches, reach = glued ? 2 : 1;

  /** Lies over the part of the element that its page lets us see, and cuts off what leaves it. In it, `origin` puts 0 back at the top of the page and the left of the element. */
  const place = document.createElement('div'), origin = document.createElement('div');
  /** The element, in page px. Over the whole page it stays 0. */
  const area = { x: 0, y: 0, w: 0, h: 0 };
  let target: Element | undefined, near = !local, along = 0; // `along` is how far down the element the canvas lies
  /** What the element lies in and is cut off by, such as a box that scrolls by itself. Our layers must end there too, or the page would scroll further. */
  let cutters: { box: Element; across: boolean; down: boolean }[] = [];
  function findCutters() {
    cutters = [];
    if (!target) return;
    const { body, documentElement: root } = document, own = getComputedStyle(root), outer = own.overflowX !== 'visible' || own.overflowY !== 'visible';
    let { position } = getComputedStyle(target);
    for (let box = target.parentElement; box && box !== root && position !== 'fixed'; box = box.parentElement) {
      const s = getComputedStyle(box);
      if (position === 'absolute' && s.position === 'static' && s.transform === 'none') continue; // it is placed by something further out
      position = s.position;
      const across = s.overflowX !== 'visible', down = s.overflowY !== 'visible';
      // the browser hands the overflow of the body to the window, unless the root has its own
      if ((across || down) && !/^(inline|contents)$/.test(s.display) && (box !== body || outer)) cutters.push({ box, across, down });
    }
  }
  let laid: number[] = [];
  /** Lays our layers over the element. Tells whether it has moved or changed its size. */
  function locate() {
    const r = target!.getBoundingClientRect(), x = r.left + scrollX, y = r.top + scrollY, { width: w, height: h } = r;
    let { left, top, right, bottom } = r;
    for (const { box, across, down } of cutters) {
      const b = box.getBoundingClientRect(), l = b.left + box.clientLeft, t = b.top + box.clientTop;
      // a px to spare, since these sizes are rounded
      if (across && l > left + 1) left = l;
      if (across && l + box.clientWidth < right - 1) right = l + box.clientWidth;
      if (down && t > top + 1) top = t;
      if (down && t + box.clientHeight < bottom - 1) bottom = t + box.clientHeight;
    }
    const lies = [x, y, w, h, left + scrollX, top + scrollY, Math.max(0, right - left), Math.max(0, bottom - top)];
    if (lies.every((v, i) => Math.abs(v - laid[i]) < 0.1)) return false;
    const moved = lies.some((v, i) => i < 4 && !(Math.abs(v - laid[i]) <= 1));
    laid = lies;
    Object.assign(area, { x, y, w, h });
    const s = getComputedStyle(target!), round = (corner: string, whole: boolean) => (whole ? corner : '0');
    const l = left === r.left, t = top === r.top, e = right === r.right, b = bottom === r.bottom; // sides that are not cut off
    Object.assign(place.style, {
      left: `${lies[4]}px`, top: `${lies[5]}px`, width: `${lies[6]}px`, height: `${lies[7]}px`,
      borderTopLeftRadius: round(s.borderTopLeftRadius, l && t), borderTopRightRadius: round(s.borderTopRightRadius, e && t),
      borderBottomLeftRadius: round(s.borderBottomLeftRadius, l && b), borderBottomRightRadius: round(s.borderBottomRightRadius, e && b),
    });
    Object.assign(origin.style, { left: `${x - lies[4]}px`, top: `${-lies[5]}px`, width: `${w}px` });
    return moved;
  }
  /** Where the canvas belongs, in page px: around the screen, but never outside the element. */
  const canvasTop = () => (local ? clamp(scrollY - (H - innerHeight) / 2, area.y, area.y + area.h - H) : scrollY - pad);
  function moveCanvas() {
    scroll = canvasTop();
    along = scroll - area.y;
    if (local) pad = scrollY - scroll;
  }
  /** The page as the element sees it: 0 is its own left side, and there is nothing around it. */
  function within(whole: PageMap): PageMap {
    const { y, h } = area, x = area.x - scrollX, top = Math.max(whole.top, y); // it was read from the left of the screen
    // a grid square on the border also holds some of what lies outside
    const inX = (a: number) => x + clamp(a, CELL, W - CELL), inY = (b: number) => clamp(b, y + CELL, y + h - CELL);
    return {
      width: W,
      height: Math.max(1, Math.min(whole.top + whole.height, y + h) - top),
      top,
      pictures: whole.pictures.map(([left, ...rest]) => [left - x, ...rest] as const),
      pinned: whole.pinned.map((p) => ({ ...p, x: p.x - x })),
      colour: (a, b) => whole.colour(inX(a), inY(b)),
      light: (a, b) => whole.light(inX(a), inY(b)),
      quiet: (a, b) => whole.quiet(inX(a), inY(b)),
      covers: whole.covers,
    };
  }
  const watch = local && 'IntersectionObserver' in globalThis ? new IntersectionObserver((seen) => {
    near = seen[seen.length - 1].isIntersecting;
    place.hidden = !near;
    if (!near || frame) return;
    if (!settled()) shown = 0; // what was turned off while nobody saw it is gone already
    resume();
  }, { rootMargin: '25%' }) : undefined;
  const sections = () => (here[SECTIONS] ??= new WeakMap());
  /** Finds the element, or another one like it after a single-page site has changed page. Until then the scene rests. */
  function seek() {
    if (!local || stopping || target?.isConnected) return; // one that fades out must not take the place of what comes next
    const found = typeof where !== 'string' ? (where!.isConnected ? where : undefined) : (document.querySelector(where) ?? undefined);
    if (found === target) return;
    if (target) {
      watch!.unobserve(target);
      if (sections().get(target) === atmosphere) sections().delete(target);
    }
    target = found;
    laid = [];
    near = false;
    place.hidden = true;
    findCutters();
    if (target) {
      void sections().get(target)?.stop();
      sections().set(target, atmosphere);
      watch!.observe(target);
    }
    label();
  }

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
    watch?.disconnect();
    if (member) leave(member);
    lately = undefined;
    host.remove();
    for (const c of [canvas, ...(host.shadowRoot?.querySelectorAll('canvas') ?? [])]) c.width = c.height = 0; // hands the memory back now, not at some later clean-up
    playing = [];
    art.clear();
    if (here[RUNNING] === atmosphere) delete here[RUNNING];
    if (target && sections().get(target) === atmosphere) sections().delete(target);
    tell();
    gone();
  }
  const status = (): State => (signal.aborted || stopping ? 'stopped' : want.scene === null ? 'off' : local && begun && !target ? 'waiting' : 'on');
  let told: Status = { state: on ? 'on' : 'off', amount }, telling = false;
  /** Lets the site know, once things have come to rest. */
  function tell() {
    if (!onChange || telling) return;
    telling = true;
    queueMicrotask(() => {
      telling = false;
      const { state, amount } = atmosphere;
      if (state !== told.state || amount !== told.amount) onChange(told = { state, amount });
    });
  }
  const atmosphere: AtmosphereHandle = {
    get state() { return status(); },
    get amount() { return AMOUNTS[want.amount]; },
    turnOn: () => turn(true),
    turnOff: () => turn(false),
    change(to = {}) {
      if (signal.aborted || stopping) return;
      onlyKnown(to, ['scene', 'amount']);
      const { scene, amount } = to, list = scene && usable(scene, 'The scene stays as it is.');
      if (list?.length && (list.length !== scenes.length || list.some((s, i) => s !== scenes[i]))) {
        scenes = list;
        usual = list[0].id;
        if (want.scene !== null) want.scene = usual;
        byClock = scenes.some((s) => 'hours' in s);
      }
      set(amount === undefined ? {} : { amount: amountOf(amount) }, false);
      if (begun) onTheHour();
    },
    stop({ fade = true } = {}) {
      const visible = near && playing.length && shown > 0 && !document.hidden;
      if (!fade || !visible) remove();
      else if (!stopping) {
        stopping = true;
        tell();
        if (member) leave(member);
        later(remove, FADE_OUT * 1000 + 800); // browsers may pause animation, and then the fade would never end
      }
      return removed;
    },
  };

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // Without the visitor button a choice is only kept if the site says so: it needs a switch of its own to change it.
  const memory = remember ?? controls !== false;
  const kept = memory ? load(scenes) : {};
  // Reduced motion means off, unless the visitor turns it on while their device asks for that. Choosing a scene or an amount at another time is not enough.
  let insists = !!kept.asked, refused = kept.scene === null || (!on && !kept.scene), begun = false;
  const want: Wanted = {
    scene: kept.scene === null || (calm.matches && !insists) ? null : kept.scene ?? (on ? scenes[0]?.id ?? null : null),
    amount: kept.amount ?? amountOf(amount),
  };
  let now: Wanted = { scene: null, amount: 1 }, from = scenes; // what shows, and the list that it is from
  let playing: Part[] = [], current = NONE; // `current` is what is meant to show, once nothing melts any more
  const tints = new Map<Sky, Melt>(); // one, or two while one melts into the other
  const art = new Map<SceneDefinition, unknown>();
  let painting = false, melting = false, preparing = false, blending = false, turns = 0, meltTime = MELT, clock: ReturnType<typeof setTimeout> | undefined;
  let byClock = scenes.some((s) => 'hours' in s);
  let member: Member | undefined, usual = want.scene ?? kept.scene ?? scenes[0]?.id ?? '';

  let W = 0, H = 0, scale = 1, page: PageMap;
  let time = 40, shown = 0, last = 0, scroll = 0, tick = 0, gust = 0;
  let readTimer: ReturnType<typeof setTimeout> | undefined, lastRead = 0, asked = 0, tall = 0, pad = 0, shiftX = 0, shiftY = 0;
  let pace = 1 / 60, late = 0, share = 1; // how long frames take, and the share of particles a slow device keeps
  let cost = 0, heavy = 0, calmly = false, beat = 0; // how long our own part of a frame takes, and whether to draw only 30 times a second
  const hand = { x: -999, y: -999, vx: 0, vy: 0, at: 0 };

  /** Makes the sheet as large as the page. Folded up first, or it would hold a page open that has become shorter. */
  function fit() {
    sheet.style.height = '0';
    const r = sheet.getBoundingClientRect();
    tall = document.documentElement.scrollHeight;
    shiftX -= r.left + scrollX;
    shiftY -= r.top + scrollY;
    Object.assign(sheet.style, { left: `${shiftX}px`, top: `${shiftY}px`, width: `${local ? document.documentElement.clientWidth : W}px`, height: local ? '0' : `${tall}px` }); // with no height it can never hold the page open
  }

  function readNow() {
    if (readTimer !== undefined) {
      clearTimeout(readTimer);
      timers.delete(readTimer);
      readTimer = undefined;
    }
    fit();
    if (local) {
      findCutters();
      locate();
      if (!lately || performance.now() - lately.at > 60 || lately.scroll !== scrollY || lately.side !== scrollX) lately = { page: readPage(reach, tall, glued), at: performance.now(), scroll: scrollY, side: scrollX };
      page = within(lately.page);
    } else page = readPage(reach, tall, glued);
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
      if (!playing.length || !near) return;
      readNow();
      balance();
    }, glued ? 250 : 120); // longer on touch screens, so it does not fall between two swipes
  }

  /** Two scenes together have 70% each of what they have alone, three have 58%, and so on: fuller than one, but never crowded. */
  const goal = (scene: SceneDefinition) => Math.max(local ? 3 : 1, Math.round(usually(scene) * DENSITY[now.amount] * share / Math.sqrt(current.length)));
  function usually(scene: SceneDefinition) {
    if (!local) return (scene.count(W, H - 2 * pad) * H) / (H - 2 * pad);
    // A small place gets more for its size than the whole screen has, or a card would look empty.
    const w = document.documentElement.clientWidth, part = (W * H) / (w * innerHeight);
    return scene.count(w, innerHeight) * (part < 1 ? part ** 0.72 : part);
  }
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
    p.wind = wind(p.x + area.x, p.y, time);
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

  /** Brings the number of particles in line with an element that has grown or shrunk bit by bit. */
  function balance() {
    if (!local || melting) return;
    for (const part of playing) {
      const n = goal(part.scene), have = part.particles.length;
      if (have > n * 1.25) part.particles = part.particles.filter((_, i) => Math.floor(((i + 1) * n) / have) !== Math.floor((i * n) / have));
      else if (have < n * 0.8) {
        const more = { ...part };
        fill(more, n - have);
        for (const p of more.particles) p.alpha = 0; // they appear gently
        part.particles = [...part.particles, ...more.particles].sort((a, b) => a.z - b.z);
      }
    }
  }

  /** Fits the canvas to the element: all of it, or a good stretch around the screen. Tells whether anything changed. */
  function sizeInside() {
    const w = Math.max(1, Math.round(area.w)), h = Math.max(1, Math.ceil(Math.min(area.h, innerHeight * 1.6)));
    if (w === W && (h === H || (h < area.h && H < area.h && Math.abs(h - H) < 150))) return false; // ignore the small height change of a mobile address bar
    const wide = Math.abs(w - W) > 40 || Math.abs(h - H) > 40, was = [W, H];
    W = w;
    H = h;
    renew(wide, w / (was[0] || w), h / (was[1] || h));
    return true;
  }

  function size() {
    if (local) {
      if (!target || !near) return;
      locate();
      sizeInside();
      read(); // also after a new size: that may have used a reading from a moment before
      return;
    }
    const w = document.documentElement.clientWidth, h = innerHeight;
    const was = H - 2 * pad;
    if (w === W && Math.abs(h - was) <= 90) return read(); // ignore the small height change of a mobile address bar
    const wide = Math.abs(w - W) > 40 || Math.abs(h - was) > 90, sx = W ? w / W : 1, sy = H ? h / was : 1;
    W = w;
    pad = glued ? Math.round(h * 0.3) : 0;
    H = h + 2 * pad;
    renew(wide, sx, sy);
  }
  /** Makes the canvas anew, `sx` and `sy` times as large. */
  function renew(wide: boolean, sx: number, sy: number) {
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
    if (local) moveCanvas();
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
    const every = dt < 1 / 40 ? 3 : dt < 1 / 25 ? 2 : 1; // the air changes slowly, so only some of the particles look each frame. After a long frame they all do, or they drift onto words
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

  /** What falls comes and goes gently at the top and bottom of its element. */
  function soften() {
    const depth = Math.min(72, area.h * 0.18), top = area.y - scroll;
    g!.setTransform(scale, 0, 0, scale, 0, 0);
    g!.globalCompositeOperation = 'destination-out';
    for (const [edge, end] of [[top, top + depth], [top + area.h, top + area.h - depth]]) {
      const y = Math.min(edge, end);
      if (y > H || y + depth < 0) continue;
      const fade = g!.createLinearGradient(0, edge, 0, end);
      fade.addColorStop(0, '#000');
      fade.addColorStop(0.5, '#0007');
      fade.addColorStop(1, '#0000');
      g!.fillStyle = fade;
      g!.fillRect(0, y, W, depth);
    }
    g!.globalCompositeOperation = 'source-over';
  }

  /** Whether the element has anything light to tint. A tint over nothing would still cost time. */
  let paper: { page: PageMap; light: boolean } | undefined;
  function hasPaper() {
    if (!local) return true;
    if (paper?.page !== page) {
      paper = { page, light: false };
      for (let y = page.top; y < page.top + page.height && !paper.light; y += CELL) for (let x = 0; x < W; x += CELL) if (page.light(x, y) > 0.74) paper.light = true;
    }
    return paper.light;
  }

  function draw(dt: number) {
    g!.clearRect(0, 0, W, H);
    const arrive = smooth(0, 1, shown);
    if (glued) canvas.style.transform = `translateY(${scroll}px)`;
    const view: View = { sheet: local ? origin : sheet, page, scroll, width: W, height: H, pad, scale, arrive, dt };
    const past = Math.round(innerHeight * 0.3); // the tint goes by the screen, wherever the canvas is
    const screen = local ? { ...view, scroll: scrollY - past, height: innerHeight + 2 * past, pad: past } : view;
    for (const [sky, { level }] of tints) {
      if (hasPaper()) sky.draw({ ...screen, arrive: arrive * smooth(0, 1, level) });
      else sky.hide();
    }
    playing.forEach(({ scene, art, particles, melt }, i) => {
      const there = arrive * smooth(0, 1, melt.level);
      g!.setTransform(scale, 0, 0, scale, 0, 0);
      g!.imageSmoothingQuality = scene.ready ? 'low' : 'high';
      for (const p of particles) {
        const a = there * p.alpha * mix(scene.thin, 1, p.density);
        if (a > 0.015) scene.draw(g!, p, a, art, view);
      }
      g!.globalAlpha = 1;
      g!.setTransform(scale, 0, 0, scale, 0, 0);
      if (playing[i + 1]?.scene !== scene) scene.over?.(g!, art, view);
    });
    if (local) soften();
  }

  /**
   * Leaves a slow device time for the page itself. When we need long for each frame, or frames come late, draw 30 times a second:
   * things fall just as fast. Below about 27, also let one particle in five go, down to two fifths of them.
   */
  function keepUp(real: number) {
    if (real > 0.25) return; // a pause, not a slow frame
    pace = mix(pace, real, 0.05);
    const slow = calmly ? cost > 0.0025 : cost > 0.004 || pace > 1 / 45;
    heavy = slow === calmly ? 0 : heavy + 1;
    if (heavy > (calmly ? 1200 : 90)) { // it may only have been the page that was busy, so try again after a while
      calmly = !calmly;
      heavy = 0;
    }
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

  const settled = () => !stopping && want.scene === now.scene && want.amount === now.amount && from === scenes;
  /** Whether what shows can turn into what is wanted, without an empty moment in between. */
  const blends = () => !stopping && want.scene !== null && now.scene !== null && playing.length > 0 && shown > 0;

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
    melting = preparing = blending = false;
    turns++; // a change by the clock that is still being painted is out of date now
    const next = { ...want }, list = scenes, coming = partsNow(list.find((s) => s.id === next.scene));
    await prepare(coming);
    if (signal.aborted) return;
    now = next;
    from = list;
    playing = [];
    for (const sky of tints.keys()) sky.hide();
    tints.clear();
    shown = 0;
    painting = false;
    canvas.hidden = !coming.length;
    if (coming.length) {
      if (local) {
        if (!target) { // it went away meanwhile, so begin again when it returns
          now = { scene: null, amount: 1 };
          return;
        }
        locate();
        sizeInside();
        moveCanvas();
      } else size();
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
    const mine = ++turns;
    void prepare(coming).then(() => {
      if (signal.aborted || mine !== turns) return;
      preparing = false;
      melting = true;
      meltTime = MELT;
      bring(coming);
    });
  }

  /** Turns what shows into what is wanted. A change that is still going on is hurried along first. */
  function blend() {
    meltTime = CHANGE;
    if (melting || blending) return;
    blending = true;
    const mine = ++turns, next = { ...want }, list = scenes, coming = partsNow(list.find((s) => s.id === next.scene));
    void prepare(coming).then(() => {
      if (signal.aborted || mine !== turns) return;
      preparing = blending = false;
      if (!blends()) return;
      now = next;
      from = list;
      melting = true;
      bring(coming);
      onTheHour();
    });
  }

  function label() {
    if (member) refresh();
    tell();
  }

  function loop(at: number) {
    frame = requestAnimationFrame(loop);
    if (beat) keepUp((at - beat) / 1000);
    beat = at;
    if (calmly && last && at - last < 28) return;
    const began = performance.now(), real = (at - (last || at)) / 1000, before = local ? along : scroll;
    last = at;
    if (local) {
      const unseen = !target || area.y > scrollY + innerHeight || area.y + area.h < scrollY;
      if (!near || !target || (unseen && (stopping || !settled()))) { // nobody can see it: rest, or do at once what would fade
        cancelAnimationFrame(frame);
        frame = 0;
        if (stopping) remove();
        else if (near && target) {
          shown = 0;
          void swap();
        }
        return;
      }
      if (locate()) read();
      if (unseen) return;
      if (sizeInside()) read();
    }
    moveCanvas();
    const moved = (local ? along : scroll) - before;
    // On touch screens, read on well before a swipe gets to the end of what is known.
    if (!page.covers(scrollY, glued ? innerHeight * 0.9 : 0) && performance.now() - lastRead > (glued ? 150 : 250)) readNow();
    const same = settled(), turning = !same && blends();
    if (turning) blend();
    shown = clamp(shown + (same || turning ? real / FADE_IN : -real / FADE_OUT), 0, 1); // timed by the clock, so slow devices are not left waiting
    if (tick % 30 === 0) measure();
    if (melting) {
      let busy = false;
      const part = Math.min(real, 0.25) / meltTime; // a computer that wakes up still shows the whole change
      for (const melt of [...playing.map((p) => p.melt), ...tints.values()]) {
        melt.level = clamp(melt.level + (melt.stays ? part : -part), 0, 1);
        busy ||= melt.level !== Number(melt.stays);
      }
      if (!busy) {
        melted();
        balance();
        onTheHour();
      }
    }
    const dt = Math.min(real, 0.1);
    step(dt, moved);
    draw(dt);
    cost = mix(cost, (performance.now() - began) / 1000, 0.05);
    if (playing.length && (settled() || shown > 0)) return;
    cancelAnimationFrame(frame);
    frame = 0;
    if (stopping) remove();
    else if (!settled()) void swap();
  }
  function resume() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = beat = 0;
    if (local && target) locate();
    moveCanvas();
    if ((document.hidden || !near) && stopping) return remove();
    if (!near) return;
    if (document.hidden || painting) return;
    if (playing.length) frame = requestAnimationFrame(loop);
    else if (!settled()) void swap();
  }

  function set(change: Partial<Wanted>, byVisitor = true) {
    Object.assign(want, change);
    usual = want.scene ?? usual;
    if (byVisitor && change.scene !== undefined) {
      refused = change.scene === null;
      insists = !refused && (insists || calm.matches);
    }
    label();
    if (!frame && begun) resume();
  }
  /** The visitor used a switch of the site itself. */
  function turn(on: boolean) {
    if (signal.aborted || stopping) return;
    if (on === (want.scene !== null)) {
      refused = !on;
      insists = on && (insists || calm.matches);
      return;
    }
    set({ scene: on ? usual : null });
    if (memory) save({ scene: on ? (scenes.length > 1 ? usual : true) : null, amount: want.amount, asked: insists });
  }
  /** Takes over what the visitor chose in another tab, or on a page that they came back from. */
  function follow() {
    const { scene, amount = want.amount, asked = false } = load(scenes, usual);
    if (scene !== undefined) {
      refused = scene === null;
      insists = asked;
    }
    const next = scene === undefined ? want.scene : calm.matches && !insists ? null : scene;
    if (next !== want.scene || amount !== want.amount) set({ scene: next, amount }, false);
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
    if (local) {
      sheet.classList.add('in');
      place.className = 'place';
      place.hidden = true;
      place.append(origin);
      sheet.append(place);
    }
    (local ? origin : glued ? sheet : root).append(canvas);
    const showing = () => scenes.find((s) => s.id === want.scene);
    if (controls) join(member = {
      root, memory, want, set, asked: () => insists,
      left: controls === 'left',
      get scenes() { return scenes; },
      gust: () => (gust = 1),
      usual: () => usual,
      name: () => partsNow(showing()).map((s) => s.label).join(' + ') || showing()?.label,
      away: () => (local && !target) || (scenes.length === 1 && !partsNow(scenes[0]).length),
    });
    begun = true;
    seek();
    if (local && !target) {
      note(`nothing on the page matches "in" yet (${typeof where === 'string' ? where : 'an element'}). The scene waits for it.`);
      tell();
    }
    size();
    document.body.append(host);

    const side = () => (local ? area.x - scrollX : 0); // where our left side is on the screen
    const passive = { passive: true, signal };
    addEventListener('resize', size, { signal });
    addEventListener('scroll', read, passive); // once it settles
    addEventListener('pointermove', (e) => {
      const s = (e.timeStamp - hand.at) / 1000;
      if (s > 0 && s < 0.1 && e.pointerType !== 'touch') {
        hand.vx = mix(hand.vx, (e.clientX - side() - hand.x) / s, 0.5);
        hand.vy = mix(hand.vy, (e.clientY + pad - hand.y) / s, 0.5);
      }
      hand.x = e.clientX - side();
      hand.y = e.clientY + pad;
      hand.at = e.timeStamp;
    }, passive);
    addEventListener('click', (e) => {
      const on = e.target instanceof Element ? e.target : null;
      if (e.detail && !on?.closest(`a,button,input,select,textarea,label,dialog,[${HOST}]`)) puff(e.clientX - side(), e.clientY + pad);
    }, { signal });
    document.addEventListener('load', read, { capture: true, signal }); // pictures that arrive late
    document.addEventListener('visibilitychange', () => {
      resume();
      onTheHour();
    }, { signal });
    void document.fonts?.ready.then(read);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', read, { signal });
    calm.addEventListener('change', () => {
      if (!insists && !refused) set({ scene: calm.matches ? null : usual || null }, false);
    }, { signal });
    if (memory) {
      addEventListener('storage', (e) => { if (e.key === KEY) follow(); }, { signal });
      addEventListener('pageshow', (e) => { if (e.persisted) follow(); }, { signal }); // the Back button may bring a page back as it was left
    }

    const themed = new MutationObserver(() => { // a light or dark theme switch, which may itself be animated
      read();
      later(read, 1200);
    });
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    const changed = new MutationObserver(() => { // new content, such as the next page of a single-page site
      seek();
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

  if (!local) here[RUNNING] = atmosphere;
  if (!controls && want.scene === null && on && calm.matches) hint('this device asks for less motion, so nothing is shown. Call turnOn() when the visitor asks for it with your own switch.');
  tell();
  if (!g || !scenes.length || !host.attachShadow || (local && !watch)) remove(); // show nothing rather than something broken
  else if (document.body) begin();
  else document.addEventListener('DOMContentLoaded', begin, { once: true, signal });
  return atmosphere;
}
