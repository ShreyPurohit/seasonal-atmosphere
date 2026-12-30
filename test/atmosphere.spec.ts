import { expect } from '@playwright/test';
import { begin, hosts, html, ink, load, nothingLeft, setMonth, showing, test } from './helpers.js';

test('shows leaves, then fades out and leaves nothing behind', async ({ page }) => {
  const before = await html(page);
  expect(await page.evaluate(() => window.left())).toEqual([]);
  await begin(page);
  await showing(page);
  expect((await page.evaluate(() => window.left())).length).toBeGreaterThan(8); // the recorder does see it running
  const took = await page.evaluate(async () => { const t = performance.now(); await window.weather.stop(); return performance.now() - t; });
  expect(took).toBeGreaterThan(100); // it faded; it did not vanish
  await nothingLeft(page);
  expect(await html(page)).toBe(before);
});

test('keeps clear of the words', async ({ page }) => {
  await begin(page, { amount: 'heavy' });
  await showing(page);
  for (let i = 0; i < 8; i++) {
    expect((await ink(page)).words).toBeLessThan(26); // a tenth, for a leaf that is just leaving
    await page.waitForTimeout(150);
  }
});

test('removes itself before stop returns when asked not to fade', async ({ page }) => {
  await begin(page);
  await showing(page);
  expect(await page.evaluate(() => { void window.weather.stop({ fade: false }); return [document.querySelectorAll('[data-seasonal-atmosphere]').length, ...window.left()]; })).toEqual([0]);
});

test('can start again and again', async ({ page }) => {
  for (let i = 0; i < 3; i++) {
    await begin(page);
    await showing(page);
    await page.evaluate(() => window.weather.stop({ fade: false }));
    await nothingLeft(page);
  }
});

test('can be stopped while it is still painting', async ({ page }) => {
  await page.evaluate(async () => {
    for (const wait of [0, 5, 30, 60]) {
      const w = window.start(window.leaves());
      await new Promise((r) => setTimeout(r, wait));
      await w.stop();
    }
  });
  await nothingLeft(page);
  await page.waitForTimeout(500);
  await nothingLeft(page); // and it does not come back
});

test('stopping leaves no timer behind, at any moment of the painting', async ({ page }) => {
  const kept = await page.evaluate(async () => {
    const found: string[] = [];
    for (let ms = 0; ms < 60; ms += 2) {
      const weather = window.start([window.leaves(), window.snow()]);
      const until = performance.now() + ms;
      while (performance.now() < until) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
      void weather.stop({ fade: false });
      found.push(...window.left()); // in the same breath, before any timer can run out by itself
    }
    return found;
  });
  expect(kept).toEqual([]);
});

test('starting twice replaces the first', async ({ page }) => {
  await begin(page);
  await showing(page);
  await begin(page);
  await expect(hosts(page)).toHaveCount(1, { timeout: 5000 });
  await showing(page);
  await page.evaluate(() => Promise.all([window.weather.stop(), window.weather.stop()])); // stopping twice is harmless too
  await nothingLeft(page);
});

test('stops at once in a hidden tab, or when the tab is hidden during the fade', async ({ page }) => {
  const hide = (hidden: boolean) => page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await begin(page);
  await showing(page);
  await hide(true);
  expect(await page.evaluate(() => window.left())).not.toContain('requestAnimationFrame'); // paused while unseen
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
  await hide(false);
  await begin(page);
  await showing(page);
  await page.evaluate(() => { void window.weather.stop(); });
  await hide(true);
  await nothingLeft(page);
});

test('respects reduced motion until the visitor turns it on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await begin(page);
  await page.waitForTimeout(400);
  expect((await ink(page)).all).toBe(-1);
  await page.getByRole('button', { name: 'Effects off' }).click();
  await page.getByRole('radio', { name: 'Leaves' }).check({ force: true });
  await showing(page);
  await page.evaluate(() => window.weather.stop()); // with the panel open
  await nothingLeft(page);
});

test('Escape closes the panel after a mouse click too', async ({ page }) => {
  await begin(page);
  const open = page.getByRole('button', { name: 'Leaves' });
  await open.click(); // in Safari a click does not focus a button
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await expect(open).toBeFocused();
});

