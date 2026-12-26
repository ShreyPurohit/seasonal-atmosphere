'use client';
import { useEffect, useState } from 'react';
import { start, type StartOptions } from './engine.js';
import type { Scene } from './scene.js';

export interface AtmosphereProps extends StartOptions {
  /** One scene, or several for visitors to choose from. The first one shows. */
  scene: Scene | readonly Scene[];
}

/** Runs a scene over the whole page while it is mounted. It adds nothing where you place it. Use one per page. */
export function Atmosphere({ scene, amount, controls, remember, from, to }: AtmosphereProps) {
  const given = Array.isArray(scene) ? (scene as readonly Scene[]) : [scene as Scene];
  const [scenes, setScenes] = useState(given);
  // `scene={[snow(), rain()]}` is a new list on every render. Only a different scene should start again.
  if (given.length !== scenes.length || given.some((s, i) => s !== scenes[i])) setScenes(given);
  useEffect(() => {
    const atmosphere = start(scenes, { amount, controls, remember, from, to });
    return () => void atmosphere.stop({ fade: false });
  }, [scenes, amount, controls, remember, from, to]);
  return null;
}
