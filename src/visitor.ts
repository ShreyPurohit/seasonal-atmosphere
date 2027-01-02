import { addControls, type Wanted } from './controls.js';
import type { Scene } from './scene.js';

/** One running atmosphere, as the visitor's button sees it. */
export interface Member {
  /** Where the button can stand. */
  readonly root: ShadowRoot;
  readonly scenes: readonly Scene[];
  /** On which side of the screen the button stands. */
  readonly left: boolean;
  /** Whether the visitor's choice is kept for the next page. */
  readonly memory: boolean;
  readonly want: Readonly<Wanted>;
  /** The visitor turned it on although their device asks for less motion. */
  asked(): boolean;
  set(change: Partial<Wanted>): void;
  gust(): void;
  /** The scene that comes back when it is turned on again. */
  usual(): string;
  /** What shows now. */
  name(): string | undefined;
  /** There is nothing to show at the moment, so nothing to change. */
  away(): boolean;
}

interface Visitor {
  members: Member[];
  panel?: ReturnType<typeof addControls>;
  /** What the panel was made for. */
  owner?: Member;
  scenes?: readonly Scene[];
  many?: boolean;
}

/** Kept on the page itself, so that a second copy of this package shares the button. */
const VISITOR: unique symbol = Symbol.for('seasonal-atmosphere.visitor') as never;
const here = globalThis as { [VISITOR]?: Visitor };
export const KEY = 'seasonal-atmosphere';
const ALL: readonly Scene[] = [{ id: 'on', label: 'On' }];

/** What is kept. `asked`: the visitor turned it on although their device asks for less motion, so it shows there. */
interface Kept { scene?: string | boolean | null; amount?: number; asked?: boolean }

const stored = (): Kept => JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};

/** What the visitor chose before. `usual` is the scene that comes when everything was turned on. Up to 0.5.2 nothing was kept about `asked`. */
export function load(scenes: readonly Scene[], usual = scenes[0]?.id): Partial<Wanted> & { asked?: boolean } {
  const kept: ReturnType<typeof load> = {};
  try {
    const v = stored();
    if (v.scene === true) kept.scene = usual; // everything was turned on
    else if (v.scene === null || scenes.some((s) => s.id === v.scene)) kept.scene = v.scene as string | null;
    kept.asked = !!kept.scene && v.asked === true;
    if ([0, 1, 2].includes(v.amount!)) kept.amount = v.amount;
  } catch {
    // storage is blocked or damaged: carry on without it
  }
  return kept;
}

/** Keeps what the visitor chose. Without a scene only the amount is new, and what was kept about the scene stays as it was. */
export function save({ scene, amount, asked }: Kept) {
  try {
    let old: Kept = {};
    if (scene === undefined) try {
      old = stored();
    } catch {
      // damaged: start afresh
    }
    localStorage.setItem(KEY, JSON.stringify(scene === undefined ? { ...old, amount } : { scene, amount, asked: asked || undefined }));
  } catch {
    // storage is blocked: the choice lasts for this page only
  }
}

/** What all of them have in common. An amount of -1 means that they differ. */
function common(members: readonly Member[]): Wanted {
  const { amount } = members[0].want;
  return { scene: members.some((m) => m.want.scene !== null) ? 'on' : null, amount: members.every((m) => m.want.amount === amount) ? amount : -1 };
}

/** Brings the button up to date. There is one for the whole page, however many scenes run on it. */
export function refresh() {
  const v = here[VISITOR];
  if (!v) return;
  const { members } = v, owner = members[0], many = members.length > 1;
  if (v.owner !== owner || v.many !== many || (!many && v.scenes !== owner?.scenes)) {
    v.panel?.remove();
    Object.assign(v, { owner, many, scenes: owner?.scenes, panel: undefined });
    if (!owner) return void delete here[VISITOR];
    v.panel = addControls(owner.root, many ? ALL : owner.scenes, (change) => {
      if (many) {
        for (const m of [...members]) m.set(change.scene ? { scene: m.usual() } : change);
        const { scene, amount } = common(members);
        if (members.some((m) => m.memory)) save({ scene: change.scene === undefined ? undefined : scene !== null || null, amount: amount < 0 ? undefined : amount, asked: members.some((m) => m.asked()) });
      } else {
        owner.set(change);
        if (owner.memory) save({ scene: change.scene, amount: owner.want.amount, asked: owner.asked() });
      }
    }, () => members.forEach((m) => m.gust()), owner.left);
  }
  if (many) {
    const want = common(members);
    v.panel!.show(want, want.scene ? 'Effects on' : undefined, members.every((m) => m.away()));
  } else v.panel!.show(owner.want, owner.name(), owner.away());
}

export function join(member: Member) {
  (here[VISITOR] ??= { members: [] }).members.push(member);
  refresh();
}

export function leave(member: Member) {
  const members = here[VISITOR]?.members, at = members?.indexOf(member) ?? -1;
  if (at < 0) return;
  members!.splice(at, 1);
  refresh();
}
