import { expect, type Page } from '@playwright/test';
import type { Scene } from '../src/index.js';
import type { SceneDefinition } from '../src/scene.js';
import { hosts, html, ink, load, nothingLeft, showing, test } from './helpers.js';

const dark = (page: Page) => page.evaluate(() => { document.documentElement.style.background = document.body.style.background = '#101c24'; document.body.style.color = '#fff'; });
/** The tint on an empty part of the page, as red,green,blue, or `none`. And how many tints there are. */
const tint = (page: Page) => page.evaluate(() => {
  const all = [...document.querySelectorAll('[data-seasonal-atmosphere]')].flatMap((h) => [...h.shadowRoot!.querySelectorAll<HTMLElement>('.sky')]).filter((s) => !s.hidden);
  const c = all[0]?.querySelector('canvas');
  return { count: all.length, colour: c ? [...c.getContext('2d')!.getImageData(Math.round(c.width * 0.7), Math.round(c.height * 0.5), 1, 1).data].slice(0, 3).join() : 'none' };
});

test('two scenes show together, with one button and one tint, and leave nothing behind', async ({ page }) => {
  const before = await html(page);
  await page.evaluate(() => { window.weather = window.start(window.together(window.snow(), window.fireflies())); });
  await showing(page);
  await expect(hosts(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Snow + Fireflies' })).toBeVisible();
  expect((await tint(page)).count).toBe(1);
  expect((await page.evaluate(() => window.left())).filter((l) => l === 'requestAnimationFrame')).toHaveLength(1);
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
  expect(await html(page)).toBe(before);
});

test('can be stopped at any moment while several scenes are painted', async ({ page }) => {
  await page.evaluate(async () => {
    for (const wait of [0, 5, 30, 60, 120]) {
      const w = window.start(window.together(window.leaves(), window.snow(), window.rain()));
      await new Promise((r) => setTimeout(r, wait));
      await w.stop();
    }
  });
  await page.waitForTimeout(300);
  await nothingLeft(page);
});

test('the tint is that of the first scene that has one, and no deeper than it is alone', async ({ page }) => {
  const of = async (names: ('snow' | 'fireflies' | 'petals' | 'plain')[]) => {
    await page.evaluate((list) => {
      const scenes = list.map((n) => (n === 'plain' ? window.snow({ background: false }) : window[n]()));
      void window.weather?.stop({ fade: false });
      window.weather = window.start(window.together(...scenes));
    }, names);
    await showing(page);
    await expect.poll(async () => page.evaluate(() => { // the tint fades in with the scene
      const s = document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!.querySelector<HTMLElement>('.sky');
      return !s || Number(s.style.opacity) === 1;
    })).toBe(true);
    return tint(page);
  };
  const snow = await of(['snow']), fireflies = await of(['fireflies']);
  expect(snow.colour).not.toBe(fireflies.colour);
  expect(await of(['snow', 'fireflies'])).toEqual(snow);
  expect(await of(['petals', 'fireflies', 'snow'])).toEqual(fireflies);
  expect(await of(['plain', 'fireflies'])).toEqual(fireflies);
  expect(await of(['plain', 'petals'])).toEqual({ count: 0, colour: 'none' });
});

for (const names of [['rain', 'leaves'], ['leaves', 'rain']] as const) {
  test(`${names.join(' and ')}: both are drawn, whatever the order`, async ({ page }) => {
    await dark(page);
    await page.evaluate((list) => { window.weather = window.start(window.together(...list.map((n) => window[n]())), { amount: 'heavy' }); }, names);
    await showing(page);
    await expect.poll(() => page.evaluate(() => {
      const c = document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!.querySelector<HTMLCanvasElement>('.air')!;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let warm = 0, cold = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) d[i] > d[i + 2] + 50 ? warm++ : d[i + 2] >= d[i] && cold++;
      return warm > 200 && cold > 200;
    }), { timeout: 15_000 }).toBe(true);
  });
}

for (const names of [['snow', 'fireflies'], ['rain', 'leaves']] as const) {
  test(`${names.join(' and ')} keep clear of the words`, async ({ page }) => {
    await dark(page);
    await page.evaluate((list) => { window.weather = window.start(window.together(...list.map((n) => window[n]())), { amount: 'heavy' }); }, names);
    await showing(page);
    await page.waitForTimeout(1500);
    let average = 0; // not the strongest pixel: a flake may be caught while it fades
    for (let i = 0; i < 12; i++) {
      average += (await ink(page)).average / 12;
      await page.waitForTimeout(150);
    }
    expect(average).toBeLessThan(0.1);
  });
}

test('each scene has less in the air than it has alone', async ({ page }) => {
  const made = await page.evaluate(async () => {
    const count = { snow: 0, petals: 0, leaves: 0 }, names = ['snow', 'petals', 'leaves'] as const;
    for (const n of names) {
      const scene = window[n]() as SceneDefinition, make = scene.make;
      (scene as { make: typeof make }).make = (...a) => { count[n]++; return make(...a); };
    }
    const run = async (scene: Scene) => {
      count.snow = count.petals = count.leaves = 0;
      const w = window.start(scene);
      while (document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!.querySelector<HTMLElement>('.air')!.hidden) await new Promise((r) => setTimeout(r, 20));
      const now = { ...count };
      void w.stop({ fade: false });
      return now;
    };
    const alone = [await run(window.snow()), await run(window.petals()), await run(window.leaves())];
    return { alone: [alone[0].snow, alone[1].petals, alone[2].leaves], two: await run(window.together(window.snow(), window.petals())), three: await run(window.together(window.snow(), window.petals(), window.leaves())) };
  });
  const [snow, petals, leaves] = made.alone;
  expect(made.two).toEqual({ snow: expect.closeTo(snow * 0.707, -0.5), petals: expect.closeTo(petals * 0.707, -0.5), leaves: 0 });
  expect(made.three).toEqual({ snow: expect.closeTo(snow * 0.577, -0.5), petals: expect.closeTo(petals * 0.577, -0.5), leaves: expect.closeTo(leaves * 0.577, -0.5) });
});

test('visitors can choose between a pair and a scene, and the choice is kept', async ({ page }) => {
  const begin = () => page.evaluate(() => { window.weather = window.start([window.petals(), window.together(window.snow(), window.fireflies()), window.snow({ background: 'evening' })]); });
  await begin();
  await page.getByRole('button', { name: 'Petals' }).click();
  await page.getByRole('radio', { name: 'Snow + Fireflies' }).check({ force: true });
  await expect.poll(async () => (await tint(page)).count, { timeout: 15_000 }).toBe(1);
  const pale = (await tint(page)).colour;
  await page.getByRole('radio', { name: 'Snow', exact: true }).check({ force: true }); // the same scene with another background
  await expect.poll(async () => (await tint(page)).colour, { timeout: 15_000 }).not.toBe(pale);
  expect((await tint(page)).count).toBe(1);
  await page.getByRole('radio', { name: 'Petals' }).check({ force: true });
  await expect.poll(async () => (await tint(page)).count, { timeout: 15_000 }).toBe(0); // the tint goes with its scene
  await page.getByRole('radio', { name: 'Snow + Fireflies' }).check({ force: true });
  await load(page);
  await begin();
  await expect(page.getByRole('button', { name: 'Snow + Fireflies' })).toBeVisible();
});

test('the same scenes give the same result, one is itself, and none shows nothing', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('seasonal-atmosphere')) warnings.push(m.text()); });
  expect(await page.evaluate(() => {
    const { together, snow, petals, rain } = window, pair = together(snow(), petals());
    const twice = () => together(snow(), snow({ background: 'evening' }), petals()).label;
    return {
      same: together(snow(), petals()) === pair,
      background: together(snow({ background: false }), petals()) === pair,
      alone: together(snow()) === snow(),
      nested: together(pair, rain()).label,
      twice: [twice(), twice()],
    };
  })).toEqual({ same: true, background: false, alone: true, nested: 'Snow + Petals + Rain', twice: ['Snow + Petals', 'Snow + Petals'] });
  expect(warnings).toHaveLength(1);
  await page.evaluate(() => { window.weather = window.start(window.together()); });
  await page.waitForTimeout(200);
  await nothingLeft(page);
});
