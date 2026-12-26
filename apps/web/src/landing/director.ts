import { positionOf, rooms } from "./scroll";
import { live, type ChapterId } from "./store";

/** How the jaw is posed. Each chapter sets a few of these; everything in between is blended. */
export interface Pose {
  /** Position on screen, as a fraction of its width and height from the centre. */
  x: number;
  y: number;
  /** 1 fills a comfortable part of the screen. */
  s: number;
  rx: number;
  ry: number;
  rz: number;
  /** 0 shut, 1 as wide as it goes. */
  open: number;
  /** Lower jaw sliding away: 1 is out of sight. */
  drop: number;
  /** 0 glossy 3D, 1 the flat mouth map. */
  flat: number;
  /** How much the jaw turns towards the pointer. */
  follow: number;
  /** Camera flying in between the teeth: 0 outside, 1 inside looking back out. */
  inside: number;
  /** Room lights: 0 pink, 1 the dark plum of "When it's serious". */
  dark: number;
  /** 1 freezes everything that moves by itself. */
  still: number;
  /** Plaque on the teeth. The visit takes it off. */
  dirt: number;
  /** The big "CHEEEESE" behind the jaw. */
  words: number;
}

const HOME: Pose = {
  x: 0.24, y: 0, s: 0.97, rx: 0.1, ry: -0.42, rz: 0.04, open: 0.6, drop: 0,
  flat: 0, follow: 1, inside: 0, dark: 0, still: 0, dirt: 0, words: 0,
};

interface Key {
  chapter: ChapterId;
  /** See `positionOf`: 0..1 inside the chapter, negative for screens before it. */
  at: number;
  pose: Partial<Pose>;
  /** Changes for tall, narrow screens. `room` puts the jaw in the space that chapter leaves free, `fill` times its size. */
  tall?: Partial<Pose> & { room?: ChapterId; fill?: number };
  /** For people who asked for less motion: the jaw is simply in this pose from here on, with no trip to it. */
  rest?: number;
}

/** Each key keeps whatever the one before it set, so only changes are written down. */
const KEYS: Key[] = [
  { chapter: "top", at: 0, pose: HOME, tall: { room: "top", ry: -0.32 } },
  { chapter: "scan", at: -0.45, pose: { x: 0.16, ry: -0.1, rx: -0.5, open: 0.95, drop: 0.35, follow: 0.5 }, tall: { room: "scan" } },
  { chapter: "scan", at: 0.04, pose: { x: 0.2, y: -0.03, s: 1.18, rx: -1.42, ry: 0, rz: 0, drop: 1, follow: 0.15 }, tall: { room: "scan", fill: 1.02 } },
  { chapter: "scan", at: 0.24, rest: -0.35, pose: { flat: 1, follow: 0 } },
  { chapter: "scan", at: 0.94, pose: { flat: 1 } },
  // The map gets its depth and its lower half back, and turns to face you.
  { chapter: "visit", at: -0.6, pose: { flat: 0, rx: -0.8, drop: 0.45, follow: 0.4 } },
  { chapter: "visit", at: -0.2, pose: { x: 0.22, y: 0, s: 1, ry: -0.3, rx: 0.06, rz: 0, open: 0.8, drop: 0, follow: 0.5, dirt: 1 }, tall: { room: "visit", ry: -0.2 } },
  { chapter: "visit", at: 0.121, rest: -0.35, pose: {} },
  { chapter: "visit", at: 0.242, pose: { x: 0, ry: 0, open: 1, follow: 0.1 }, tall: { y: 0, s: 0.9 } },
  { chapter: "visit", at: 0.436, rest: 0.3, pose: { inside: 1, open: 0.72 }, tall: { open: 0.95 } },
  { chapter: "visit", at: 0.678, pose: { inside: 1 } },
  // Out again, and the teeth leave cleaner than they came in.
  { chapter: "visit", at: 0.92, rest: 0.8, pose: { inside: 0, open: 0.05, s: 1.2, rx: 0.02, follow: 0.25, dirt: 0 }, tall: { x: 0, y: 0, s: 1.05 } },
  { chapter: "visit", at: 1, pose: {} },
  // Clean and shut, it lifts away and leaves the stage to the holograms.
  { chapter: "treatments", at: -0.4, pose: { y: 0.62, s: 0.9, rx: -0.3 } },
  { chapter: "treatments", at: 0, rest: -0.35, pose: { y: 1.3 } },
  // Shrunk to nothing on its way down, then it waits below the screen.
  { chapter: "treatments", at: 0.25, pose: { s: 0 } },
  { chapter: "treatments", at: 0.45, pose: { open: 0.25, x: -0.25, y: -1.1, rx: 0.02, ry: 0.5, rz: 0 }, tall: { x: 0, y: -1.1 } },
  { chapter: "treatments", at: 0.6, pose: { s: 0.51 } },
  // Beside the pile of cards, chomping each time one lands.
  { chapter: "compare", at: -0.5, pose: { y: -0.7 }, tall: { y: -1.1 } },
  { chapter: "compare", at: 0, rest: -0.35, pose: { y: -0.305, ry: 0.36, follow: 0.7 }, tall: { y: -1.1 } },
  { chapter: "compare", at: 1, pose: {} },
  // The jaw shuts its mouth and sinks away: nothing left on screen but the words.
  { chapter: "safety", at: -0.55, pose: { dark: 0.55, open: 0, follow: 0.1 } },
  { chapter: "safety", at: -0.05, pose: { dark: 1, y: -1.1, follow: 0 }, tall: { y: -1.1 } },
  { chapter: "safety", at: 0, rest: -0.35, pose: { still: 1 } },
  { chapter: "safety", at: 1, pose: { dark: 1, still: 1 } },
  { chapter: "safety", at: 1.4, pose: { dark: 0.35, still: 0 } },
  { chapter: "views", at: 0, rest: -0.35, pose: { dark: 0, x: 0.22, y: 0, s: 1, rx: 0.08, ry: -0.3, open: 0.4, follow: 0.8 }, tall: { room: "views" } },
  { chapter: "views", at: 1, pose: {} },
  { chapter: "end", at: -0.5, pose: { x: 0.24, y: 0.05, ry: -0.5, open: 0.5 }, tall: { room: "end" } },
  // The one place the letters belong: "Say cheese", and the jaw says it.
  { chapter: "end", at: 0, rest: -0.35, pose: { words: 1, x: 0.23, y: 0.02, s: 1.22, ry: -0.3, open: 0.1, follow: 1 }, tall: { room: "end", fill: 0.92 } },
  { chapter: "end", at: 0.2, pose: {} },
  // The footer comes up with its own lower teeth, and the jaw shuts its mouth above them.
  { chapter: "end", at: 1, rest: 0.6, pose: { words: 0, y: 0.225, s: 0.66, rx: 0.02, open: 0.04 }, tall: { y: 1.1 } },
];

