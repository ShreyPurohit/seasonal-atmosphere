import { expect, type Page } from '@playwright/test';
import type { AtmosphereProps } from '../src/react.js';
import { hosts, html, ink, load, nothingLeft, setMonth, showing, test } from './helpers.js';

/** A dark section with the words, a plain one, a light card with round corners, and a tall one far below. */
async function sections(page: Page) {
  await page.evaluate(() => {
    const words = document.getElementById('words')!;
    words.style.margin = '120px 0 0 60px';
    const add = (id: string, css: string, ...inside: Node[]) => {
      const e = document.createElement('section');
      e.id = id;
      e.style.cssText = css;
      e.append(...inside);
      document.body.insertBefore(e, document.querySelector('script[type=module]'));
    };
    document.body.style.minHeight = '0';
    add('dark', 'height:400px;background:#12283a;color:#fff;overflow:hidden', words);
    add('plain', 'height:60px');
    add('card', 'height:220px;width:420px;margin-left:80px;background:#f4f1ea;border-radius:30px');
    add('gap', 'height:2400px');
    add('tall', 'height:3000px;background:#1b2440');
  });
}
type Name = 'leaves' | 'snow' | 'petals' | 'rain' | 'fireflies';
const put = (page: Page, name: Name, where: string, options = {}) => page.evaluate(([n, w, o]) => {
  const weather = window.start(window[n](), { in: w, amount: 'heavy', ...o });
  window.weather ??= weather;
  (window as any).all = [...((window as any).all ?? []), weather];
}, [name, where, options] as const);
const stopAll = (page: Page) => page.evaluate(() => Promise.all((window as any).all.map((w: { stop(): Promise<void> }) => w.stop())));
/** For each scene: the element it lies on, how many px it is off, and whether it is drawing. */
const places = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-seasonal-atmosphere]')].map((h) => {
  const place = h.shadowRoot!.querySelector<HTMLElement>('.place')!, air = place.querySelector<HTMLCanvasElement>('.air')!, r = place.getBoundingClientRect();
  const off = (e: Element) => { const q = e.getBoundingClientRect(); return Math.max(Math.abs(q.top - r.top), Math.abs(q.left - r.left), Math.abs(q.width - r.width), Math.abs(q.height - r.height)); };
  const on = [...document.querySelectorAll('section')].sort((a, b) => off(a) - off(b))[0];
  return { on: on.id, off: Math.round(off(on)), resting: place.hidden, drawing: !place.hidden && !air.hidden };
}));
const drawing = (page: Page, ...ids: string[]) => expect.poll(async () => (await places(page)).filter((p) => p.drawing).map((p) => p.on).sort(), { timeout: 15_000 }).toEqual([...ids].sort());
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a scene stays inside its element, and leaves nothing behind', async ({ page }) => {
  await sections(page);
  const before = await html(page), size = page.viewportSize()!;
  // everything beside and between the sections, away from the button
  const around = async () => [
    await page.screenshot({ clip: { x: 0, y: 400, width: size.width - 260, height: 60 } }),
    await page.screenshot({ clip: { x: 0, y: 460, width: 80, height: 220 } }),
    await page.screenshot({ clip: { x: 500, y: 460, width: 400, height: 220 } }),
    await page.screenshot({ clip: { x: 80, y: 460, width: 6, height: 6 } }), // cut off by the round corner
  ].map((b) => b.toString('base64'));
  const clean = await around();
  await put(page, 'snow', '#dark');
  await put(page, 'snow', '#card');
  await showing(page);
  await drawing(page, 'dark', 'card');
  await page.waitForTimeout(3200);
  expect(await around()).toEqual(clean);
  expect((await places(page)).map((p) => p.off)).toEqual([0, 0]);
  expect((await ink(page)).words).toBeLessThan(90); // snow is fine there, but faint
  await stopAll(page);
  await nothingLeft(page);
  expect(await html(page)).toBe(before);
});

test('only light sections are tinted', async ({ page }) => {
  await sections(page);
  await put(page, 'snow', '#dark');
  await put(page, 'snow', '#card');
  await drawing(page, 'dark', 'card');
  const tinted = () => page.evaluate(() => [...document.querySelectorAll('[data-seasonal-atmosphere]')].map((h) => !!h.shadowRoot!.querySelector('.sky:not([hidden])')));
  await expect.poll(tinted).toEqual([false, true]);
});

