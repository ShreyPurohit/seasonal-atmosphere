import { expect } from '@playwright/test';
import type { Status } from '../src/index.js';
import { begin, hosts, ink, least, load, nothingLeft, setMonth, showing, test } from './helpers.js';

declare global {
  interface Window { heard: Status[] }
}

test.beforeEach(({ page }) => load(page));
const off = (page: Parameters<typeof ink>[0]) => expect.poll(async () => (await ink(page)).all).toBe(-1);
const state = (page: Parameters<typeof ink>[0]) => page.evaluate(() => window.weather.state);
/** Starts leaves, and keeps what the site hears. */
const listen = (page: Parameters<typeof ink>[0], options = {}) => page.evaluate((o) => {
  window.heard = [];
  window.weather = window.start(window.leaves(), { ...o, onChange: (now) => window.heard.push({ ...now }) });
}, options);
const heard = (page: Parameters<typeof ink>[0]) => page.evaluate(() => window.heard.map((h) => h.state + ' ' + h.amount));

test('a site can turn it off and on, and hears what its visitors do', async ({ page }) => {
  await listen(page);
  await showing(page);
  expect(await state(page)).toBe('on');
  expect(await heard(page)).toEqual([]); // all as asked for
  await page.evaluate(() => window.weather.turnOff());
  expect(await state(page)).toBe('off');
  await off(page);
  await expect(page.getByRole('button', { name: 'Effects off' })).toBeVisible();
  await page.evaluate(() => window.weather.turnOn());
  await showing(page);
  await page.getByRole('button', { name: 'Leaves' }).click();
  await page.getByRole('radio', { name: 'Light' }).check({ force: true });
  await page.getByRole('radio', { name: 'Off' }).check({ force: true });
  expect(await heard(page)).toEqual(['off medium', 'on medium', 'on light', 'off light']);
  await page.evaluate(() => window.weather.stop());
  expect(await state(page)).toBe('stopped');
  await page.evaluate(() => { window.weather.turnOn(); window.weather.change({ amount: 'heavy' }); }); // too late, and harmless
  expect((await heard(page)).at(-1)).toBe('stopped light');
  await nothingLeft(page);
});

