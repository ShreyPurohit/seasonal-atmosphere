import { expect } from '@playwright/test';
import type { AtmosphereProps } from '../src/react.js';
import { hosts, load, nothingLeft, showing, test } from './helpers.js';

declare global {
  interface Window { show(name: 'leaves' | 'snow' | 'both' | null, props?: Partial<AtmosphereProps>): void }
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

test('React: rendering again keeps the scene, changing it starts the new one', async ({ page }) => {
  await page.evaluate(() => window.show('both'));
  await showing(page);
  await page.evaluate(() => document.querySelector('[data-seasonal-atmosphere]')!.setAttribute('data-first', ''));
  for (let i = 0; i < 3; i++) await page.evaluate(() => window.show('both'));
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
