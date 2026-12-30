import { expect, test as base, type Page } from '@playwright/test';

import type { AtmosphereHandle, start as Start } from '../src/index.js';
import type { dandelion as Dandelion } from '../src/dandelion.js';
import type { fireflies as Fireflies } from '../src/fireflies.js';
import type { leaves as Leaves } from '../src/leaves.js';
import type { petals as Petals } from '../src/petals.js';
import type { rain as Rain } from '../src/rain.js';
import type { snow as Snow } from '../src/snow.js';
import type { together as Together } from '../src/together.js';
import type { byHour as ByHour } from '../src/by-hour.js';

declare global {
  interface Window {
    start: typeof Start;
    dandelion: typeof Dandelion;
    fireflies: typeof Fireflies;
    leaves: typeof Leaves;
    petals: typeof Petals;
    rain: typeof Rain;
    snow: typeof Snow;
    together: typeof Together;
    byHour: typeof ByHour;
    weather: AtmosphereHandle;
    /** Everything still able to run or hold on to the page. */
    left(): string[];
  }
}

/** Runs before any page script: records listeners, timers, frames and observers until they are released. */
function watch() {
  const live = new Set<{ name: string }>();
  const ours = () => new Error().stack!.includes('/dist/'); // the test tool adds listeners of its own
  const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
  const listeners: { entry: { name: string }; target: EventTarget; type: string; f: unknown }[] = [];
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, f: any, options?: any) {
    const target = this ?? window;
    if (ours() && (target instanceof Window || target instanceof Document || target instanceof MediaQueryList || target === document.documentElement)) {
      const entry = { name: `listener ${type}` };
      if (!options?.signal?.aborted) live.add(entry);
      listeners.push({ entry, target, type, f });
      if (options?.signal) add.call(options.signal, 'abort', () => live.delete(entry));
    }
    return add.call(target, type, f, options);
  };
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, f: any, options?: any) {
    for (const l of listeners) if (l.target === (this ?? window) && l.type === type && l.f === f) live.delete(l.entry);
    return remove.call(this ?? window, type, f, options);
  };
  const pending = (startName: 'setTimeout' | 'requestAnimationFrame', stopName: 'clearTimeout' | 'cancelAnimationFrame') => {
    const begin = window[startName].bind(window) as any, end = window[stopName].bind(window) as any, ids = new Map<number, { name: string }>();
    (window as any)[startName] = (f: (...a: any[]) => void, ...rest: any[]) => {
      const entry = { name: startName };
      const id = begin((...a: any[]) => { live.delete(entry); f(...a); }, ...rest);
      ids.set(id, entry);
      if (ours()) live.add(entry);
      return id;
    };
    (window as any)[stopName] = (id: number) => { live.delete(ids.get(id)!); end(id); };
  };
  pending('setTimeout', 'clearTimeout');
  pending('requestAnimationFrame', 'cancelAnimationFrame');
  for (const name of ['ResizeObserver', 'MutationObserver', 'IntersectionObserver'] as const) {
    const Real = window[name] as any;
    (window as any)[name] = class extends Real {
      entry = { name };
      observe(...a: any[]) { if (ours()) live.add(this.entry); return super.observe(...a); }
      disconnect() { live.delete(this.entry); return super.disconnect(); }
    };
  }
  window.left = () => [...live].map((l) => l.name).sort();
}

export const test = base.extend<{ errors: string[] }>({
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
    expect(errors).toEqual([]);
  }, { auto: true }],
  page: async ({ page }, use) => {
    await page.addInitScript(watch);
    await load(page);
    await use(page);
  },
});

export async function load(page: Page, url = '/test/page.html') {
  await page.goto(url);
  await page.waitForFunction(() => 'leaves' in window);
}
export const begin = (page: Page, options = {}) => page.evaluate((o) => { window.weather = window.start(window.leaves(), o); }, options);
export const hosts = (page: Page) => page.locator('[data-seasonal-atmosphere]');
/** Painted pixels on the whole canvas, and over the words the strongest one (0 to 255) and the average opacity (%). -1 without a canvas. */
export const ink = (page: Page) => page.evaluate(() => {
  const c = document.querySelector('[data-seasonal-atmosphere]')?.shadowRoot!.querySelector<HTMLCanvasElement>('.air');
  if (!c || c.hidden) return { all: -1, words: -1, average: -1 };
  const g = c.getContext('2d')!, at = c.getBoundingClientRect(), d = c.width / at.width, range = document.createRange();
  range.selectNodeContents(document.getElementById('words')!);
  const count = (data: Uint8ClampedArray) => { let n = 0, top = 0, sum = 0; for (let i = 3; i < data.length; i += 4) { if (data[i] > 40) n++; top = Math.max(top, data[i]); sum += data[i]; } return { n, top, sum, size: data.length / 4 }; };
  let words = 0, sum = 0, size = 0;
  for (const r of range.getClientRects()) {
    const c = count(g.getImageData((r.left - at.left) * d, (r.top - at.top) * d, r.width * d, r.height * d).data);
    words = Math.max(words, c.top);
    sum += c.sum;
    size += c.size;
  }
  return { all: count(g.getImageData(0, 0, c.width, c.height).data).n, words, average: sum / size / 2.55 };
});
export const showing = (page: Page) => expect.poll(async () => (await ink(page)).all, { timeout: 15_000 }).toBeGreaterThan(300);
export const html = (page: Page) => page.evaluate(() => document.documentElement.outerHTML);
export const nothingLeft = async (page: Page) => {
  await expect(hosts(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.left())).toEqual([]);
};
/** The first day of a month, at noon. Playwright's own clock would also replace the timers we count. */
export const setMonth = (page: Page, month: number) => page.evaluate((m) => {
  const Real = Date;
  window.Date = class extends Real { constructor() { super(2027, m - 1, 1, 12); } } as DateConstructor;
}, month);
/** The least that is drawn in any frame during this time. */
export const least = (page: Page, ms: number) => page.evaluate(async (ms) => {
  const end = performance.now() + ms;
  let least = Infinity;
  while (performance.now() < end) {
    await new Promise(requestAnimationFrame);
    const c = document.querySelector('[data-seasonal-atmosphere]')?.shadowRoot!.querySelector<HTMLCanvasElement>('canvas.air:not(.sky)');
    if (!c || c.hidden || !c.width) return 0;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 8) n++;
    least = Math.min(least, n);
    await new Promise((r) => setTimeout(r, 60));
  }
  return least;
}, ms);
