import { expect, type Page } from '@playwright/test';

import { load, test } from './helpers.js';

test.beforeEach(async ({ page }) => { await load(page); });

const PHOTO = 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'40\' height=\'40\'%3E%3Crect width=\'40\' height=\'40\' fill=\'%2314223c\'/%3E%3C/svg%3E")';
const DARK = 'linear-gradient(160deg, #0b1526, #1d2f52)';

/** How light the page looks at some points, from 0 to 1, in a picture of the screen. */
async function seen(page: Page, points: number[][]) {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([data, at]) => {
    const img = new Image();
    await new Promise((done, fail) => {
      img.onload = done;
      img.onerror = fail;
      img.src = `data:image/png;base64,${data}`;
    });
    const g = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!;
    g.drawImage(img, 0, 0);
    return at.map(([x, y]) => {
      const [r, green, b] = g.getImageData(x, y, 1, 1).data;
      return (r * 0.299 + green * 0.587 + b * 0.114) / 255;
    });
  }, [png, points] as const);
}

/** The same points, as the page reader knows them. */
const read = (page: Page, points: number[][]) => page.evaluate(async (at) => {
  const { readPage } = await import('/dist/page.js' as string);
  const map = readPage(0, innerHeight, false);
  return at.map(([x, y]) => map.light(x, y) as number);
}, points);

test('gradients are read as the browser shows them', async ({ page }) => {
  await page.evaluate(() => {
    document.body.replaceChildren(Object.assign(document.createElement('div'), { id: 'box' }));
    document.body.style.minHeight = '0';
  });
  const points = [[150, 90], [500, 90], [850, 90], [150, 300], [500, 300], [850, 300], [150, 500], [500, 500], [850, 500]];
  for (const background of [
    DARK,
    'linear-gradient(#fff, #000)',
    'linear-gradient(to right, #fff 20%, #123 60%)',
    'linear-gradient(to top left, #fff, #000)',
    'linear-gradient(0.25turn, #000, #fff 300px, #000)',
    'linear-gradient(50grad, #fff, #000)',
    'linear-gradient(1rad, #fff, #000)',
    'linear-gradient(to right in oklab, oklch(0.2 0.04 260), oklch(0.35 0.06 260))',
    'linear-gradient(90deg, #000 0 50%, #fff 50% 100%)',
    'linear-gradient(#fff, transparent), #fff',
    'linear-gradient(to right, transparent, #000), #fff',
    'linear-gradient(rgba(0, 0, 0, .6), rgba(0, 0, 0, .6)), linear-gradient(90deg, #fff, #888)',
    'radial-gradient(#fff, #000)',
    'radial-gradient(circle at 20% 30%, #fff, #000 70%)',
    'radial-gradient(circle closest-side at 400px 250px, #000, #fff)',
    'radial-gradient(500px 200px at center, #000, #fff)',
    'radial-gradient(farthest-side at top right, #456, #fff)',
    'radial-gradient(circle at top, #456, #fff)',
    'radial-gradient(at left 80%, #fff, #000)',
  ]) {
    await page.evaluate((b) => { document.getElementById('box')!.style.cssText = `position:absolute;left:96px;top:60px;width:816px;height:480px;background:${b}`; }, background);
    const real = await seen(page, points), known = await read(page, points);
    for (let i = 0; i < points.length; i++) expect(Math.abs(known[i] - real[i]), `${background} at ${points[i]}: read ${known[i]}, shown ${real[i]}`).toBeLessThan(0.06);
  }
});

test('a gradient behind the whole page is read as the browser shows it', async ({ page }) => {
  const points = [[700, 60], [1100, 350], [700, 680]];
  for (const on of ['body', 'html']) for (const scroll of [0, 900]) {
    await page.evaluate(([where, y]) => {
      document.documentElement.style.background = where === 'html' ? 'linear-gradient(#fff, #000)' : '';
      document.body.style.background = where === 'html' ? 'none' : 'linear-gradient(#fff, #000)';
      scrollTo(0, y);
    }, [on, scroll] as const);
    const real = await seen(page, points), known = await page.evaluate(async (at) => {
      const { readPage } = await import('/dist/page.js' as string);
      const map = readPage(0, document.documentElement.scrollHeight, false);
      return at.map(([x, y]) => map.light(x, y + scrollY) as number);
    }, points);
    for (let i = 0; i < points.length; i++) expect(Math.abs(known[i] - real[i]), `${on}, scrolled ${scroll}, at ${points[i]}`).toBeLessThan(0.06);
  }
});

/** What a scene's tint does to a white mark on the page: 1 is untouched. */
async function mark(page: Page, css: { html?: string; body?: string; section?: string }) {
  await page.evaluate(({ html = '', body = '#fff', section = '' }) => {
    document.documentElement.style.background = html;
    document.body.style.cssText = `min-height:100vh;background:${body}`;
    document.body.innerHTML = '<section><i></i></section>';
    const s = document.querySelector('section')!, i = document.querySelector('i')!;
    s.style.cssText = `height:600px;background:${section}`;
    i.style.cssText = 'position:absolute;left:600px;top:300px;width:6px;height:6px;border:3px solid #fff'; // a border is not read, like a pale line in a drawing
    window.weather = window.start(window.fireflies(), { amount: 'light' });
  }, css);
  await page.waitForTimeout(3000); // fully arrived
  // Only the tint counts here. A firefly that happens to pass would colour the mark too.
  await page.evaluate(() => { document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!.querySelector<HTMLElement>('canvas.air')!.style.visibility = 'hidden'; });
  const [light] = await seen(page, [[601, 301]]);
  await page.evaluate(() => window.weather.stop({ fade: false }));
  return light;
}

for (const [name, css] of Object.entries({
  'a dark gradient on the body': { body: DARK },
  'a dark gradient on the root': { html: DARK, body: 'none' },
  'a dark gradient on a section': { section: DARK },
  'a large picture': { section: `${PHOTO} center / cover` },
  'a large picture over white': { section: `#fff ${PHOTO} center / cover` },
  'a texture without a colour': { section: PHOTO },
})) test(`${name} gets no tint`, async ({ page }) => { expect(await mark(page, css)).toBeGreaterThan(0.99); });

for (const [name, css] of Object.entries({
  'a light gradient': { body: 'linear-gradient(#fff, #f6f8fb)' },
  'a texture on white': { section: `#fff ${PHOTO}` },
  'an icon': { section: `${PHOTO} no-repeat` },
  'a pattern of thin lines': { section: 'linear-gradient(#000 1px, transparent 1px) 0 0 / 24px 24px' },
  'repeated thin lines': { section: 'repeating-linear-gradient(#000 0 1px, transparent 1px 24px)' },
})) test(`a light page with ${name} keeps its tint`, async ({ page }) => { expect(await mark(page, css)).toBeLessThan(0.9); });