test('with reduced motion only turnOn starts it, and that choice stands', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await listen(page, { controls: false });
  await page.waitForTimeout(400);
  expect((await ink(page)).all).toBe(-1);
  expect(await heard(page)).toEqual(['off medium']);
  expect(said.join()).toContain('turnOn()');
  await page.evaluate(() => window.weather.turnOn());
  await showing(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(1200);
  expect((await ink(page)).all).toBeGreaterThan(0);
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

test('on: false waits for the switch, and remember keeps what it was set to', async ({ page }) => {
  await begin(page, { controls: false, on: false, remember: true });
  await page.waitForTimeout(400);
  expect((await ink(page)).all).toBe(-1);
  await page.evaluate(() => window.weather.turnOn());
  await showing(page);
  await page.reload();
  await listen(page, { controls: false, on: false, remember: true });
  await showing(page);
  expect(await heard(page)).toEqual(['on medium']);
  await page.evaluate(() => window.weather.turnOff());
  await page.reload();
  await begin(page, { controls: false, remember: true });
  expect(await state(page)).toBe('off');
  await page.reload();
  await begin(page, { controls: false }); // without the button or remember, nothing is kept
  expect(await state(page)).toBe('on');
});

test('change brings another scene or amount without an empty moment', async ({ page }) => {
  await begin(page);
  await showing(page);
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.weather.change({ amount: 'light' }));
  expect(await page.evaluate(() => window.weather.amount)).toBe('light');
  expect(await least(page, 1800)).toBeGreaterThan(50);
  await page.evaluate(() => { window.weather.change({ scene: window.snow() }); window.weather.change({ scene: window.petals(), amount: 'heavy' }); });
  expect(await least(page, 2000)).toBeGreaterThan(50);
  await expect(page.getByRole('button', { name: 'Petals' })).toBeVisible();
  await expect(hosts(page)).toHaveCount(1);
  await page.evaluate(() => { window.weather.turnOff(); window.weather.change({ scene: window.leaves() }); }); // stays off
  await off(page);
  expect(await state(page)).toBe('off');
  await page.evaluate(() => window.weather.turnOn());
  await expect(page.getByRole('button', { name: 'Leaves' })).toBeVisible();
  await showing(page);
  await page.evaluate(() => { window.weather.change({ amount: 'heavy' }); return window.weather.stop(); }); // in the middle of a change
  await nothingLeft(page);
});

test('the state says why nothing shows', async ({ page }) => {
  const info: string[] = [];
  page.on('console', (m) => { if (m.type() === 'info') info.push(m.text()); });
  await setMonth(page, 7);
  await listen(page, { from: '12-01', to: '02-29' });
  expect(await state(page)).toBe('out-of-season');
  expect(await heard(page)).toEqual(['out-of-season medium']);
  await listen(page, { in: '#nowhere' });
  expect(await state(page)).toBe('waiting');
  expect(await heard(page)).toEqual(['waiting medium']);
  await page.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<section id="nowhere" style="height:300px"></section>'));
  await expect.poll(() => heard(page)).toEqual(['waiting medium', 'on medium']);
  expect(info).toHaveLength(2);
  expect(info[0]).toContain('12-01 to 02-29');
  expect(info[1]).toContain('#nowhere');
});

test('mistakes are named', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  const said = async (run: () => unknown, words: string, shows: string) => {
    warnings.length = 0;
    await page.evaluate(run);
    expect(warnings.join()).toContain(words);
    expect(await state(page)).toBe(shows);
    await page.evaluate(() => window.weather.stop({ fade: false }));
  };
  await said(() => { window.weather = window.start(window.snow as any); }, 'start(snow())', 'stopped');
  await said(() => { window.weather = window.start('snow' as any); }, 'no scene', 'stopped');
  await said(() => { window.weather = (window.start as any)(); }, 'no scene', 'stopped');
  await said(() => { window.weather = window.start(window.snow(), { form: '12-01' } as any); }, '"form"', 'on');
  await said(() => { window.weather = window.start(window.snow(), { amount: 'lots' as any }); }, '"lots"', 'on');
  await said(() => { window.weather = window.start(window.snow({ background: 'evning' as any })); }, '"evning"', 'on');
  await said(() => { window.weather = window.start(window.snow({ backgroud: false } as any)); }, '"backgroud"', 'on');
  await said(() => { window.weather = window.start(window.snow(), { controls: 'right' as any }); }, '"right"', 'on');
  await said(() => { window.weather = window.start(window.snow(), { on: 'no' as any }); }, '"on"', 'on');
  await said(() => { window.weather = window.start(window.snow(), { onChange: 'x' as any }); }, '"onChange"', 'on');
  await said(() => { window.weather = window.start([]); }, 'no scene', 'stopped');
  await said(() => { window.weather = window.start(window.snow(), { from: '3-20' }); }, '3-20', 'stopped'); // not out of season
  await said(() => { window.weather = window.start(window.snow()); window.weather.change({ ammount: 'light' } as any); }, '"ammount"', 'on');
  await said(() => { window.weather = window.start(window.snow()); window.weather.change({ scene: window.petals as any }); }, 'stays as it is', 'on');
  expect(warnings.join()).not.toContain('Nothing is shown');
  await page.evaluate(() => { window.weather = window.start(window.snow()); (window.weather.change as any)(); return window.weather.stop({ fade: false }); }); // harmless
  await nothingLeft(page);
});

test('a selector that matches nothing is mentioned on every site, and the other notes only at home', async ({ page }) => {
  const notes: string[] = [];
  page.on('console', (m) => notes.push(m.text()));
  await page.route('http://site.example/**', async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace('http://site.example', new URL(home).origin) }) }));
  const home = page.url();
  await load(page, 'http://site.example/test/page.html');
  await setMonth(page, 7);
  await begin(page, { in: '#heor' });
  await begin(page, { from: '12-01', to: '02-29' });
  expect(notes.filter((n) => n.includes('seasonal-atmosphere'))).toHaveLength(1);
  expect(notes.join()).toContain('#heor');
});

test('the open panel fits a low screen, wherever the button stands', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.evaluate(() => document.documentElement.style.setProperty('--atmosphere-bottom', '90px'));
  await begin(page);
  await page.getByRole('button', { name: 'Leaves' }).click();
  expect((await page.getByRole('group', { name: 'Effects on this page' }).boundingBox())!.y).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: 'Send a gust' }).click(); // reached by scrolling the panel
});