/** The jaw's rough size at s = 1, in the units `fit` is worked out in. */
export const SIZE = { width: 7.4, height: 7 };
/** On tall screens, s = 1 is this much of the screen's width. */
export const TALL_WIDTH = 0.94;

function onTall({ pose, tall = {} }: Key): Partial<Pose> {
  const { room, fill = 1, ...rest } = tall;
  const space = room && rooms.get(room);
  // Anything that moves the jaw sideways on wide screens keeps it centred here.
  const x = pose.x === undefined ? {} : { x: 0 };
  if (!space) return { ...x, ...rest };
  const byHeight = space.height / SIZE.height / ((live.vw * TALL_WIDTH) / SIZE.width);
  const s = space.height < 64 ? 0 : Math.min(1, byHeight) * fill; // a jaw squeezed into almost nothing is only clutter
  return { x: 0, y: 0.5 - (space.top + space.height / 2) / live.canvas, s, ...rest };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const FIELDS = Object.keys(HOME) as (keyof Pose)[];

/** The pose the page's scroll position asks for. The same position always gives the same pose. */
export function poseAt(scroll: number, tall: boolean): Pose {
  const pose = { ...HOME, ...(tall ? onTall(KEYS[0]) : {}) };
  let before = { ...pose };
  let beforeAt = 0;
  for (const key of KEYS) {
    const at = positionOf(key.chapter, key.at);
    if (!Number.isFinite(at)) continue;
    const after = { ...before, ...key.pose, ...(tall ? onTall(key) : {}) };
    if (scroll < at) {
      const k = smooth(Math.min(1, Math.max(0, (scroll - beforeAt) / Math.max(1, at - beforeAt))));
      for (const f of FIELDS) pose[f] = before[f] + (after[f] - before[f]) * k;
      return pose;
    }
    before = after;
    beforeAt = at;
  }
  return before;
}

/** The last resting pose the scroll position has reached. */
export function restAt(scroll: number, tall: boolean): Pose {
  let pose: Pose = { ...HOME, ...(tall ? onTall(KEYS[0]) : {}) };
  let rest = pose;
  for (const key of KEYS) {
    pose = { ...pose, ...key.pose, ...(tall ? onTall(key) : {}) };
    if (key.rest !== undefined && scroll >= positionOf(key.chapter, key.rest)) rest = pose;
  }
  return { ...rest, follow: 0, still: 1 };
}

/** The pose being shown: it eases after `poseAt`, so a jump in scroll never looks like a cut. */
export const shown: Pose = { ...HOME };

export function direct(dt: number, tall: boolean, calm: boolean) {
  const target = calm ? restAt(live.scroll, tall) : poseAt(live.scroll, tall);
  const k = calm ? 1 : 1 - Math.exp(-dt * 7.5);
  for (const f of FIELDS) shown[f] += (target[f] - shown[f]) * k;
}