test('rests while its element is far away, and wakes when it comes near', async ({ page }) => {
  await sections(page);
  await put(page, 'petals', '#tall');
  await page.waitForTimeout(500);
  expect(await places(page)).toEqual([expect.objectContaining({ resting: true, drawing: false })]);
  expect((await page.evaluate(() => window.left())).filter((n) => n === 'requestAnimationFrame')).toEqual([]);
  await page.evaluate(() => document.getElementById('tall')!.scrollIntoView({ behavior: 'instant' }));
  await drawing(page, 'tall');
  expect((await places(page))[0].off).toBe(0);
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(async () => (await places(page))[0].resting).toBe(true);
  await expect.poll(() => page.evaluate(() => window.left().filter((n) => n === 'requestAnimationFrame'))).toEqual([]);
  await stopAll(page); // nobody can see it, so it does not fade
  await nothingLeft(page);
});

test('fills the screen all the way through a tall element, and moves with it before any script runs', async ({ page }) => {
  await sections(page);
  await put(page, 'snow', '#tall');
  await page.evaluate(() => document.getElementById('tall')!.scrollIntoView({ behavior: 'instant' }));
  await drawing(page, 'tall');
  const gaps = await page.evaluate(async () => {
    const root = document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!, air = root.querySelector('.air')!, tall = document.getElementById('tall')!;
    let gap = 0;
    for (let i = 0; i < 40; i++) {
      const before = air.getBoundingClientRect().top;
      scrollBy({ top: i < 20 ? 110 : -110, behavior: 'instant' });
      const moved = before - air.getBoundingClientRect().top, wanted = i < 20 ? 110 : -110;
      if (scrollY > 0 && scrollY + innerHeight < document.documentElement.scrollHeight) gap = Math.max(gap, Math.abs(moved - wanted));
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
      const a = air.getBoundingClientRect(), t = tall.getBoundingClientRect();
      gap = Math.max(gap, a.top - Math.max(0, t.top), Math.min(innerHeight, t.bottom) - a.bottom);
    }
    return gap;
  });
  expect(gaps).toBeLessThan(1.5);
});

test('follows its element when the page changes, and never holds the page open', async ({ page }) => {
  await sections(page);
  await put(page, 'petals', '#card');
  await put(page, 'petals', '#tall');
  await drawing(page, 'card');
  await page.evaluate(() => { document.getElementById('plain')!.style.height = '130px'; document.getElementById('card')!.style.width = '300px'; });
  await expect.poll(async () => (await places(page)).find((p) => p.on === 'card')?.off).toBe(0);
  await page.evaluate(() => document.getElementById('tall')!.scrollIntoView({ behavior: 'instant' }));
  await drawing(page, 'tall');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(async () => (await places(page)).map((p) => p.resting)).toEqual([false, true]);
  const spare = await page.evaluate(async () => { // the page gets shorter while a scene rests
    document.getElementById('tall')!.remove();
    document.getElementById('gap')!.remove();
    await new Promise((r) => requestAnimationFrame(r));
    return document.documentElement.scrollHeight - Math.max(innerHeight, Math.ceil(document.getElementById('card')!.getBoundingClientRect().bottom + scrollY));
  });
  expect(spare).toBeLessThanOrEqual(1);
});

test('the page gets shorter when an element goes while its scene is on the screen', async ({ page }) => {
  await sections(page);
  await put(page, 'petals', '#tall');
  await page.evaluate(() => document.getElementById('tall')!.scrollIntoView({ behavior: 'instant' }));
  await drawing(page, 'tall');
  await page.evaluate(() => { document.getElementById('tall')!.remove(); document.getElementById('gap')!.remove(); });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - Math.max(innerHeight, Math.ceil(document.getElementById('card')!.getBoundingClientRect().bottom + scrollY)))).toBeLessThanOrEqual(1);
});

