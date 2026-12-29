import { expect } from '@playwright/test';
import type { AtmosphereProps } from '../src/react.js';
import { hosts, load, nothingLeft, setMonth, showing, test } from './helpers.js';

declare global {
  interface Window {
    show(name: 'leaves' | 'snow' | 'both' | 'pair' | 'day' | null, props?: Partial<AtmosphereProps>): void;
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
