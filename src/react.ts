'use client';
import { useEffect, useState } from 'react';
import { inSeason } from './dates.js';
import { start, type AtmosphereHandle, type StartOptions } from './engine.js';
import type { Scene } from './scene.js';

export interface AtmosphereProps extends StartOptions {
  /** One scene, or several for visitors to choose from. The first one shows. */
  scene: Scene | readonly Scene[];
}

/** Every mounted component, in the order they came. `begin` is missing while one is outside its dates. */
const mounted: { begin?: () => AtmosphereHandle }[] = [];
let shown: (() => AtmosphereHandle) | undefined, weather: AtmosphereHandle | undefined;

/** Shows the component that came last. Runs once React has finished with all of them, so none starts only to be replaced. */
function settle() {
  const next = mounted.filter((m) => m.begin).pop()?.begin;
  if (next === shown) return;
  shown = next;
  weather = next?.();
}

/**
 * Runs a scene over the whole page while it is mounted. It adds nothing where you place it.
 * One shows at a time: the last one mounted that is within its dates. When it leaves, the one before it returns.
 */
export function Atmosphere({ scene, amount, controls, remember, from, to }: AtmosphereProps) {
  const given = Array.isArray(scene) ? (scene as readonly Scene[]) : [scene as Scene];
  const [scenes, setScenes] = useState(given);
  // `scene={[snow(), rain()]}` is a new list on every render. Only a different scene should start again.
  if (given.length !== scenes.length || given.some((s, i) => s !== scenes[i])) setScenes(given);
  const [me] = useState<(typeof mounted)[number]>({});
  useEffect(() => {
    mounted.push(me);
    return () => void mounted.splice(mounted.indexOf(me), 1);
  }, [me]);
  useEffect(() => {
    if (!inSeason(from, to)) return;
    const begin = (me.begin = () => start(scenes, { amount, controls, remember }));
    queueMicrotask(settle);
    return () => {
      me.begin = undefined;
      if (shown === begin) {
        void weather?.stop({ fade: false });
        shown = weather = undefined;
      }
      queueMicrotask(settle);
    };
  }, [me, scenes, amount, controls, remember, from, to]);
  return null;
}
