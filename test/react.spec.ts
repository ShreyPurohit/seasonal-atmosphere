import { expect } from '@playwright/test';
import type { AtmosphereProps } from '../src/react.js';
import { hosts, ink, least, load, nothingLeft, setMonth, showing, test } from './helpers.js';

declare global {
  interface Window {
    show(name: 'leaves' | 'snow' | 'both' | 'pair' | 'day' | null, props?: Partial<AtmosphereProps>): void;
    showSwitch(name: 'leaves' | 'snow' | 'both', props?: Partial<AtmosphereProps>): void;
    state: string;
    last: { state: string; amount: string };
    showAll(...list: ['leaves' | 'snow', Partial<AtmosphereProps>?][]): void;
  }
}

test.beforeEach(({ page }) => load(page, '/test/react.html'));

test('React: one atmosphere in strict mode, none after unmounting', async ({ page }) => {
  await page.evaluate(() => window.show('leaves'));
  await showing(page);
  await expect(hosts(page)).toHaveCount(1);
  expect((await page.evaluate(() => window.left())).length).toBeGreaterThan(8); // the recorder does see it running
  await page.evaluate(() => window.show(null));
  await nothingLeft(page);
});

for (const name of ['both', 'pair', 'day'] as const) test(`React: rendering again keeps the scene, changing it starts the new one (${name})`, async ({ page }) => {
  await page.evaluate((n) => window.show(n), name);
  await showing(page);
  await page.evaluate(() => document.querySelector('[data-seasonal-atmosphere]')!.setAttribute('data-first', ''));
  for (let i = 0; i < 3; i++) await page.evaluate((n) => window.show(n), name);
  await page.waitForTimeout(200);
  await expect(page.locator('[data-first]')).toHaveCount(1);
  await page.evaluate(() => window.show('snow', { amount: 'light' }));
  await expect(page.locator('[data-first]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Snow' })).toBeVisible();
  await expect(hosts(page)).toHaveCount(1);
  await page.evaluate(() => window.show(null));
  await nothingLeft(page);
});

test('React: a wrong date shows nothing and does not break the page', async ({ page }) => {
  await page.evaluate(() => window.show('leaves', { from: 'September', to: '11-30' }));
  await page.waitForTimeout(300);
  await nothingLeft(page);
  await page.evaluate(() => window.show('leaves')); // a corrected date starts it
  await showing(page);
});

test('React: with two mounted the last one shows, and the other returns when it leaves', async ({ page }) => {
  const button = (name: string) => expect(page.getByRole('button', { name })).toBeVisible();
  await page.evaluate(() => window.showAll(['leaves'], ['snow']));
  await button('Snow');
  await expect(hosts(page)).toHaveCount(1);
  await page.evaluate(() => window.showAll(['leaves', { amount: 'heavy' }], ['snow'])); // a change to the one behind does not bring it forward
  await page.waitForTimeout(300);
  await button('Snow');
  await page.evaluate(() => window.showAll(['leaves', { amount: 'heavy' }]));
  await button('Leaves');
  await showing(page);
  await expect(hosts(page)).toHaveCount(1);
  await page.evaluate(() => window.showAll(['leaves', { amount: 'heavy' }], ['snow']));
  await button('Snow');
  await expect(hosts(page)).toHaveCount(1);
  await page.evaluate(() => { document.querySelector('[data-seasonal-atmosphere]')!.setAttribute('data-first', ''); });
  await page.evaluate(() => window.showAll(['snow'])); // the one behind leaves: nothing starts again
  await page.waitForTimeout(300);
  await expect(page.locator('[data-first]')).toHaveCount(1);
  await page.evaluate(() => window.showAll());
  await nothingLeft(page);
});

for (const winterFirst of [true, false]) {
  test(`React: one component for each season, winter ${winterFirst ? 'first' : 'last'}`, async ({ page }) => {
    await setMonth(page, 1);
    const render = (autumn: { from: string; to: string }) => page.evaluate(([first, dates]) => {
      const winter = ['snow', { from: '12-01', to: '02-28' }] as const, other = ['leaves', dates] as const;
      window.showAll(...(first ? [winter, other] : [other, winter]) as Parameters<typeof window.showAll>);
    }, [winterFirst, autumn] as const);
    await render({ from: '09-22', to: '11-30' });
    await expect(page.getByRole('button', { name: 'Snow' })).toBeVisible();
    await showing(page);
    await expect(hosts(page)).toHaveCount(1);
    await page.evaluate(() => window.showAll(['leaves', { from: '09-22', to: '11-30' }]));
    await nothingLeft(page);
  });
}

