'use client';
import { useEffect, useState } from 'react';
import { inSeason } from './dates.js';
import { start, type AtmosphereHandle, type StartOptions } from './engine.js';
import type { Scene } from './scene.js';

export interface AtmosphereProps extends Omit<StartOptions, 'in'> {
  /** One scene, or several for visitors to choose from. The first one shows. */
  scene: Scene | readonly Scene[];
  /** Keeps the scene inside one element: a CSS selector such as `#hero`, a ref, or the element itself. Default: the whole page. */
  in?: string | Element | { readonly current: Element | null };
}

/** Where a scene runs: a selector, an element, or undefined for the whole page. */
type Place = string | Element | undefined;
/** Every mounted component, in the order they came. `begin` is missing while one is outside its dates. */
const mounted: { place?: Place; begin?: () => AtmosphereHandle; told?: boolean }[] = [];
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
export function Atmosphere({ scene, in: where, amount, controls, remember, byVisitor, from, to }: AtmosphereProps) {
  const given = Array.isArray(scene) ? (scene as readonly Scene[]) : [scene as Scene];
  const [scenes, setScenes] = useState(given);
  // `scene={[snow(), rain()]}` is a new list on every render. Only a different scene should start again.
  if (given.length !== scenes.length || given.some((s, i) => s !== scenes[i])) setScenes(given);
  const [me] = useState<(typeof mounted)[number]>({});
  useEffect(() => {
    mounted.push(me);
    return () => void mounted.splice(mounted.indexOf(me), 1);
  }, [me]);
  const ref = where && typeof where === 'object' && 'current' in where ? where : undefined;
  const [found, setFound] = useState<Element | null>(null);
  // A ref stays the same when it gets another element, so look again after every render.
  useEffect(() => {
    if (!ref) return;
    setFound(ref.current);
    if (ref.current || me.told) return;
    me.told = true;
    console.warn('seasonal-atmosphere: the ref for "in" is still empty. The scene waits until it has an element.');
  });
  const place = ref ? (found ?? undefined) : (where as Place);
  useEffect(() => {
    if ((ref && !found) || !inSeason(from, to)) return;
    const begin = (me.begin = () => start(scenes, { in: place, amount, controls, remember, byVisitor }));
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
  }, [me, scenes, place, amount, controls, remember, byVisitor, from, to]);
  return null;
}
