import type { Scene } from './scene.js';

export interface Wanted {
  /** A scene id, or null for off. */
  scene: string | null;
  /** 0 light, 1 medium, 2 heavy. */
  amount: number;
}

// The site can recolour the control with --atmosphere-text, -surface, -border, -accent, -on-accent and -focus.
export const CONTROL_CSS = `
.box{--t:var(--atmosphere-text,#17222a);--s:var(--atmosphere-surface,#fff);--b:var(--atmosphere-border,#71808c);--a:var(--atmosphere-accent,#1c4a63);--f:var(--atmosphere-focus,#0a6c86);
position:fixed;right:max(16px,env(safe-area-inset-right));bottom:var(--atmosphere-bottom,max(16px,env(safe-area-inset-bottom)));z-index:45;display:flex;flex-direction:column-reverse;align-items:flex-end;gap:8px;
color:var(--t);font-size:16px;font-weight:400;font-style:normal;line-height:1.4;letter-spacing:normal;text-transform:none;text-align:left;cursor:auto}

.box.left{right:auto;left:max(16px,env(safe-area-inset-left));align-items:flex-start}
.box *{box-sizing:border-box}
button{font:inherit;color:inherit;margin:0;min-height:44px;padding:8px 14px;background:var(--s);border:1px solid var(--b);border-radius:6px;cursor:pointer}
.open{display:flex;align-items:center;gap:8px}
svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.panel{width:min(300px,calc(100vw - 32px));padding:16px;background:var(--s);border:1px solid var(--b);border-radius:12px;max-height:max(140px,calc(100vh - var(--atmosphere-bottom,16px) - 68px));overflow:auto;overscroll-behavior:contain}
[hidden]{display:none!important}
fieldset{border:0;margin:0 0 14px;padding:0;min-width:0}
legend{padding:0;margin-bottom:6px;font-weight:600}
.row{display:flex;flex-wrap:wrap;gap:6px}
label{position:relative;display:grid;flex:0 0 calc((100% - 12.1px)/3)}
input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
label span{display:grid;place-items:center;min-height:44px;padding:0 4px;border:1px solid var(--b);border-radius:6px;text-align:center}
input:checked+span{background:var(--a);color:var(--atmosphere-on-accent,#fff);border-color:var(--a)}
input:focus-visible+span,button:focus-visible{outline:2px solid var(--f);outline-offset:2px}
input:disabled{cursor:default}input:disabled+span,button:disabled{opacity:.5;cursor:default}
.gust{width:100%}
@media(forced-colors:active){input:checked+span{forced-color-adjust:none;background:Highlight;color:HighlightText}}`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

function icon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', 'M2 8h10a2.6 2.6 0 1 0-2.5-3.4M2 12h13a2.4 2.4 0 1 1-2.3 3.2M2 16h6');
  svg.append(path);
  return svg;
}

/** The visitor's control: a small button that opens scene, amount, a gust, and off. */
export function addControls(
  root: ShadowRoot,
  scenes: readonly Scene[],
  set: (change: Partial<Wanted>) => void,
  gust: () => void,
  left = false,
) {
  const life = new AbortController(), { signal } = life;
  const choices: { input: HTMLInputElement; chosen: (w: Wanted) => boolean; amount: boolean }[] = [];
  const row = (title: string, amount: boolean, items: [string, Partial<Wanted>][]) =>
    el('fieldset', {}, [
      el('legend', {}, [title]),
      el('div', { className: 'row' }, items.map(([text, change]) => {
        const input = el('input', { type: 'radio', name: title });
        input.onchange = () => set(change);
        choices.push({ input, amount, chosen: (w) => (amount ? w.amount === change.amount : w.scene === change.scene) });
        return el('label', {}, [input, el('span', {}, [text])]);
      })),
    ]);

  const blow = el('button', { type: 'button', className: 'gust', onclick: gust }, ['Send a gust']);
  const panel = el('div', { className: 'panel', id: 'panel', hidden: true }, [
    row('Effect', false, [...scenes.map((s): [string, Partial<Wanted>] => [s.label, { scene: s.id }]), ['Off', { scene: null }]]),
    row('Amount', true, ['Light', 'Medium', 'Heavy'].map((text, amount) => [text, { amount }])),
    blow,
  ]);
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Effects on this page');
  const word = el('span');
  const open = el('button', { type: 'button', className: 'open' }, [icon(), word]);
  open.setAttribute('aria-controls', 'panel');
  const toggle = (on: boolean) => {
    panel.hidden = !on;
    open.setAttribute('aria-expanded', String(on));
  };
  toggle(false);
  open.onclick = () => toggle(panel.hidden);
  const box = el('div', { className: left ? 'box left' : 'box' }, [open, panel]); // shown the other way round, so that Tab goes from the button into the panel above it
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    if (e.currentTarget === box) e.stopPropagation(); // meant for us alone
    const at = document.activeElement;
    toggle(false);
    if (!at || at === document.body || at === root.host) open.focus(); // but not away from something else on the page
  };
  box.onkeydown = escape;
  document.addEventListener('keydown', escape, { signal }); // Safari does not focus what is clicked, so the box hears nothing
  document.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(box)) toggle(false); }, { signal });
  root.append(box);

  return {
    remove() {
      life.abort();
      box.remove();
    },
    /** `name` is what shows now. `away` hides the button, while there is nothing it could change. */
    show(want: Wanted, name = 'Effects off', away = false) {
      box.hidden = away;
      for (const c of choices) {
        c.input.checked = c.chosen(want);
        c.input.disabled = c.amount && !want.scene;
      }
      blow.disabled = !want.scene;
      word.textContent = name;
      open.setAttribute('aria-label', name.startsWith('Effects') ? name : `Page effects: ${name}`); // "Snow" alone does not say what the button is for
    },
  };
}
