import { expect, type Page } from '@playwright/test';
import { hosts, ink, load, nothingLeft, showing, test } from './helpers.js';

// A finger scrolls the page before scripts hear of it. So on touch screens everything has to lie on the page itself.
const coarse = (page: Page) => page.addInitScript(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => (q === '(pointer: coarse)' ? real('all') : real(q));
});
const snow = (page: Page) => page.evaluate(() => { window.weather = window.start(window.snow({ sky: true }), { amount: 'heavy', controls: false }); });
/** The average colour of a rectangle on the screen. */
const colour = async (page: Page, x: number, y: number, width: number, height: number) => {
  const png = (await page.screenshot({ clip: { x, y, width, height } })).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
    g.drawImage(img, 0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, png);
};
const add = (page: Page, css: string, text: string) => page.evaluate(([c, t]) => {
  const e = document.body.appendChild(Object.assign(document.createElement('div'), { textContent: t }));
  e.style.cssText = c;
}, [css, text]);

for (const touch of [false, true]) test.describe(touch ? 'on a touch screen' : 'with a mouse', () => {
  test.beforeEach(async ({ page }, { project }) => {
    test.skip(!touch && project.name === 'touch', 'there is no mouse');
    if (touch) await coarse(page);
    await load(page);
    await page.evaluate(() => { document.body.style.minHeight = '6000px'; });
  });

  test('the layers move with the page before any script runs', async ({ page }) => {
    await snow(page);
    await showing(page);
    const moved = await page.evaluate(() => {
      const root = document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!;
      const at = () => ['.sky', '.air'].map((s) => root.querySelector(s)!.getBoundingClientRect().top);
      const before = at();
      scrollTo({ top: 200, behavior: 'instant' });
      return at().map((y, i) => Math.round(y - before[i]));
    });
    expect(moved).toEqual([-200, touch ? -200 : 0]); // with a mouse, snow keeps its depth
  });

  test('covers the strip that appears when a phone hides its address bar', async ({ page }) => {
    const { width, height } = page.viewportSize()!;
    await snow(page);
    await showing(page);
    if (touch) { // a real address bar leaves percentage heights as they were, so the layers must reach past the screen beforehand
      const spare = await page.evaluate(() => ['.sky', '.air'].map((s) => document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!.querySelector(s)!.getBoundingClientRect().bottom - innerHeight));
      expect(Math.min(...spare)).toBeGreaterThan(90);
    }
    await page.waitForTimeout(1500);
    await page.setViewportSize({ width, height: height + 56 });
    await page.waitForTimeout(700);
    expect((await colour(page, width - 300, height + 10, 200, 40))[0]).toBeLessThan(250);
  });

  test('never makes the page longer, and lets it become shorter', async ({ page }) => {
    const tall = () => page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]);
    const before = await tall();
    await snow(page);
    await showing(page);
    await page.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
    await page.waitForTimeout(800);
    expect(await tall()).toEqual(before);
    await page.evaluate(() => { document.body.style.minHeight = '3000px'; });
    await expect.poll(async () => (await tall())[0]).toBeLessThan(before[0] - 1000);
    await page.evaluate(() => window.weather.stop());
    await nothingLeft(page);
  });

  test('words that are see-through for a moment get no white patch', async ({ page }) => {
    await add(page, 'position:absolute;left:760px;top:300px;width:300px;font-size:40px;color:transparent', '1,234,567');
    await snow(page);
    await showing(page);
    await page.waitForTimeout(1500);
    expect((await colour(page, 765, 305, 160, 30))[0]).toBeLessThan(244);
  });

  test('keeps clear of a header that stays on the screen', async ({ page }) => {
    await page.evaluate(() => {
      const e = document.createElement('header');
      e.id = 'bar';
      e.innerHTML = `<span id="words">${'Words in the header '.repeat(24)}</span>`;
      e.style.cssText = 'position:sticky;top:0;font:20px/30px sans-serif;background:#fff';
      document.getElementById('words')!.removeAttribute('id');
      document.body.prepend(e);
    });
    await snow(page);
    await showing(page);
    for (const y of [300, 900, 1500]) await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(1200);
    let average = 0;
    for (let i = 0; i < 10; i++) {
      average += (await ink(page)).average / 10;
      await page.waitForTimeout(150);
    }
    expect(average).toBeLessThan(0.3);
    await expect(hosts(page)).toHaveCount(1);
  });
});