test('a selector waits for its element, and finds the next one when a single-page site changes page', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  await sections(page);
  const swap = (id: string | null) => page.evaluate((id) => {
    document.querySelector('.hero')?.remove();
    if (id) document.getElementById('plain')!.before(Object.assign(document.createElement('section'), { id, className: 'hero', style: 'height:300px;background:#102030' }));
  }, id);
  await put(page, 'leaves', '.hero');
  expect(said.join()).toContain('.hero');
  await expect(button(page, 'Leaves')).toBeHidden(); // nothing to change yet
  await swap('one');
  await drawing(page, 'one');
  await expect(button(page, 'Leaves')).toBeVisible();
  await swap('two');
  await drawing(page, 'two');
  await swap(null);
  await expect(button(page, 'Leaves')).toBeHidden();
  await drawing(page);
  await swap('three');
  await drawing(page, 'three');
  await stopAll(page);
  await nothingLeft(page);
});

test('starting again in an element replaces only what runs there', async ({ page }) => {
  await sections(page);
  await put(page, 'leaves', '#dark');
  await put(page, 'petals', '#card');
  await drawing(page, 'dark', 'card');
  await page.evaluate(() => { (window as any).all.push(window.start(window.snow(), { in: document.getElementById('dark')! })); });
  await expect(hosts(page)).toHaveCount(2);
  await drawing(page, 'dark', 'card');
  await page.evaluate(() => { (window as any).all.push(window.start(window.leaves())); }); // the whole page is a place of its own
  await expect(hosts(page)).toHaveCount(3);
  await page.evaluate(() => { (window as any).all.push(window.start(window.rain(), { in: '#card', from: '01-01', to: '01-01' })); }); // most likely outside its dates
  await expect(hosts(page)).toHaveCount(3);
  await stopAll(page);
  await nothingLeft(page);
});

test('one button for everything: off, on, amount, and the choice is kept', async ({ page }) => {
  await sections(page);
  await put(page, 'petals', '#dark', { amount: 'light' });
  await expect(button(page, 'Petals')).toBeVisible(); // alone, it is the button of that scene
  await put(page, 'snow', '#card', { amount: 'medium' });
  await put(page, 'leaves', '#tall', { amount: 'medium' });
  await expect(page.locator('.open')).toHaveCount(1);
  await button(page, 'Effects on').click();
  expect(await page.getByRole('radio').evaluateAll((all) => all.map((r) => r.parentElement!.textContent + ((r as HTMLInputElement).checked ? ' yes' : '')))).toEqual(['On yes', 'Off', 'Light', 'Medium', 'Heavy']); // the amounts differ
  await drawing(page, 'dark', 'card');
  await page.getByRole('radio', { name: 'Heavy' }).check();
  await expect(page.getByRole('radio', { name: 'Heavy' })).toBeChecked();
  await page.getByRole('radio', { name: 'Off' }).check();
  await drawing(page);
  await expect(button(page, 'Effects off')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('seasonal-atmosphere'))).toBe('{"scene":null,"amount":2}');

  await page.reload();
  await page.waitForFunction(() => 'leaves' in window);
  await sections(page);
  await put(page, 'petals', '#dark');
  await put(page, 'snow', '#card');
  await expect(button(page, 'Effects off')).toBeVisible();
  await page.waitForTimeout(400);
  await drawing(page);
  await button(page, 'Effects off').click();
  await page.getByRole('radio', { name: 'On' }).check();
  await drawing(page, 'dark', 'card');
  await page.evaluate(() => (window as any).all[0].stop()); // the one that holds the button goes
  await expect(page.locator('.open')).toHaveCount(1);
  await expect(button(page, 'Snow')).toBeVisible();
  await stopAll(page);
  await nothingLeft(page);
});

test('reduced motion: nothing moves until the visitor turns it on, everywhere and also on the next page', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const first of [true, false]) {
    await sections(page);
    await put(page, 'petals', '#dark');
    await put(page, 'snow', '#card');
    if (first) {
      await page.waitForTimeout(400);
      await drawing(page);
      await button(page, 'Effects off').click();
      await page.getByRole('radio', { name: 'On' }).check();
    }
    await drawing(page, 'dark', 'card');
    await page.reload();
    await page.waitForFunction(() => 'leaves' in window);
  }
});

