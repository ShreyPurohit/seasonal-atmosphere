# Seasonal Atmosphere

Give your website a season, with a few lines of code.

Snow, blossom petals, autumn leaves or rain fall over the page as if they belong there. They keep clear of your words and change their shading over light and dark sections. Visitors can play with them, turn them down or switch them off.

**[Try all four scenes](https://shreypurohit.github.io/seasonal-atmosphere/)** in your browser.

![Four pages, one with each scene: snow on a dark page, petals on a white page, leaves on a white page and rain on a dark page](https://raw.githubusercontent.com/ShreyPurohit/seasonal-atmosphere/main/docs/scenes.jpg)

```sh
npm install seasonal-atmosphere
```

```js
import { start } from 'seasonal-atmosphere';
import { leaves } from 'seasonal-atmosphere/leaves';

start(leaves());
```

Run it once, in the browser. It needs a build tool such as Vite, webpack or Next.js. Your site includes only the scenes you import, and with one scene that adds 10 to 11 KB of compressed JavaScript.

To take it away again, keep what `start` returns:

```js
import { start } from 'seasonal-atmosphere';
import { leaves } from 'seasonal-atmosphere/leaves';

const weather = start(leaves());

export async function clearWeather() {
  await weather.stop(); // fades out, then removes everything
}

export function clearWeatherNow() {
  weather.stop({ fade: false }); // removes everything at once
}
```

## React and Next.js

Put this in a file of its own, such as `app/season.tsx`:

```jsx
'use client';
import { Atmosphere } from 'seasonal-atmosphere/react';
import { leaves } from 'seasonal-atmosphere/leaves';

export const Season = () => <Atmosphere scene={leaves()} from="09-22" to="11-30" />;
```

Then place `<Season />` in your layout. It stays while visitors move between pages, and keeps clear of the words on each one. To have it on one page only, place it in that page.

- In Next.js the `'use client'` file is needed. Using `<Atmosphere>` directly in a server page or layout stops with "Functions cannot be passed directly to Client Components".
- It takes the same options as `start`, as props. For several scenes, pass a list: `scene={[leaves(), petals()]}`.
- It works with React 18 and 19. React is not needed for `start`.

## Scenes

| Scene | Use it on | Good to know |
| --- | --- | --- |
| `petals()` | Any page | The safest choice for white pages |
| `leaves()` | Any page | Warm colours compete with yellow buttons and black-and-white photos |
| `snow()` | Dark pages and photos | On white pages use `snow({ sky: true })`, or the flakes look like water drops |
| `rain()` | Dark pages | On white, text-led pages use `rain({ sky: true })`. Leave the sky off for galleries, shops, and warm or cream brands |

`sky` lays a pale tint over light parts of the page: blue for snow, grey for rain. Text stays dark, and photos and dark sections keep their colours. It is off unless you ask for it.

To let visitors choose, pass several scenes. The first one shows:

```js
import { start } from 'seasonal-atmosphere';
import { petals } from 'seasonal-atmosphere/petals';
import { snow } from 'seasonal-atmosphere/snow';

start([snow({ sky: true }), petals()]);
```

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `amount` | `'medium'` | `'light'`, `'medium'` or `'heavy'` |
| `controls` | `true` | A small visitor button for amount, a gust, and off, and for the scene if you pass several. If you turn it off, give visitors another way to stop the scene |
| `remember` | `true` | Keeps the visitor's choice in their own browser. Ignored when `controls` is off |
| `from`, `to` | All year | First and last day to show anything, as month and day: `from: '12-01', to: '02-28'` |

**Dates** repeat every year and use the visitor's own calendar. Both days count, and a range can run over the new year. With only one of them, the range runs from 1 January or to 31 December. They are checked when the scene starts, so a page left open does not change at midnight. A date in the wrong format shows nothing and leaves a warning in the console.

## What it does to your page

- It adds one element at the end of `<body>`. Its layers lie over your page, with a `z-index` from 39 to 45, and never make the page longer. Clicks pass through them, apart from its own button.
- It reads the position and colours of your content so that it can fade out near words, buttons and form fields. Nothing is sent anywhere.
- There is one atmosphere per page. Calling `start` again replaces it.
- Moving the pointer stirs the air, and a click or tap on an empty spot sends a puff.
- On touch screens it moves with the page while you scroll, so it does not trail behind your finger. With a mouse, nearer pieces move more than far ones.
- It pauses while the tab is hidden, and draws fewer particles on slow devices.
- After `stop`, only a visitor's saved choice stays, under `seasonal-atmosphere` in local storage.
- On a server, `start` does nothing.

## Accessibility

- Visitors whose device asks for reduced motion see nothing unless they turn it on.
- The visitor button works with a keyboard, and `Escape` closes its panel.
- The button sits in the bottom right corner. If your footer has text or links there, leave about 70 px of space below them.
- The falling pieces are hidden from screen readers. It has not been tested with one yet.
- If you set `controls: false`, give visitors your own way to stop it.

## Matching your site

To match the button to your site, set any of these CSS variables: `--atmosphere-text`, `--atmosphere-surface`, `--atmosphere-border`, `--atmosphere-accent`, `--atmosphere-on-accent`, `--atmosphere-focus`.

## What it does not do

- It covers the whole page. It cannot run inside one section.
- There are no settings for colours or wind. The scenes adapt to your page.
- It does not choose a season, or follow the weather. You choose the scene and the dates.

## Browsers

Tested in the Chromium, Firefox and WebKit engines, with React 18 and 19, and in Next.js 16. All four scenes were also checked by hand in Chrome on an Android phone. Not yet tested on an iPhone, or in Safari or Edge themselves. In a browser that lacks something it needs, it shows nothing.

## Working on it

```sh
npm install
npm run build
npm run demo   # http://localhost:4190
npm test       # Chromium, Firefox and WebKit
```

The demo uses the built package, so build again after a change.

The tests need Playwright's browsers: run `npx playwright install` once, or set `CHROMIUM_PATH` to a Chromium you already have.

## Licence

MIT. See [LICENSE](LICENSE).
