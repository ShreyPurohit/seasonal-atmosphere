'use client';
import { useEffect, useState } from 'react';
import { inSeason } from './dates.js';
import { start, type AtmosphereHandle, type StartOptions, type Status } from './engine.js';
import type { Scene } from './scene.js';
import { hint } from './tell.js';

export interface AtmosphereProps extends Omit<StartOptions, 'in' | 'on'> {
  /** One scene, or several for visitors to choose from. The first one shows. When it changes, one blends into the other. */
  scene: Scene | readonly Scene[];
  /** Keeps the scene inside one element: a CSS selector such as `#hero`, a ref, or the element itself. Default: the whole page. */
  in?: string | Element | { readonly current: Element | null } | undefined;
  /**
   * For a switch of your own. A change from `false` to `true` counts as the visitor asking for it, so then it also shows on a device
   * that asks for less motion. Use it with `onChange`, which tells what really happens. Default: true.
   */
  on?: boolean | undefined;
}

/** Where a scene runs: a selector, an element, or undefined for the whole page. */
type Place = string | Element | undefined;
/** One mounted component. `begin` is missing while it is outside its dates. */
interface Mounted {
  place?: Place;
  begin?: () => AtmosphereHandle;
  /** The last props that count while it runs. */
  latest?: Pick<AtmosphereProps, 'amount' | 'on' | 'onChange'> & { scenes: readonly Scene[]; unknown: object };
  /** The visitor turned it on with a switch of the site. */
  asked?: boolean;
  told?: boolean;
  /** What the site heard last. */
  heard?: Status;
}
/** Every mounted component, in the order they came. */
const mounted: Mounted[] = [];
const shown = new Map<Place, { begin: () => AtmosphereHandle; weather: AtmosphereHandle }>();

/** Shows the component that came last in its place. Runs once React has finished with all of them, so none starts only to be replaced. */
function settle(place: Place) {
  const begin = mounted.filter((m) => m.begin && m.place === place).pop()?.begin;
  if (begin && begin !== shown.get(place)?.begin) shown.set(place, { begin, weather: begin() });
}

/**
 * Runs a scene while it is mounted, over the whole page or inside one element with `in`. It adds nothing where you place it.
 * One shows at a time in each place: the last one mounted that is within its dates. When it leaves, the one before it returns.
 */
export function Atmosphere({ scene, in: where, amount, controls, remember, on, onChange, from, to, ...unknown }: AtmosphereProps) {
  const given = Array.isArray(scene) ? (scene as readonly Scene[]) : [scene as Scene];
  const [scenes, setScenes] = useState(given);
  // `scene={[snow(), rain()]}` is a new list on every render. Only a different scene counts.
  if (given.length !== scenes.length || given.some((s, i) => s !== scenes[i])) setScenes(given);
  const [me] = useState<Mounted>({});
  useEffect(() => {
    mounted.push(me);
    return () => void mounted.splice(mounted.indexOf(me), 1);
  }, [me]);
  const ref = where && typeof where === 'object' && 'current' in where ? where : undefined;
  const [found, setFound] = useState<Element | null>(null);
  // After every render: a ref stays the same when it gets another element, and what runs follows the props.
  useEffect(() => {
    const was = me.latest, weather = me.begin && shown.get(me.place)?.begin === me.begin ? shown.get(me.place)!.weather : undefined;
    me.latest = { scenes, amount, on, onChange, unknown };
    if (was) {
      if (was.on === false && on) me.asked = true;
      else if (on === false) me.asked = false;
      if (scenes !== was.scenes) weather?.change({ scene: scenes });
      if (amount !== was.amount) weather?.change({ amount: amount ?? 'medium' });
      if (was.on !== on && (was.on === false || on === false)) on === false ? weather?.turnOff() : weather?.turnOn();
    }
    if (!ref) return;
    setFound(ref.current);
    if (ref.current || me.told) return;
    me.told = true;
    hint('the ref for "in" is still empty. The scene waits until it has an element.');
  });
  const place = ref ? (found ?? undefined) : (where as Place);
  useEffect(() => {
    const say = (now: Status) => {
      me.heard = now;
      me.latest!.onChange?.(now);
    };
    const amount = me.latest!.amount ?? 'medium', today = inSeason(from, to);
    if (!today) return say({ state: today === false ? 'out-of-season' : 'stopped', amount });
    if (ref && !found) return ref.current ? undefined : say({ state: 'waiting', amount });
    const begin = (me.begin = () => {
      const { scenes, amount, on, unknown } = me.latest!;
      const weather = start(scenes, {
        ...unknown, // misspelled, so it is named there
        in: place, amount, controls, remember, on: on !== false,
        onChange: (now) => { if (me.begin === begin) say(now); }, // it is also stopped to start anew, which is nobody's business
      });
      if (me.asked) weather.turnOn();
      queueMicrotask(() => { // what the site heard before a new start may no longer be true
        const { state, amount } = weather, { heard } = me;
        if (me.begin === begin && heard && (heard.state !== state || heard.amount !== amount)) say({ state, amount });
      });
      return weather;
    });
    me.place = place;
    queueMicrotask(() => settle(place));
    return () => {
      me.begin = undefined;
      if (shown.get(place)?.begin === begin) {
        void shown.get(place)!.weather.stop({ fade: false });
        shown.delete(place);
      }
      queueMicrotask(() => settle(place));
    };
  }, [me, place, controls, remember, from, to]);
  return null;
}
