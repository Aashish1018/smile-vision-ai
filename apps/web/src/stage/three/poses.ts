import type { JawModel } from "@/jaw/three/JawModel";
import { mainGroup } from "@/jaw/outline";
import type { Spot } from "../brushing";
import type { Show } from "../fixes";
import type { Act } from "../store";

/** How the jaw is posed. Everything glides from one pose to the next. */
export interface Pose {
  /** 1 fills the free part of the stage. */
  s: number;
  rx: number;
  ry: number;
  /** 0 shut, 1 as wide as it goes. */
  open: number;
  /** 0 a jaw, 1 both arches folded out and laid flat, as the mouth map. */
  unfold: number;
  /** 0 glossy, 1 drawn. */
  flat: number;
  /** How much the jaw turns towards the pointer. */
  follow: number;
  /** An arch that's in the way slides off the stage. */
  noUpper: number;
  noLower: number;
  /** 1 leaves out the far half of the arch, which would otherwise loom over a back tooth. */
  near: number;
  /** 1 when the front teeth have become the columns of a chart. */
  chart: number;
  /** How far above the middle, as a part of the free height. */
  up: number;
}

export const HELLO: Pose = { s: 0.94, rx: 0.1, ry: -0.34, open: 0.5, unfold: 0, flat: 0, follow: 1, noUpper: 0, noLower: 0, near: 0, chart: 0, up: 0 };

export const POSES: Record<Act, Partial<Pose>> = {
  hello: {},
  map: { rx: 0, ry: 0, open: 0, unfold: 1, flat: 1, follow: 0.12 },
  smile: { s: 1.04, rx: 0.02, ry: 0, open: 0, follow: 0.5 },
  chart: { rx: 0, ry: 0, open: 0, follow: 0, chart: 1 },
  pose: { s: 0.8, rx: 0, ry: 0, open: 0, follow: 0.3 },
  blow: { s: 0.78, rx: 0.06, ry: 0.62, open: 0.16, follow: 0.25 },
  think: { s: 0.9, rx: 0.06, ry: -0.2, open: 0.22, follow: 0.6 },
  talk: { s: 0.92, rx: 0.04, ry: 0.3, open: 0.12, follow: 0.7 },
  fix: {},
  brush: { s: 1, rx: 0.02, ry: 0.42, open: 0.34, follow: 0.4 },
  print: { s: 0.84, rx: 0.08, ry: -0.28, open: 0.045, follow: 0.8, up: 0.1 },
  lost: { s: 0.84, rx: 0.02, ry: 0.12, open: 0.08, follow: 0.8, up: 0.09 },
  mirror: { s: 0.7, rx: 0, ry: 0, open: 0, follow: 0 },
};

/** For treatments that are shown on the whole jaw. */
export const WHOLE: Record<NonNullable<Show["whole"]>, Partial<Pose>> = {
  shut: POSES.smile,
  wide: { s: 0.8, rx: 0.2, ry: 0.12, open: 1.02, follow: 0.4, up: 0.13 },
};

export interface CloseUp {
  pose: Partial<Pose>;
  /** The teeth to put in the middle of the stage. */
  teeth: number[];
  /** What stays when the far half goes: a spot in the arch and how far around it, in millimetres. */
  keep: { x: number; z: number; reach: number };
}

/** Turns the jaw so that these teeth face you, and comes as close as they allow. */
export function closeUp(model: JawModel, fdis: number[]): CloseUp | null {
  const row = mainGroup(fdis);
  if (!row) return null;
  const teeth = row.map((t) => model.get(t.fdi)!.tooth);
  const upper = teeth[0].jaw === "upper";
  const mirror = upper ? -1 : 1; // the upper arch is turned over, which mirrors it

  let outX = 0;
  let outZ = 0;
  for (const t of teeth) {
    outX += t.out[0] * mirror;
    outZ += t.out[2];
  }
  const ry = Math.max(-1.25, Math.min(1.25, -Math.atan2(outX, Math.max(outZ, 0.001))));
  const across = teeth.map((t) => t.neck[0] * mirror * Math.cos(ry) + t.neck[2] * Math.sin(ry));
  const span = Math.max(...across) - Math.min(...across) + 11;
  const back = teeth.reduce((sum, t) => sum + (t.position > 3 ? 1 : 0), 0) / teeth.length;
  const tip = upper ? -(0.1 + 0.42 * back) : 0.16 + 0.42 * back; // enough to see what the back teeth chew with

  const mean = (axis: 0 | 2) => teeth.reduce((sum, t) => sum + t.neck[axis], 0) / teeth.length;

  return {
    teeth: row.map((t) => t.fdi),
    keep: { x: mean(0), z: mean(2), reach: span / 2 + 28 },
    pose: {
      s: Math.max(1.3, Math.min(2.5, 56 / span)),
      rx: tip, ry, open: 0.1, unfold: 0, flat: 0, follow: 0.4,
      noUpper: upper ? 0 : 1, noLower: upper ? 1 : 0, near: back === 1 ? 1 : 0,
    },
  };
}

/** Turns the jaw so that you can see the brush, and the side of the teeth it's on. */
export function brushView({ quarter, side, tooth }: Spot): CloseUp {
  const upper = quarter < 2;
  const onTheRight = quarter === 1 || quarter === 2 ? 1 : -1; // on the screen, which is the patient's left
  const back = (tooth - 1) / 6;
  const pose: Partial<Pose> = {
    outside: { rx: upper ? -0.1 : 0.14, ry: -onTheRight * (0.12 + 0.8 * back), open: 0.4 },
    inside: { rx: upper ? -0.9 : 0.9, ry: onTheRight * (0.1 + 0.42 * back), open: 0.1, noUpper: upper ? 0 : 1, noLower: upper ? 1 : 0 },
    chewing: { rx: upper ? -0.95 : 0.95, ry: -onTheRight * 0.3, open: 0.1, noUpper: upper ? 0 : 1, noLower: upper ? 1 : 0 },
  }[side];
  return {
    pose: { s: 1.25, follow: 0.12, ...pose },
    teeth: [2, 3, 4].map((n) => (quarter + 1) * 10 + n),
    keep: { x: 0, z: 0, reach: 140 },
  };
}
