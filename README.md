# Seasonal Atmosphere

Bring your website to life, season by season.

With a few lines of code, snow, rain, blossom petals, autumn leaves, dandelion seeds or fireflies move over the page as if they belong there. They keep clear of your words and change their shading over light and dark sections. They can cover the whole page or stay in one section. Visitors can play with them, turn them down or switch them off.

It works in plain JavaScript and in any framework, with examples for [React and Next.js](#react-and-nextjs), and for [Vue, Svelte and Angular](#vue-svelte-and-angular).

**[Try all six scenes](https://shreypurohit.github.io/seasonal-atmosphere/)** in your browser.

![Six pages, one with each scene: petals, leaves and dandelion seeds on white pages, and snow, rain and fireflies on dark ones](https://raw.githubusercontent.com/ShreyPurohit/seasonal-atmosphere/main/docs/scenes.jpg)

```sh
npm install seasonal-atmosphere
```

```js
import { start } from 'seasonal-atmosphere';
import { leaves } from 'seasonal-atmosphere/leaves';

start(leaves());
```

Run it once, in the browser. This is for sites with a build tool such as Vite, webpack or Next.js. For others, see [without a build tool](#without-a-build-tool). Your site includes only the scenes you import, and with one scene that adds 17 to 19 KB of compressed JavaScript.

**On light pages, snow, rain and fireflies also tint your background.** Turn that off with [`background: false`](#background).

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

For several seasons, add one component for each, with its own dates.

- In Next.js the `'use client'` file is needed. Using `<Atmosphere>` directly in a server page or layout stops with "Functions cannot be passed directly to Client Components".
- One shows at a time in each place: the last one mounted that is within its dates. When it is removed, the one before it returns.
- It takes the same options as `start`, as props. For several scenes, pass a list: `scene={[leaves(), petals()]}`.
- It works with React 18 and 19. React is not needed for `start`.

## Vue, Svelte and Angular

`start` is plain JavaScript, so it works in any framework. Call it once the component is on the page, and stop it when the component goes. On a server it does nothing. Put the component in your layout to keep the scene while visitors move between pages, or in one page to have it only there.

**Vue and Nuxt**

```vue
<script setup>
import { onMounted, onUnmounted } from 'vue';
import { start } from 'seasonal-atmosphere';
import { snow } from 'seasonal-atmosphere/snow';

let weather;
onMounted(() => (weather = start(snow(), { in: '#hero' })));
onUnmounted(() => weather.stop());
</script>

<template>
  <section id="hero"><h1>Welcome</h1></section>
</template>
```

**Svelte and SvelteKit**

```svelte
<script>
  import { onMount } from 'svelte';
  import { start } from 'seasonal-atmosphere';
  import { snow } from 'seasonal-atmosphere/snow';

  onMount(() => {
    const weather = start(snow(), { in: '#hero' });
    return () => weather.stop();
  });
</script>

<section id="hero"><h1>Welcome</h1></section>
```

**Angular**

```ts
import { afterNextRender, Component, DestroyRef, inject } from '@angular/core';
import { start } from 'seasonal-atmosphere';
import { snow } from 'seasonal-atmosphere/snow';

@Component({
  selector: 'app-hero',
  template: '<section id="hero"><h1>Welcome</h1></section>',
})
export class Hero {
  constructor() {
    const gone = inject(DestroyRef);
    afterNextRender(() => {
      const weather = start(snow(), { in: '#hero' });
      gone.onDestroy(() => weather.stop());
    });
  }
}
```

For the whole page, leave out `in`.

## Without a build tool

Load it as a module, in any page. Always name the version:

```html
<script type="module">
  import { start } from 'https://cdn.jsdelivr.net/npm/seasonal-atmosphere@0.5.3/dist/index.js';
  import { snow } from 'https://cdn.jsdelivr.net/npm/seasonal-atmosphere@0.5.3/dist/snow.js';

  start(snow());
</script>
```

To host it yourself, copy the package's `dist` folder to your site and import from there. Keep the whole folder together. The browser then loads about 14 small files, 33 KB compressed, since nothing bundles them.

## Scenes

These work on any page:

| Scene | What you see | Good to know |
| --- | --- | --- |
| `petals()` | Blossom petals, turning as they fall | The safest choice for white pages |
| `leaves()` | Autumn leaves | Warm colours compete with yellow buttons and black-and-white photos |
| `dandelion()` | A few seeds hanging from their parachutes | They rise when the air moves, so try a click |

These look best on dark pages. On light ones they tint the background, so that they show up:

| Scene | What you see | Good to know |
| --- | --- | --- |
| `snow()` | Soft flakes | `snow({ background: 'evening' })` shows the flakes best on white |
| `rain()` | Fine, slanted rain | Turn the background off for galleries, shops, and warm or cream brands |
| `fireflies()` | A few lights that glow and fade, and go dark in a gust | With the background off they only show on dark parts of a page |

### Background

> [!IMPORTANT]
> **Snow, rain and fireflies change how a light background looks.** While they run, white and light areas turn blue, grey or lavender. To keep your own colour, use `snow({ background: false })`.

| `background` | Snow | Rain | Fireflies |
| --- | --- | --- | --- |
| `true` (default) | Pale | Pale | Evening |
| `'pale'` | Light blue | Light grey | Light lavender |
| `'evening'` | Lavender | Blue-grey | Lavender |
| `false` | Your own colour | Your own colour | Your own colour |

- Your CSS is not changed. The tint is a layer over the page, so the browser's inspector still shows your own colours.
- It goes when the scene stops, or when a visitor turns it off.
- Dark sections and photos keep their colours, also dark gradients. The brightness of a picture in CSS cannot be read, so a large one gets no tint. If you show one with `no-repeat` at its own size, or as a small pattern, give it a `background-color` that matches it. Do the same when the background is drawn with `::before` or `::after`, which are not read. A strong colour, such as a bright red, can turn a little darker. If your site has a light and a dark theme, only the light one is tinted.
- Dark text stays readable, and the tint keeps away from text that is already faint.

To let visitors choose, pass several scenes. The first one shows:

```js
import { start } from 'seasonal-atmosphere';
import { petals } from 'seasonal-atmosphere/petals';
import { snow } from 'seasonal-atmosphere/snow';

start([snow(), petals()]);
```

Each scene can be in the list once.

For one scene in each season, call `start` once for each. Outside its dates a call changes nothing, so the order does not matter:

```js
start(snow(), { from: '12-01', to: '02-29' }); // 29 February counts in leap years only
start(petals(), { from: '03-20', to: '05-10' });
```

### Two or more at once

A list lets visitors choose one scene. To show scenes at the same time, use `together`:

```js
import { start } from 'seasonal-atmosphere';
import { fireflies } from 'seasonal-atmosphere/fireflies';
import { snow } from 'seasonal-atmosphere/snow';
import { together } from 'seasonal-atmosphere/together';

start(together(snow(), fireflies()));
```

The result is a scene like any other. It works in React, and as one of the choices in a list: `start([together(snow(), fireflies()), petals()])`.

- Any scenes can go together. Something that falls and something that floats is a good place to start.
- Each scene has a little less in the air than it has alone, so the page does not get crowded. `amount` changes all of them.
- There is one background tint: that of the first scene that has one. To keep your own colour, turn it off in every scene that tints: `together(snow({ background: false }), fireflies({ background: false }))`.
- Visitors see one choice, such as "Snow + Fireflies".
- Two scenes are plenty for most pages, and lighter on phones than three or more.

### Through the day

To change the scene with the time of day, use `byHour`:

```js
import { start } from 'seasonal-atmosphere';
import { byHour } from 'seasonal-atmosphere/by-hour';
import { fireflies } from 'seasonal-atmosphere/fireflies';
import { petals } from 'seasonal-atmosphere/petals';
import { together } from 'seasonal-atmosphere/together';

start(byHour({
  6: petals(),
  9: null, // nothing during the working day
  18: together(petals(), fireflies()),
  22: fireflies(), // through the night, until 6
}));
```

- Each scene starts at its hour, a whole number from 0 to 23, and lasts until the next one. The last one runs on past midnight.
- It uses the visitor's own clock, and changes while the page is open. One scene melts into the next over six seconds.
- `null` shows nothing. If there is no other scene to choose, the visitor button goes too, until the next scene comes.
- A visitor who turned it off is left alone.
- The result is a scene like any other, for React, with dates, or as one of the choices in a list. Only `together` cannot take it: put `together` inside `byHour`, as above.
- To see one hour while you build, start its scene by itself. The [demo](https://shreypurohit.github.io/seasonal-atmosphere/) plays a whole day in a minute.

### In one section

To keep a scene inside one part of the page, name it with `in`:

```js
import { start } from 'seasonal-atmosphere';
import { petals } from 'seasonal-atmosphere/petals';
import { snow } from 'seasonal-atmosphere/snow';

start(snow(), { in: '#winter' });
start(petals(), { in: '#spring' });
```

- `in` takes a CSS selector or an element. A selector means the first element that it matches.
- Each element can have a scene of its own, with its own options and dates. Starting again in the same element replaces what runs there.
- If the element is not on the page yet, the scene waits for it. When a single-page site changes page, a selector finds the next match.
- One visitor button works for all of them. It turns everything on or off, and changes the amount everywhere. Visitors choose between scenes only where a single one runs.
- What falls comes and goes gently at the top and bottom of the element. A background tint fills the element and stops at its edge, round corners included.
- A scene rests while its element is far off the screen. Several on the screen at once cost more than one, so two or three are plenty.
- Inside a box that scrolls by itself, such as a carousel, the scene is cut off where the element is. It can trail a little while that box scrolls.
- A scene lies on top of the page, so it also shows over a sticky header while its section passes underneath. Give the header a `z-index` above 45 to keep it clear.
- A scene over the whole page still covers every section, so use one or the other.

In React, `in` also takes a ref: `<Atmosphere scene={snow()} in={hero} />`. A ref is looked at whenever the component that holds `<Atmosphere>` renders. For an element that comes and goes elsewhere, use a selector.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `amount` | `'medium'` | `'light'`, `'medium'` or `'heavy'` |
| `controls` | `true` | A small visitor button for amount, a gust, and off, and for the scene if you pass several. `'left'` puts it on the left. If you turn it off, give visitors [a switch of your own](#a-switch-of-your-own) |
| `remember` | `true` | Keeps the visitor's choice in their own browser. With `controls: false` it is off, unless you set it |
| `in` | The whole page | Keeps the scene inside [one section](#in-one-section): a CSS selector or an element |
| `from`, `to` | All year | First and last day to show anything, as month and day: `from: '12-01', to: '02-29'` |
| `on` | `true` | `false` starts it switched off, until you call `turnOn` or a visitor turns it on |
| `onChange` | None | A function that hears when something else shows than you asked for, or when that changes: `({ state, amount }) => …` |

**Dates** repeat every year and use the visitor's own calendar. Both days count, and a range can run over the new year. With only one of them, the range runs from 1 January or to 31 December. They are checked when the scene starts, so a page left open does not change season at midnight. For the end of February write `02-29`, or nothing shows on that day in a leap year. A date in the wrong format shows nothing and leaves a warning in the console.

## Control it from your own code

`start` returns a handle:

| | |
| --- | --- |
| `turnOn()`, `turnOff()` | For a switch of your own. After `turnOff` it can come back |
| `change({ scene, amount })` | Another scene, another amount, or both. One blends into the other. It goes before what the visitor chose earlier, until the scene starts anew |
| `state`, `amount` | What it does at the moment |
| `stop()` | Removes it for good |

`state` is one of these:

- `'on'`: it shows, or is about to.
- `'off'`: a visitor or your site turned it off, or the device asks for less motion.
- `'waiting'`: the element that `in` names is not on the page.
- `'out-of-season'`: today is outside its dates.
- `'stopped'`: it was stopped, or could not start.

### A switch of your own

On a device that asks for less motion, only `turnOn` shows the scene. So call it when a visitor asks for it, not when the page loads:

```js
import { start } from 'seasonal-atmosphere';
import { snow } from 'seasonal-atmosphere/snow';

const button = document.querySelector('#snow-switch');
const weather = start(snow(), { from: '12-01', to: '02-29', controls: false, remember: true, onChange: update });

function update() {
  button.hidden = ['out-of-season', 'stopped'].includes(weather.state);
  button.setAttribute('aria-pressed', weather.state !== 'off');
}
update();

button.addEventListener('click', () => {
  if (weather.state === 'off') weather.turnOn();
  else weather.turnOff();
});
```

`remember: true` keeps the choice for the next visit. Leave it out to start afresh on every page. There is one remembered choice for all scenes on your site, and the visitor button uses the same one. Other open tabs of your site follow it too.

In React, use the `on` prop. A change from `false` to `true` counts as the visitor asking for it, so connect it to a switch, not to something like an open menu. `scene` and `amount` can change at any time too:

```jsx
'use client';
import { useState } from 'react';
import { Atmosphere } from 'seasonal-atmosphere/react';
import { snow } from 'seasonal-atmosphere/snow';

export function SnowSwitch() {
  const [state, setState] = useState('on');
  return (
    <>
      <Atmosphere scene={snow()} controls={false} remember on={state !== 'off'} onChange={(now) => setState(now.state)} />
      {state !== 'out-of-season' && state !== 'stopped' && (
        <button aria-pressed={state !== 'off'} onClick={() => setState(state === 'off' ? 'on' : 'off')}>Snow</button>
      )}
    </>
  );
}
```

## When nothing shows

Look in the browser's console:

- A misspelled option or a value that does not fit leaves a warning.
- If nothing on the page matches `in`, a note says so. That may be right, when only some pages have the element, or it may be a typing mistake.
- On your own computer, a note also says when a scene is out of season, or off because the device asks for less motion. Visitors of your site do not get those two.

To see a scene out of season while you build, leave out its dates.

## What it does to your page

- It adds one element at the end of `<body>` for each scene you start. Its layers lie over your page, with a `z-index` from 39 to 45, and never make the page longer. Clicks pass through them, apart from its own button.
- Snow, rain and fireflies tint light backgrounds, unless you turn that off. See [Background](#background).
- It reads the position and colours of your content so that it can fade out near words, buttons and form fields. Nothing is sent anywhere.
- There is one atmosphere for the whole page, and one for each [section](#in-one-section). Calling `start` again replaces the one in the same place, unless the new one is outside its dates. For several scenes at once, use [`together`](#two-or-more-at-once), and for one after another, [`byHour`](#through-the-day).
- Moving the pointer stirs the air, and a click or tap on an empty spot sends a puff.
- On touch screens it moves with the page while you scroll, so it does not trail behind your finger. The tint does too, so a light header that stays at the top can show pale patches where something dark passes under it. Give that header a `z-index` above 45 to keep it above the scene. With a mouse, nearer pieces move more than far ones.
- It pauses while the tab is hidden. On slow devices it draws 30 times a second instead of 60, and if that is not enough, fewer particles.
- After `stop`, only a visitor's saved choice stays, under `seasonal-atmosphere` in local storage.
- On a server, `start` does nothing.

## Accessibility

- Visitors whose device asks for reduced motion see nothing unless they turn it on. If that setting changes while the page is open, the scene follows it. A scene or an amount that they chose before does not count as turning it on.
- The visitor button works with a keyboard, and `Escape` closes its panel.
- The button sits in the bottom right corner. If your footer has text or links there, leave about 70 px of space below them, or [move the button](#matching-your-site).
- The moving pieces are hidden from screen readers. It has not been tested with one yet.
- If you set `controls: false`, give visitors [a switch of your own](#a-switch-of-your-own).

## Matching your site

To match the button to your site, set any of these CSS variables: `--atmosphere-text`, `--atmosphere-surface`, `--atmosphere-border`, `--atmosphere-accent`, `--atmosphere-on-accent`, `--atmosphere-focus`.

To move it to the left, use `controls: 'left'`. To move it up, for example above a chat button, set `--atmosphere-bottom: 90px`.

## What it does not do

- There are no settings for colours or wind. The scenes adapt to your page.
- It does not choose a season, or follow the weather or the sunset. You choose the scenes, the dates and the hours.

## Browsers

Tested in the Chromium, Firefox and WebKit engines, with React 18 and 19, and in finished sites made with Next.js 16, Nuxt 4 (Vue 3), SvelteKit 3 (Svelte 5) and Angular 22. All six scenes were also checked by hand in Chrome on an Android phone. Not yet tested on an iPhone, or in Safari or Edge themselves. In a browser that lacks something it needs, it shows nothing.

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
