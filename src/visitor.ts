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
const KEY = 'seasonal-atmosphere';
const ALL: readonly Scene[] = [{ id: 'on', label: 'On' }];

export function load(scenes: readonly Scene[]): Partial<Wanted> {
  const kept: Partial<Wanted> = {};
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (v.scene === true) kept.scene = scenes[0]?.id; // everything was turned on
    else if (v.scene === null || scenes.some((s) => s.id === v.scene)) kept.scene = v.scene;
    if ([0, 1, 2].includes(v.amount)) kept.amount = v.amount;
  } catch {
    // storage is blocked or damaged: carry on without it
  }
  return kept;
}

export function save(value: { scene: string | boolean | null; amount?: number }) {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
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
        if (members.some((m) => m.memory)) save({ scene: scene !== null || null, amount: amount < 0 ? undefined : amount });
      } else {
        owner.set(change);
        if (owner.memory) save(owner.want);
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
