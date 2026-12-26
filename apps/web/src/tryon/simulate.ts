import type { Tooth } from "@/teeth/find";
import { measure } from "@/teeth/ruler";
import { changeOf, type Change } from "./change";
import type { Picture } from "./colour";
import { after, findMouth, kinds, toCut, type Mouth } from "./mouth";
import { canPush, FLESH, slides, wayInto } from "./paint";
import { plan } from "./plan";
import { cleaned, whiter } from "./recolour";

/** The looks, in the order a dentist would do them: teeth are cleaned before they're moved, and whitened where they end up. */
export const LOOKS = ["today", "cleaned", "straight", "whiter"] as const;
export type Look = (typeof LOOKS)[number];
/** How many pictures there are of teeth on their way into line. Between two of them nothing moves by more than a hair. */
const STEPS = 10;

export interface Simulation {
  mouth: Mouth;
  /** Pictures of the mouth, and where each belongs on the way from 0, today, to 3, all of it done. */
  frames: { at: number; picture: Picture }[];
  /** What there is to see when the teeth go into line, or null where the photo doesn't let us tell where they'd go. Then they stay. */
  change: Change | null;
}

/** Every look on one line, from today to all of them together. Null if there aren't enough teeth to see. `breathe` lets the page move in between. */
export async function simulate(photo: Picture, teeth: Tooth[], breathe: () => Promise<unknown> = async () => {}): Promise<Simulation | null> {
  const fit = measure(teeth);
  if (!fit) return null;
  await breathe();
  const mouth = findMouth(photo, fit);
  const clean = after(mouth, cleaned(mouth));
  const frames = [
    { at: 0, picture: mouth.cut },
    { at: 1, picture: clean.cut },
  ];
  await breathe();
  const { flesh } = kinds(mouth);
  const { at, cut } = mouth;
  const moves = plan(fit, ([x, y]) => {
    const [cx, cy] = [Math.floor((x - at.x) / at.zoom), Math.floor((y - at.y) / at.zoom)];
    return cx >= 0 && cy >= 0 && cx < cut.width && cy < cut.height && flesh(cy * cut.width + cx) > FLESH;
  });
  let last = clean;
  const pushed = moves.some((m) => m.far) && canPush(moves);
  if (moves.some((m) => m.far)) {
    const way = wayInto(clean, moves.map((m) => ({ ...m, from: toCut(mouth, m.from), to: toCut(mouth, m.to) })));
    for (let i = 1; i <= STEPS; i++) {
      const { picture, tooth } = way(i / STEPS);
      frames.push({ at: 1 + i / STEPS, picture });
      if (i === STEPS) last = after(clean, picture, tooth);
      await breathe();
    }
  } else frames.push({ at: 2, picture: clean.cut });
  frames.push({ at: 3, picture: whiter(last) });
  return { mouth: pushed ? { ...mouth, inside: slides(mouth) } : mouth, frames, change: moves.length ? changeOf(moves, fit) : null };
}
