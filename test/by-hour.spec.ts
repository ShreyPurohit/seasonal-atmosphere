import { expect, type Page } from '@playwright/test';
import { hosts, html, ink, load, nothingLeft, showing, test } from './helpers.js';

// Nobody can wait a day for a test. The page gets a clock of its own, which these tests wind forward.
const at = async (page: Page, time: string) => {
  await page.clock.install({ time: new Date(time) });
  await load(page);
};
const name = (page: Page) => page.evaluate(() => document.querySelector('[data-seasonal-atmosphere]')?.shadowRoot!.querySelector<HTMLElement>('.box:not([hidden]) .open')?.textContent ?? 'no button');
const becomes = (page: Page, text: string) => expect.poll(() => name(page), { timeout: 10_000 }).toBe(text);
const tints = (page: Page) => page.evaluate(() => [...document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!.querySelectorAll<HTMLElement>('.sky')].filter((s) => !s.hidden).map((s) => Number(s.style.opacity)));
const aDay = (page: Page, options = {}) => page.evaluate((o) => {
  const { byHour, together, petals, dandelion, fireflies } = window;
  window.weather = window.start(byHour({ 6: petals(), 10: dandelion(), 18: together(petals(), fireflies()), 22: fireflies() }), o);
}, options);

test('a whole day in fast forward', async ({ page }) => {
  test.setTimeout(90_000); // the hours are skipped, but each change is watched to its end
  await at(page, '2027-05-10T04:30:00');
  const before = await html(page);
  await aDay(page);
  await becomes(page, 'Fireflies'); // still the scene of the evening before
  await showing(page);
  let last = 'Fireflies';
  for (const [hours, scene] of [['01:29', 'Fireflies'], ['00:02', 'Petals'], ['03:57', 'Petals'], ['00:02', 'Dandelion'], ['08:00', 'Petals + Fireflies'], ['04:00', 'Fireflies'], ['03:00', 'Fireflies'], ['05:00', 'Petals']]) {
    await page.clock.fastForward(`${hours}:00`);
    await becomes(page, scene);
    await page.waitForTimeout(500);
    expect(await name(page)).toBe(scene);
    await expect(hosts(page)).toHaveCount(1);
    if (scene !== last) await page.waitForTimeout(6000); // clock.runFor would be quicker, but it stalls WebKit, even on an empty page
    last = scene;
  }
  await showing(page);
  await page.evaluate(() => window.weather.stop());
  await expect(hosts(page)).toHaveCount(0);
  expect(await html(page)).toBe(before);
});

test('changes on the hour while the page is open', async ({ page }) => {
  await at(page, '2027-05-10T17:59:50');
  await aDay(page);
  await becomes(page, 'Dandelion');
  await page.waitForFunction(() => new Date().getHours() === 18, undefined, { timeout: 15_000 });
  await expect.poll(() => name(page), { timeout: 1500 }).toBe('Petals + Fireflies');
});

test('one tint melts into the other, and what stays is not interrupted', async ({ page }) => {
  await at(page, '2027-05-10T17:30:00');
  await page.evaluate(() => {
    const { byHour, together, snow, fireflies, petals } = window;
    window.weather = window.start(byHour({ 9: together(petals(), snow()), 18: together(petals(), fireflies()), 20: petals() }));
  });
  await showing(page);
  await expect.poll(() => tints(page)).toEqual([1]);
  await page.clock.fastForward('01:00:00');
  await becomes(page, 'Petals + Fireflies');
  let two = 0, least = 1e9;
  for (let i = 0; i < 40; i++) {
    const t = await tints(page), { all } = await ink(page);
    if (t.length === 2) {
      two++;
      expect(t[0] + t[1]).toBeCloseTo(1, 1); // never darker and never bare in between
    }
    least = Math.min(least, all);
    await page.waitForTimeout(150);
  }
  expect(two).toBeGreaterThan(5);
  expect(least).toBeGreaterThan(100); // the petals fly on
  await expect.poll(() => tints(page)).toEqual([1]);
  await page.clock.fastForward('02:00:00');
  await becomes(page, 'Petals');
  await expect.poll(() => tints(page), { timeout: 10_000 }).toEqual([]);
});

test('an empty hour shows nothing, not even the button, and the next scene still comes', async ({ page }) => {
  await at(page, '2027-05-10T08:30:00');
  await page.evaluate(() => { window.weather = window.start(window.byHour({ 6: window.petals(), 9: null, 17: window.leaves() })); });
  await becomes(page, 'Petals');
  await showing(page);
  await page.clock.fastForward('01:00:00');
  await expect.poll(async () => (await ink(page)).all, { timeout: 10_000 }).toBe(-1);
  expect(await name(page)).toBe('no button');
  await page.clock.fastForward('08:00:00');
  await becomes(page, 'Leaves');
  await showing(page);
});