test('React: a switch of the site turns it off and on, and follows what really happens', async ({ page }) => {
  const pressed = (on: boolean) => expect(page.locator('#switch')).toHaveAttribute('aria-pressed', String(on));
  await page.evaluate(() => window.showSwitch('leaves'));
  await showing(page);
  await page.locator('#switch').click();
  await expect.poll(async () => (await ink(page)).all).toBe(-1);
  await pressed(false);
  await page.getByRole('button', { name: 'Effects off' }).click(); // the visitor button and the switch agree
  await page.getByRole('radio', { name: 'Leaves' }).check({ force: true });
  await pressed(true);
  await showing(page);
  await page.evaluate(() => window.showSwitch('leaves', { from: '01-01', to: '12-31' }));
  await pressed(true);
});

test('React: with reduced motion the switch starts off, and works', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => window.showSwitch('leaves', { controls: false }));
  await expect(page.locator('#switch')).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(500);
  expect((await ink(page)).all).toBe(-1);
  await page.locator('#switch').click();
  await showing(page);
});

test('React: outside its dates the site hears it, and hears when that ends', async ({ page }) => {
  await setMonth(page, 7);
  await page.evaluate(() => window.showSwitch('leaves', { from: '09-22', to: '11-30' }));
  await expect.poll(() => page.evaluate(() => window.state)).toBe('out-of-season');
  await expect(page.locator('#switch')).toHaveCount(0);
  await page.evaluate(() => window.showSwitch('leaves'));
  await expect(page.locator('#switch')).toHaveAttribute('aria-pressed', 'true');
  await showing(page);
});

test('React: another scene or amount blends in, without an empty moment or a new start', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('seasonal-atmosphere', '{"scene":"leaves","amount":0}'));
  await page.evaluate(() => window.showSwitch('leaves'));
  await expect.poll(() => page.evaluate(() => window.last?.amount)).toBe('light');
  await showing(page);
  await page.waitForTimeout(3000);
  await page.evaluate(() => document.querySelector('[data-seasonal-atmosphere]')!.setAttribute('data-first', ''));
  await page.evaluate(() => window.showSwitch('leaves', { amount: 'heavy' })); // wins over the Light that the visitor chose before
  await expect.poll(() => page.evaluate(() => window.last.amount)).toBe('heavy');
  expect(await least(page, 1800)).toBeGreaterThan(100);
  await page.evaluate(() => window.showSwitch('snow', { amount: 'heavy' }));
  expect(await least(page, 1800)).toBeGreaterThan(100);
  await expect(page.getByRole('button', { name: 'Snow' })).toBeVisible();
  await expect(page.locator('[data-first]')).toHaveCount(1);
});

test('React: a section that is not there yet is reported, and the switch still answers', async ({ page }) => {
  const now = () => page.evaluate(() => window.state);
  await page.evaluate(() => window.showSwitch('leaves', { in: { current: null } }));
  await expect.poll(now).toBe('waiting');
  await page.evaluate(() => window.showSwitch('leaves', { in: '#later' }));
  await expect.poll(now).toBe('waiting');
  await expect(page.locator('#switch')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#switch').click();
  await expect(page.locator('#switch')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#switch').click();
  await expect.poll(now).toBe('waiting');
  await page.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<section id="later" style="height:300px"></section>'));
  await expect.poll(now).toBe('on');
});

test('React: a misspelled prop is named, and a wrong date is not out of season', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  await page.evaluate(() => window.showSwitch('leaves', { ammount: 'heavy' } as any));
  await expect.poll(() => warnings.join()).toContain('"ammount"');
  await page.evaluate(() => window.showSwitch('leaves', { from: '3-20' }));
  await expect.poll(() => page.evaluate(() => window.state)).toBe('stopped');
});