test('together, byHour and a list work inside an element too', async ({ page }) => {
  await sections(page);
  await page.evaluate(() => { window.weather = window.start([window.byHour({ 0: window.together(window.snow(), window.fireflies()) }), window.petals()], { in: '#dark' }); });
  await showing(page);
  await button(page, 'Snow + Fireflies').click();
  await page.getByRole('radio', { name: 'Petals' }).check();
  await expect(button(page, 'Petals')).toBeVisible();
  await expect.poll(async () => (await ink(page)).all, { timeout: 15_000 }).toBeGreaterThan(300);
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

test('can be stopped at any moment, also in an element that comes and goes', async ({ page }) => {
  await sections(page);
  await page.evaluate(async () => {
    for (const wait of [0, 5, 20, 40, 80, 150]) {
      const w = [window.start(window.leaves(), { in: '#dark' }), window.start(window.rain(), { in: '#card' }), window.start(window.snow(), { in: '#tall' })];
      const dark = document.getElementById('dark')!, next = dark.nextSibling;
      await new Promise((r) => setTimeout(r, wait));
      dark.remove();
      await new Promise((r) => setTimeout(r, wait));
      next!.before(dark);
      await Promise.all(w.map((x) => x.stop()));
    }
  });
  await nothingLeft(page);
  await page.waitForTimeout(400);
  await nothingLeft(page);
  await put(page, 'leaves', '#dark');
  for (const ms of [10, 40]) { // it goes while its artwork is painted, and comes back
    await page.waitForTimeout(ms);
    await page.evaluate(async () => { const d = document.getElementById('dark')!, n = d.nextSibling!; d.remove(); await new Promise((r) => setTimeout(r, 300)); n.before(d); });
  }
  await drawing(page, 'dark');
});

test('a wrong place shows nothing and says so', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  await page.evaluate(async () => { for (const place of ['##', null, 5]) await window.start(window.leaves(), { in: place as string }).stop(); });
  expect(said.filter((s) => s.includes('"in" must be'))).toHaveLength(3);
  await nothingLeft(page);
});

test('two copies of the package share the button', async ({ page }) => {
  await sections(page);
  await put(page, 'leaves', '#dark');
  await page.evaluate(async () => {
    const copy = '/dist/engine.js?copy=2', other = ((await import(copy)) as { start: typeof window.start }).start;
    (window as any).all.push(other(window.snow(), { in: '#card' }));
  });
  await expect(page.locator('.open')).toHaveCount(1);
  await expect(button(page, 'Effects on')).toBeVisible();
  await stopAll(page);
  await nothingLeft(page);
});

test.describe('React', () => {
  type Props = Partial<AtmosphereProps>;
  const show = (page: Page, ...list: ['leaves' | 'snow', Props?][]) => page.evaluate((l) => window.showAll(...l as Parameters<typeof window.showAll>), list);
  test.beforeEach(async ({ page }) => {
    await load(page, '/test/react.html');
    await sections(page);
  });

  test('each place has a scene of its own, and one button is enough', async ({ page }) => {
    await show(page, ['leaves', { in: '#dark' }], ['snow', { in: '#card' }]);
    await drawing(page, 'dark', 'card');
    await expect(button(page, 'Effects on')).toBeVisible();
    await show(page, ['leaves', { in: '#card' }]); // it moves
    await drawing(page, 'card');
    await expect(hosts(page)).toHaveCount(1);
    await show(page);
    await nothingLeft(page);
  });

  test('in one place the last one shows, and dates choose the season', async ({ page }) => {
    await setMonth(page, 1);
    await show(page, ['snow', { in: '#dark', from: '12-01', to: '02-28' }], ['leaves', { in: '#dark', from: '09-22', to: '11-30' }]);
    await expect(button(page, 'Snow')).toBeVisible();
    await show(page, ['snow', { in: '#dark' }], ['leaves', { in: '#dark' }]);
    await expect(button(page, 'Leaves')).toBeVisible();
    await expect(hosts(page)).toHaveCount(1);
    await show(page, ['snow', { in: '#dark' }]);
    await expect(button(page, 'Snow')).toBeVisible();
    await show(page);
    await nothingLeft(page);
  });

  test('takes a ref', async ({ page }) => {
    await page.evaluate(() => (window as any).showRef('leaves'));
    await expect.poll(async () => (await places(page)).map((p) => [p.on, p.off, p.drawing]), { timeout: 15_000 }).toEqual([['mine', 0, true]]);
    await show(page);
    await nothingLeft(page);
  });
});