test('starts in an empty hour', async ({ page }) => {
  await at(page, '2027-05-10T12:00:00');
  await page.evaluate(() => { window.weather = window.start(window.byHour({ 9: null, 17: window.leaves() })); });
  await page.waitForTimeout(500);
  expect(await name(page)).toBe('no button');
  await page.clock.fastForward('06:00:00');
  await becomes(page, 'Leaves');
  await showing(page);
});

test('visitors who turn it off are left alone at the next hour, and can turn it on again', async ({ page }) => {
  await at(page, '2027-05-10T17:30:00');
  await aDay(page);
  await showing(page);
  await page.getByRole('button', { name: 'Dandelion' }).click();
  await page.getByRole('radio', { name: 'Off' }).check({ force: true });
  await expect.poll(async () => (await ink(page)).all, { timeout: 10_000 }).toBe(-1);
  await page.clock.fastForward('01:00:00');
  await page.waitForTimeout(1500);
  expect(await name(page)).toBe('Effects off');
  expect((await ink(page)).all).toBe(-1);
  await page.getByRole('radio', { name: 'Through the day' }).check({ force: true });
  await becomes(page, 'Petals + Fireflies');
  await showing(page);
});

test('a visitor can choose, stop or resize in the middle of a change', async ({ page }) => {
  await at(page, '2027-05-10T17:30:00');
  await page.evaluate(() => { window.weather = window.start([window.byHour({ 6: window.snow(), 18: window.fireflies() }), window.leaves()]); });
  await showing(page);
  await page.clock.fastForward('01:00:00');
  await becomes(page, 'Fireflies');
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Fireflies' }).click();
  await page.getByRole('radio', { name: 'Leaves' }).check({ force: true });
  await expect.poll(() => tints(page), { timeout: 10_000 }).toEqual([]);
  await showing(page);
  await page.getByRole('radio', { name: 'Through the day' }).check({ force: true });
  await expect.poll(() => tints(page), { timeout: 10_000 }).toEqual([1]);
  await page.clock.fastForward('12:00:00');
  await becomes(page, 'Snow');
  await page.waitForTimeout(1500);
  await page.setViewportSize({ width: 700, height: 500 });
  await expect.poll(async () => (await tints(page)).length).toBe(1);
  await page.clock.fastForward('12:00:00');
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.weather.stop());
  await expect(hosts(page)).toHaveCount(0);
});

test('leaves no timer or listener behind', async ({ page }) => { // with the real clock, since the other one hides timers from the count
  await page.evaluate(async () => {
    const { byHour, together, petals, snow, rain } = window, hour = new Date().getHours();
    for (const wait of [0, 20, 80, 400]) {
      const w = window.start(byHour({ [hour]: together(petals(), snow()), [(hour + 1) % 24]: rain() }));
      await new Promise((r) => setTimeout(r, wait));
      await w.stop();
    }
  });
  await page.waitForTimeout(300);
  await nothingLeft(page);
});

test('the same hours and scenes give the same result, and mistakes are named', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('seasonal-atmosphere')) warnings.push(m.text()); });
  expect(await page.evaluate(() => {
    const { byHour, together, snow, petals } = window, day = byHour({ 6: snow(), 18: petals() });
    return {
      same: byHour({ 6: snow(), 18: petals() }) === day,
      hours: byHour({ 7: snow(), 18: petals() }) === day,
      background: byHour({ 6: snow({ background: false }), 18: petals() }) === day,
      inside: together(day, snow()) === snow() || together(day, snow()).label,
      odd: byHour({ 6.5: snow(), 24: snow(), 3: petals() }).id,
    };
  })).toEqual({ same: true, hours: false, background: false, inside: true, odd: '3:petals' });
  expect(warnings).toHaveLength(3);
  await page.evaluate(() => { window.weather = window.start(window.byHour({})); });
  await page.waitForTimeout(200);
  await nothingLeft(page);
});

test.describe('when the clocks change', () => {
  test.use({ timezoneId: 'Europe/Berlin' });
  test('forward: the hour that is skipped does not hold anything up', async ({ page }) => {
    await at(page, '2027-03-28T01:59:55+01:00');
    await page.evaluate(() => { window.weather = window.start(window.byHour({ 1: window.petals(), 2: window.snow(), 3: window.leaves() })); });
    await becomes(page, 'Petals');
    await becomes(page, 'Leaves');
  });
  test('back: the scene of the repeated hour returns with it', async ({ page }) => {
    await at(page, '2027-10-31T02:59:55+02:00');
    await page.evaluate(() => { window.weather = window.start(window.byHour({ 1: window.petals(), 2: window.snow(), 3: window.leaves() })); });
    await becomes(page, 'Snow');
    await page.waitForTimeout(7000);
    expect(await name(page)).toBe('Snow');
    await page.clock.fastForward('01:00:00');
    await becomes(page, 'Leaves');
  });
});