test('the visitor button can stand on the left and higher up', async ({ page }) => {
  await page.evaluate(() => document.documentElement.style.setProperty('--atmosphere-bottom', '90px'));
  await begin(page, { controls: 'left' });
  const open = page.getByRole('button', { name: 'Page effects: Leaves', exact: true }), view = await page.evaluate(() => innerHeight);
  const b = (await open.boundingBox())!;
  expect(b.x).toBe(16);
  expect(Math.round(view - b.y - b.height)).toBe(90);
  await open.click();
  const panel = (await page.getByRole('group', { name: 'Effects on this page' }).boundingBox())!;
  expect(panel.x).toBe(16);
  expect(panel.y + panel.height).toBeLessThan(b.y);
});

test('on a slow device it draws 30 times a second, which leaves time for the page', async ({ page }) => {
  const drawn = (ms: number) => page.evaluate(async (ms) => {
    const w = window as any, from = w.draws, at = performance.now();
    await new Promise((r) => setTimeout(r, ms));
    return ((w.draws - from) * 1000) / (performance.now() - at);
  }, ms);
  await page.evaluate(() => {
    const w = window as any, clear = CanvasRenderingContext2D.prototype.clearRect;
    w.draws = w.toil = 0;
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      if (!this.canvas.classList.contains('air')) return clear.apply(this, a);
      w.draws++;
      for (const end = performance.now() + w.toil; performance.now() < end;); // a device that needs long for each frame
      clear.apply(this, a);
    };
  });
  await begin(page);
  await showing(page);
  await page.evaluate(() => { (window as any).toil = 8; });
  await expect.poll(() => drawn(500), { timeout: 20_000 }).toBeLessThan(37);
  expect((await ink(page)).all).toBeGreaterThan(0);
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

const kept = (page: Parameters<typeof ink>[0]) => page.evaluate(() => JSON.parse(localStorage.getItem('seasonal-atmosphere') ?? 'null'));
const pick = async (page: Parameters<typeof ink>[0], open: string, choice: string) => {
  await page.getByRole('button', { name: open }).click();
  await page.getByRole('radio', { name: choice, exact: true }).check({ force: true });
};
const less = (page: Parameters<typeof ink>[0], yes = true) => page.emulateMedia({ reducedMotion: yes ? 'reduce' : 'no-preference' });

test('choosing an amount is kept, but does not go before reduced motion, now or on the next page', async ({ page }) => {
  await begin(page);
  await showing(page);
  await pick(page, 'Leaves', 'Light');
  expect(await kept(page)).toEqual({ amount: 0 });
  await less(page);
  await off(page);
  expect(await state(page)).toBe('off');
  await less(page, false); // as it was before, and as light
  await showing(page);
  expect(await page.evaluate(() => window.weather.amount)).toBe('light');

  await less(page);
  await load(page);
  await begin(page);
  await page.waitForTimeout(400);
  expect((await ink(page)).all).toBe(-1);
  expect(await page.evaluate(() => [window.weather.state, window.weather.amount])).toEqual(['off', 'light']);
});

test('asking for it goes before reduced motion, also on the next page and after a new amount', async ({ page }) => {
  await less(page);
  await begin(page);
  await pick(page, 'Effects off', 'Leaves');
  await showing(page);
  await page.getByRole('radio', { name: 'Heavy' }).check({ force: true });
  expect(await kept(page)).toEqual({ scene: 'leaves', amount: 2, asked: true });
  await load(page);
  await begin(page);
  await showing(page);
  expect(await page.evaluate(() => window.weather.amount)).toBe('heavy');
});

test('turned off stays off, whatever the device asks for', async ({ page }) => {
  await begin(page);
  await showing(page);
  await pick(page, 'Leaves', 'Light');
  await page.getByRole('radio', { name: 'Off' }).check({ force: true });
  await off(page);
  await less(page);
  await less(page, false);
  await page.waitForTimeout(400);
  expect(await state(page)).toBe('off');
  await page.evaluate(() => window.weather.stop());
  await begin(page);
  expect(await state(page)).toBe('off');
  await load(page);
  await begin(page);
  expect(await state(page)).toBe('off');
});

test('a scene that an older version kept still shows, but gives way to reduced motion until it is asked for again', async ({ page }) => {
  const go = () => page.evaluate(() => { window.weather = window.start([window.snow(), window.leaves()]); });
  await page.evaluate(() => localStorage.setItem('seasonal-atmosphere', '{"scene":"leaves","amount":0}'));
  await go();
  await expect(page.getByRole('button', { name: 'Leaves' })).toBeVisible();
  await less(page);
  await expect.poll(() => state(page)).toBe('off');
  await less(page, false);
  await expect(page.getByRole('button', { name: 'Leaves' })).toBeVisible(); // not the first one
  await less(page);
  await load(page);
  await go();
  expect(await state(page)).toBe('off');
  await page.evaluate(() => window.weather.turnOn());
  await expect(page.getByRole('button', { name: 'Leaves' })).toBeVisible();
  await load(page);
  await go();
  expect(await state(page)).toBe('on');
});

test('the same holds for one button over several sections', async ({ page }) => {
  const go = () => page.evaluate(() => {
    document.body.insertAdjacentHTML('afterbegin', '<section id="a" style="height:200px"></section><section id="b" style="height:200px"></section>');
    (window as any).all = [window.start(window.leaves(), { in: '#a' }), window.start(window.petals(), { in: '#b' })];
  });
  const states = () => page.evaluate(() => (window as any).all.map((w: { state: string }) => w.state).join());
  await go();
  await pick(page, 'Effects on', 'Light');
  expect(await kept(page)).toEqual({ amount: 0 });
  await less(page);
  await expect.poll(states).toBe('off,off');
  await load(page);
  await go();
  expect(await states()).toBe('off,off');
  await pick(page, 'Effects off', 'On');
  await load(page);
  await go();
  expect(await states()).toBe('on,on');
});

test('choosing another scene, or off and on again, does not go before reduced motion', async ({ page }) => {
  const go = () => page.evaluate(() => { window.weather = window.start([window.leaves(), window.petals()]); });
  await go();
  await pick(page, 'Leaves', 'Petals');
  await less(page);
  await expect.poll(() => state(page)).toBe('off');
  await load(page);
  await go();
  expect(await state(page)).toBe('off');
  await less(page, false);
  await expect(page.getByRole('button', { name: 'Petals' })).toBeVisible(); // the choice itself is not lost
  await page.evaluate(() => { window.weather.turnOff(); window.weather.turnOn(); });
  await less(page);
  await expect.poll(() => state(page)).toBe('off');

  await page.evaluate(() => window.weather.turnOn()); // now it was asked for, and that holds for the next scene too
  await less(page, false);
  await pick(page, 'Petals', 'Leaves');
  await less(page);
  await page.waitForTimeout(400);
  expect(await state(page)).toBe('on');
});

test('a switch that starts off follows reduced motion once it is turned on', async ({ page }) => {
  await begin(page, { controls: false, on: false, remember: true });
  await page.evaluate(() => window.weather.turnOn());
  await less(page);
  await expect.poll(() => state(page)).toBe('off');
  await less(page, false);
  await expect.poll(() => state(page)).toBe('on');
  await load(page);
  await begin(page, { controls: false, on: false, remember: true });
  expect(await state(page)).toBe('on');
  await less(page);
  await expect.poll(() => state(page)).toBe('off');
});

test('other open tabs follow what the visitor chooses', async ({ page, context }) => {
  const other = await context.newPage(), apart = await context.newPage();
  for (const p of [other, apart]) await load(p);
  const go = (p: typeof page, options = {}) => p.evaluate((o) => { window.weather = window.start([window.leaves(), window.petals()], o); }, options);
  await go(page);
  await go(other);
  await go(apart, { remember: false });
  await pick(page, 'Leaves', 'Petals');
  await expect(other.getByRole('button', { name: 'Petals' })).toBeVisible();
  await page.getByRole('radio', { name: 'Heavy' }).check({ force: true });
  await expect.poll(() => other.evaluate(() => window.weather.amount)).toBe('heavy');
  await page.getByRole('radio', { name: 'Off' }).check({ force: true });
  await expect.poll(() => state(other)).toBe('off');
  expect(await state(apart)).toBe('on'); // this one keeps nothing, and follows nothing
  await page.evaluate(() => window.weather.turnOn());
  await expect(other.getByRole('button', { name: 'Petals' })).toBeVisible();
  await page.evaluate(() => window.weather.stop({ fade: false }));
  await nothingLeft(page);
});

test('a page that the Back button brings back as it was follows a later choice', async ({ page }) => {
  await begin(page);
  await showing(page);
  const back = (kept: string) => page.evaluate((v) => {
    localStorage.setItem('seasonal-atmosphere', v); // as the next page would
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, kept);
  await back('{"scene":null,"amount":1}');
  expect(await state(page)).toBe('off');
  await off(page);
  await back('{"scene":true,"amount":0}');
  expect(await page.evaluate(() => [window.weather.state, window.weather.amount])).toEqual(['on', 'light']);
  await showing(page);
});
