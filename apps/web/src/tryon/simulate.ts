import type { Picture } from "./colour";
import { after, type Mouth } from "./mouth";
import { cleaned, whiter } from "./recolour";
import { straighten, type Change } from "./straight";
import { findUpper, type Found } from "./teeth";

/** The looks, in the order a dentist would do them: teeth are cleaned before they're moved, and whitened where they end up. */
export const LOOKS = ["today", "cleaned", "straight", "whiter"] as const;
export type Look = (typeof LOOKS)[number];
/** How many pictures there are of teeth on their way into line. Between two of them nothing moves by more than a hair. */
const STEPS = 10;

export interface Simulation {
  /** Pictures of the mouth, and where each belongs on the way from 0, today, to 3, all of it done. */
  frames: { at: number; picture: Picture }[];
  /** The upper teeth, or null where the photo doesn't let us tell one from the next. Then they stay where they are. */
  found: Found | null;
  /** What there is to see when they go into line, or null where they stay. */
  change: Change | null;
}

/** Every look on one line, from today to all of them together. `breathe` lets the page move in between. */
export async function simulate(mouth: Mouth, breathe: () => Promise<unknown> = async () => {}): Promise<Simulation> {
  const clean = after(mouth, cleaned(mouth));
  const frames = [
    { at: 0, picture: mouth.cut },
    { at: 1, picture: clean.cut },
  ];
  await breathe();
  const found = findUpper(mouth);
  await breathe();
  let last = clean;
  let change: Change | null = null;
  if (found) {
    const way = straighten(clean, found);
    change = way.change;
    for (let i = 1; i <= STEPS; i++) {
      frames.push({ at: 1 + i / STEPS, picture: way.at(i / STEPS) });
      await breathe();
    }
    last = after(clean, frames[frames.length - 1].picture);
  } else frames.push({ at: 2, picture: clean.cut });
  frames.push({ at: 3, picture: whiter(last) });
  return { frames, found, change };
}