test('Tab goes from the button into its open panel, from top to bottom', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari only tabs to buttons when its user asks for that');
  await begin(page);
  await page.getByRole('button', { name: 'Leaves' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Leaves' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Medium' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Send a gust' })).toBeFocused();
});

test('Escape closes the panel but leaves the focus alone when it is elsewhere on the page', async ({ page }) => {
  await page.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<input id="field">'));
  await begin(page);
  const open = page.getByRole('button', { name: 'Leaves' });
  await open.click();
  await page.evaluate(() => document.getElementById('field')!.focus());
  await page.keyboard.press('Escape');
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#field')).toBeFocused();
});

test('a switch of the site itself can start a scene in spite of reduced motion, once the visitor asked for it', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await begin(page, { controls: false });
  await page.waitForTimeout(400);
  expect((await ink(page)).all).toBe(-1); // never by itself
  expect(said.join()).toContain('byVisitor');
  await begin(page, { controls: false, byVisitor: true });
  await showing(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(1200);
  expect((await ink(page)).all).toBeGreaterThan(0); // the visitor's own choice stands
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

test('what the visitor asked for wins over a remembered Off', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('seasonal-atmosphere', '{"scene":null,"amount":0}'));
  await begin(page, { byVisitor: true });
  await showing(page);
  await expect(page.getByRole('button', { name: 'Leaves' })).toBeVisible();
});

test('visitor choices work by keyboard and are remembered', async ({ page }) => {
  await begin(page);
  await showing(page);
  const open = page.getByRole('button', { name: 'Leaves' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('radio', { name: 'Leaves' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await ink(page)).all).toBe(-1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Effects off' })).toBeFocused();
  await load(page);
  await begin(page);
  await expect(page.getByRole('button', { name: 'Effects off' })).toBeVisible();
  await page.evaluate(() => window.weather.stop());
  await begin(page, { controls: false }); // nobody could turn it back on, so the old choice does not count
  await showing(page);
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('survives blocked or damaged storage', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('seasonal-atmosphere', '{"scene":"gone","amount":"length"}'));
  await begin(page);
  await showing(page);
  await page.evaluate(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
    return window.weather.stop();
  });
  await begin(page);
  await showing(page);
});

test('waits for the page body', async ({ page }) => {
  await page.evaluate(() => {
    const body = document.body;
    body.remove();
    window.weather = window.start(window.leaves());
    document.documentElement.append(body);
    document.dispatchEvent(new Event('DOMContentLoaded'));
  });
  await showing(page);
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

test('works under strict security rules, and site styles do not leak in', async ({ page }) => {
  await page.route('**/test/page.html', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "style-src 'self'; require-trusted-types-for 'script'" } });
  });
  await load(page);
  await begin(page);
  await showing(page);
  const button = page.getByRole('button', { name: 'Leaves' });
  expect(await button.evaluate((b) => { const s = getComputedStyle(b); return [s.borderTopWidth, s.minHeight, getComputedStyle(b.parentElement!).position]; })).toEqual(['1px', '44px', 'fixed']);
});

test('thins out on a slow device, but not on a 30 Hz screen', async ({ page }) => {
  test.setTimeout(120_000); // it waits for 880 frames, and WebKit draws slowly on GitHub's machines
  // Stands in for the browser's clock: every frame claims to have taken `ms`, however fast it really ran.
  const drawnAfter = (ms: number) => page.evaluate(async (ms) => {
    const real = window.requestAnimationFrame, draw = CanvasRenderingContext2D.prototype.translate;
    let now = performance.now(), frames = 0, drawn = 0;
    window.requestAnimationFrame = (f) => real(() => { frames++; drawn = 0; f((now += ms)); });
    CanvasRenderingContext2D.prototype.translate = function (...a: [number, number]) { drawn++; return draw.apply(this, a); };
    const weather = window.start(window.leaves(), { amount: 'heavy' });
    const until = async (n: number) => { while (frames < n) await new Promise((r) => setTimeout(r, 20)); };
    let early = 0, late = 0; // the most leaves drawn in one frame, early on and later
    await until(65);
    for (let i = 0; i < 10; i++) { early = Math.max(early, drawn); await until(66 + i); }
    await until(420);
    for (let i = 0; i < 20; i++) { late = Math.max(late, drawn); await until(421 + i); }
    await weather.stop({ fade: false });
    window.requestAnimationFrame = real;
    CanvasRenderingContext2D.prototype.translate = draw;
    return late / early;
  }, ms);
  expect(await drawnAfter(33.4)).toBeGreaterThan(0.75);
  expect(await drawnAfter(60)).toBeLessThan(0.65);
});

test('shows nothing in a browser that lacks a feature', async ({ page }) => {
  await page.evaluate(() => { (Element.prototype as any).attachShadow = undefined; });
  await begin(page);
  await nothingLeft(page);
  await page.evaluate(() => window.weather.stop());
});

for (const [name, sky] of [
  ['snow', false], ['snow', true], ['snow', 'evening'], ['petals', false], ['rain', false], ['rain', true], ['rain', 'evening'],
  ['dandelion', false], ['fireflies', false], ['fireflies', 'pale'], ['fireflies', 'evening'],
] as const) {
  test(`${name}${sky ? ` with ${sky === true ? 'its usual' : sky === 'pale' ? 'a pale' : 'an evening'} background` : ''}: keeps clear of the words, stops, and starts again`, async ({ page }) => {
    if (name === 'fireflies' && !sky) await page.evaluate(() => { document.body.style.cssText = 'background:#101a20;color:#eee'; });
    const before = await html(page);
    const go = () => page.evaluate(([n, s]) => { window.weather = window.start(window[n]({ background: s }), { amount: 'heavy' }); }, [name, sky] as const);
    await go();
    await showing(page);
    await expect(hosts(page).locator('.sky')).toHaveCount(sky ? 1 : 0); // the page keeps its colours if the owner asks
    // Averaged over a few seconds, because now and then a fading flake passes. Without the avoidance snow covers about 2%.
    // Rain is so thin that it covers little anyway, but its mask should leave nothing at all.
    let average = 0;
    for (let i = 0; i < 12; i++) {
      average += (await ink(page)).average / 12;
      await page.waitForTimeout(200);
    }
    expect(average).toBeLessThan({ snow: 0.3, petals: 0.1, rain: 0.01, dandelion: 0.1, fireflies: 0.1 }[name]);
    await page.evaluate(() => window.weather.stop());
    await nothingLeft(page);
    expect(await html(page)).toBe(before);
    await go();
    await showing(page);
    await expect(hosts(page).locator('.sky')).toHaveCount(sky ? 1 : 0);
    await page.evaluate(() => window.weather.stop({ fade: false }));
    await nothingLeft(page);
  });
}

test('visitors can switch between all six scenes, and the background goes with its scene', async ({ page }) => {
  await page.evaluate(() => {
    window.weather = window.start([window.snow(), window.petals(), window.leaves(), window.rain({ background: false }), window.dandelion(), window.fireflies()]);
  });
  await showing(page);
  const sky = hosts(page).locator('.sky');
  await expect(hosts(page).locator('canvas:not([aria-hidden=true])')).toHaveCount(0); // decoration, to a screen reader
  await expect(sky).toBeVisible();
  await page.getByRole('button', { name: 'Snow' }).click();
  // every name fits its button, also in a wide font
  for (const font of ['', 'bold 16px Verdana, "DejaVu Sans", sans-serif']) {
    expect(await hosts(page).evaluate((host, f) => {
      const box = host.shadowRoot!.querySelector<HTMLElement>('.box')!, panel = box.querySelector('.panel')!.getBoundingClientRect();
      box.style.font = f;
      return [...box.querySelectorAll<HTMLElement>('label span')].filter((s) => s.scrollWidth > s.clientWidth || s.getBoundingClientRect().right > panel.right - 8).map((s) => s.textContent);
    }, font)).toEqual([]);
  }
  for (const next of ['Petals', 'Leaves', 'Rain', 'Dandelion', 'Fireflies', 'Snow']) {
    await page.getByRole('radio', { name: next }).check({ force: true });
    await expect(page.getByRole('button', { name: next })).toBeVisible();
    await expect(sky.filter({ visible: true })).toHaveCount(next === 'Snow' || next === 'Fireflies' ? 1 : 0, { timeout: 10_000 });
    await showing(page);
  }
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

test('light pages are tinted unless the owner says no, each background has its own colour, and the same options give the same scene', async ({ page }) => {
  const tint = (name: 'snow' | 'rain' | 'fireflies', background?: boolean | 'pale' | 'evening') => page.evaluate(async ([n, s]) => {
    const weather = window.start(s === undefined ? window[n]() : window[n]({ background: s }));
    const root = document.querySelector('[data-seasonal-atmosphere]')!.shadowRoot!;
    let c: HTMLCanvasElement | null = null;
    while (!(c = root.querySelector<HTMLCanvasElement>('.sky canvas'))) await new Promise((r) => setTimeout(r, 30));
    let colour = '';
    while (!colour || colour === '255,255,255') { // it fades in
      await new Promise((r) => setTimeout(r, 700));
      colour = [...c.getContext('2d')!.getImageData(c.width * 0.8, 40, 1, 1).data].slice(0, 3).join();
    }
    await weather.stop({ fade: false });
    return colour;
  }, [name, background] as const);
  expect(await tint('snow')).toBe('222,236,250');
  expect(await tint('rain')).toBe('214,221,228');
  expect(await tint('fireflies')).toBe('203,206,238');
  expect(await tint('snow', 'evening')).toBe('203,206,238');
  expect(await tint('rain', 'evening')).toBe('193,203,217');
  expect(await tint('fireflies', 'pale')).toBe('221,224,246');
  // React compares scenes, so a new one on every render would start it all again.
  expect(await page.evaluate(() => (['snow', 'rain', 'fireflies'] as const).map((n) => {
    const s = window[n];
    return [s() === s({ background: true }), s() === s({ background: n === 'fireflies' ? 'evening' : 'pale' }), new Set([s({ background: false }), s({ background: 'pale' }), s({ background: 'evening' })]).size === 3];
  }).flat().every(Boolean) && window.dandelion() === window.dandelion())).toBe(true);
  await nothingLeft(page);
});

test('fireflies show nothing on a white page without a background, and go dark in a gust', async ({ page }) => {
  await page.evaluate(() => { window.weather = window.start(window.fireflies({ background: false }), { amount: 'heavy' }); });
  await expect.poll(async () => (await ink(page)).all, { timeout: 15_000 }).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(300);
    expect((await ink(page)).all).toBe(0);
  }
  await page.evaluate(async () => {
    await window.weather.stop({ fade: false });
    document.body.style.background = '#101a20';
    window.weather = window.start(window.fireflies({ background: false }), { amount: 'heavy' });
  });
  await showing(page);
  await page.waitForTimeout(1500);
  const before = (await ink(page)).all;
  await page.getByRole('button', { name: 'Fireflies' }).click();
  await page.getByRole('button', { name: 'Send a gust' }).click();
  await expect.poll(async () => (await ink(page)).all, { intervals: [100], timeout: 4000 }).toBeLessThan(before * 0.25);
  await expect.poll(async () => (await ink(page)).all, { timeout: 15_000 }).toBeGreaterThan(300); // and they return
});

test('the background tints white paper, and leaves dark letters and pictures alone', async ({ page }) => {
  await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 120, height: 120 });
    c.style.cssText = 'position:absolute;left:700px;top:60px';
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:700px;top:260px;width:120px;height:120px;background:#111';
    const button = Object.assign(document.createElement('button'), { textContent: 'A plain button' });
    button.style.cssText = 'position:absolute;left:900px;top:260px;width:200px;height:120px;border:0;background:none;color:#222';
    const add = (tag: string, css: string, text = '') => {
      const e = Object.assign(document.createElement(tag), { textContent: text });
      e.style.cssText = `position:absolute;box-sizing:border-box;margin:0;${css}`;
      document.body.append(e);
      return e;
    };
    add('div', 'left:900px;top:420px;width:200px;height:40px;padding:8px;background:#0b1c24;color:#b7c8d0', 'Grey words on a dark box');
    add('p', 'left:900px;top:560px;width:200px;color:#888', 'Weak grey words on white');
    (add('input', 'left:700px;top:440px') as HTMLInputElement).type = 'checkbox';
    document.body.append(c, box, button);
  });
  /** The most common colour in a square of the page as it is shown. */
  const colour = async (x: number, y: number) => {
    const png = (await page.screenshot({ clip: { x, y, width: 40, height: 40 } })).toString('base64');
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const g = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, 40, 40).data, seen = new Map<string, number>();
      for (let i = 0; i < d.length; i += 4) {
        const key = `${d[i]},${d[i + 1]},${d[i + 2]}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      return [...seen].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
    }, png);
  };
  await page.evaluate(() => { window.weather = window.start(window.snow(), { amount: 'light' }); });
  await showing(page);
  await page.waitForTimeout(3000); // fully arrived
  const [r, g, b] = await colour(1000, 60);
  expect(r).toBeLessThan(240);
  expect(b).toBeGreaterThan(g);
  expect(g).toBeGreaterThan(r);
  expect(await colour(740, 100)).toEqual([255, 255, 255]);
  expect(Math.max(...(await colour(740, 300)))).toBeLessThanOrEqual(17);
  expect((await colour(910, 265))[0]).toBeLessThan(240); // no white glow around readable buttons
  expect((await colour(930, 462))[0]).toBeLessThan(240); // nor around readable words on a dark box
  expect((await colour(718, 430))[0]).toBeLessThan(240); // nor around a tick box
  expect((await colour(930, 550))[0]).toBeGreaterThan(245); // but weak words keep their white paper
  await page.evaluate(() => window.weather.stop());
  expect(await colour(1000, 60)).toEqual([255, 255, 255]);
});

test('gets along with a page that watches its own size', async ({ page }) => {
  await begin(page);
  await showing(page);
  await page.evaluate(async () => { // like a sticky header that tells the page how tall it is
    const bar = document.body.appendChild(document.createElement('header'));
    const seen = new ResizeObserver(() => { document.body.style.minHeight = `${3000 + bar.offsetHeight * 3}px`; });
    seen.observe(bar);
    for (let i = 1; i < 8; i++) {
      bar.style.height = `${i * 20}px`;
      await new Promise((r) => setTimeout(r, 60));
    }
    seen.disconnect();
  }); // Safari's engine used to report "ResizeObserver loop…", and any page error fails these tests
});

for (const how of ['opens', 'grows'] as const) test(`keeps clear of words that move when something above them ${how}`, async ({ page }) => {
  await page.evaluate(() => {
    const more = document.createElement('details');
    more.innerHTML = '<summary>More</summary><div style="height:260px"></div>';
    document.getElementById('words')!.before(more);
  });
  await begin(page, { amount: 'heavy' });
  await showing(page);
  await page.waitForTimeout(500);
  await page.evaluate((opens) => { // no new content, no scrolling
    if (opens) document.querySelector('details')!.open = true; // the page is tall enough already, so its height stays the same
    else document.body.style.paddingTop = '280px';
  }, how === 'opens');
  await page.waitForTimeout(1800);
  let average = 0;
  for (let i = 0; i < 12; i++) {
    average += (await ink(page)).average / 12;
    await page.waitForTimeout(200);
  }
  expect(average).toBeLessThan(0.1);
});

test('keeps clear of new words when a single-page site changes page', async ({ page }) => {
  await page.evaluate(() => {
    const p = document.getElementById('words')!;
    p.style.cssText = 'position:absolute;margin:0;left:60px;top:200px';
  });
  await begin(page, { amount: 'heavy' });
  await showing(page);
  await page.evaluate(() => { // the height of the page stays the same, and nothing scrolls
    const old = document.getElementById('words')!, next = old.cloneNode(true) as HTMLElement;
    next.style.left = '700px';
    old.replaceWith(next);
  });
  await page.waitForTimeout(1200);
  let average = 0;
  for (let i = 0; i < 12; i++) {
    average += (await ink(page)).average / 12;
    await page.waitForTimeout(200);
  }
  expect(average).toBeLessThan(0.1);
});

for (const [today, from, to, shown] of [
  ['2026-09-22T00:05:00', '09-22', '11-30', true],
  ['2026-11-30T23:55:00', '09-22', '11-30', true],
  ['2026-12-01T00:05:00', '09-22', '11-30', false],
  ['2027-01-15T12:00:00', '12-01', '02-29', true], // over the new year, to the end of February in any year
  ['2027-03-01T12:00:00', '12-01', '02-29', false],
  ['2028-02-29T12:00:00', '12-01', '02-29', true], // a leap year
  ['2026-12-20T12:00:00', '12-01', undefined, true],
  ['2026-12-20T12:00:00', undefined, '02-28', false],
  ['2026-10-01T12:00:00', '22-09', '11-30', false], // a mistake shows nothing, and says so
] as const) {
  test(`dates: ${today.slice(5, 10)} is ${shown ? 'inside' : 'outside'} ${from} to ${to}`, async ({ browser }) => {
    test.skip(test.info().project.name !== 'chromium', 'plain date arithmetic, the same everywhere');
    // Fourteen hours ahead of UTC, so a date read in UTC would be the day before.
    const page = await browser.newPage({ timezoneId: 'Pacific/Kiritimati' });
    const warnings: string[] = [];
    page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
    await page.clock.setFixedTime(new Date(`${today}+14:00`));
    await load(page);
    await begin(page, { from, to });
    await expect(hosts(page)).toHaveCount(shown ? 1 : 0);
    expect(warnings.filter((w) => w.includes('seasonal-atmosphere')).length).toBe(from === '22-09' ? 1 : 0);
    await page.evaluate(() => window.weather.stop()); // harmless when there is nothing
    await page.close();
  });
}

test('outside its dates it adds nothing at all, and leaves alone what is running', async ({ page }) => {
  await setMonth(page, 7);
  await begin(page, { from: '09-22', to: '11-30' });
  await nothingLeft(page);
  await begin(page);
  await showing(page);
  await page.evaluate(() => { document.querySelector('[data-seasonal-atmosphere]')!.setAttribute('data-first', ''); });
  await page.evaluate(() => window.start(window.snow(), { from: '09-22', to: '11-30' }).stop()); // stopping what never started is harmless too
  await page.waitForTimeout(1600); // longer than a fade
  await expect(page.locator('[data-first]')).toHaveCount(1);
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
});

test('one line for each season: the order does not matter', async ({ page }) => {
  await setMonth(page, 1);
  for (const winterFirst of [true, false]) {
    await page.evaluate((first) => {
      const winter = () => window.start(window.snow(), { from: '12-01', to: '02-28' });
      const spring = () => window.start(window.petals(), { from: '03-20', to: '05-10' });
      const both = first ? [winter(), spring()] : [spring(), winter()];
      window.weather = both[first ? 0 : 1];
    }, winterFirst);
    await expect(page.getByRole('button', { name: 'Snow' })).toBeVisible();
    await showing(page);
    await expect(hosts(page)).toHaveCount(1);
    await page.evaluate(() => window.weather.stop({ fade: false }));
    await nothingLeft(page);
  }
});

test('the same scene twice in a list counts once, and says so', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('seasonal-atmosphere')) warnings.push(m.text()); });
  await page.evaluate(() => { window.weather = window.start([window.snow(), window.snow({ background: 'evening' }), window.petals()]); });
  await page.getByRole('button', { name: 'Snow' }).click();
  await expect(page.getByRole('radio', { name: 'Snow' })).toHaveCount(1);
  await expect(page.getByRole('radio', { name: 'Snow' })).toBeChecked();
  await page.getByRole('radio', { name: 'Petals' }).check({ force: true });
  await expect(page.getByRole('button', { name: 'Petals' })).toBeVisible();
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain('Snow');
});

test('two copies of the package share one atmosphere', async ({ page }) => {
  await begin(page);
  await showing(page);
  await page.evaluate(async () => {
    const copy = '/dist/engine.js?copy=2', first = window.weather;
    window.weather = ((await import(copy)) as { start: typeof window.start }).start(window.snow());
    await first.stop(); // the replaced one must not take the new one with it
  });
  await showing(page);
  await expect(hosts(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Snow' })).toBeVisible();
  await begin(page); // and back to the first copy
  await expect(hosts(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Leaves' })).toBeVisible();
  await page.evaluate(() => window.weather.stop());
  await nothingLeft(page);
  expect(await page.evaluate(() => Object.getOwnPropertySymbols(window).filter((s) => s.description === 'seasonal-atmosphere').length)).toBe(0);
});

for (const position of ['sticky', 'fixed'] as const) {
  test(`a ${position} header keeps its tint while something dark passes under it`, async ({ page, hasTouch }) => {
    test.skip(hasTouch, 'there the tint lies on the page itself, so a header takes the tint of what is under it');
    await page.evaluate((how) => {
      const bar = document.createElement('header'), dark = document.createElement('div');
      bar.style.cssText = `position:${how};top:0;left:0;width:100%;height:80px;background:#fff;z-index:2`;
      dark.style.cssText = 'position:absolute;left:700px;top:300px;width:400px;height:600px;background:#0b1c24';
      document.body.prepend(bar);
      document.body.append(dark);
      scrollTo(0, 500);
      window.weather = window.start(window.snow(), { amount: 'light' });
    }, position);
    await showing(page);
    await page.waitForTimeout(3200); // fully arrived
    const light = await page.evaluate(async (data) => { // the middle one of the lightness values over the dark part, and beside it
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const g = Object.assign(document.createElement('canvas'), { width: 1200, height: 80 }).getContext('2d')!;
      g.drawImage(img, 0, 0);
      return [800, 300].map((x) => [...g.getImageData(x, 20, 200, 40).data].filter((_, i) => i % 4 === 0).sort((a, b) => a - b)[4000]);
    }, (await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 80 } })).toString('base64'));
    expect(light[1]).toBeLessThan(240);
    expect(Math.abs(light[0] - light[1])).toBeLessThan(6);
  });
}
