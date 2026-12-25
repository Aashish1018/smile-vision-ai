import { flatTeeth, mainGroup, middleOf } from "@/jaw/outline";

/** A treatment for the jaw to act out, and the teeth it does that on. */
export interface Fix {
  /** Which entry on the page it belongs to. The same treatment can be listed under two notes. */
  key: string;
  code: string;
  name: string;
  teeth: number[];
}

/** How the jaw acts out one treatment, in step with the words on the page. Times are in seconds. */
export interface Show {
  /** When each step of the loop starts, and what happens in it. The facts are in services/api/knowledge/articles. */
  steps: [at: number, words: string][];
  length: number;
  /** The moment to hold for people who don't want movement: the finished result. */
  done: number;
  /** One tooth, a few next to each other, or the front row. */
  on: "one" | "few" | "row";
  /** A typical place, for when no photo has named one. */
  teeth: number[];
  /** Shown on the whole jaw, shut or wide open, and not up close. */
  whole?: "shut" | "wide";
}

const FRONT = [13, 12, 11, 21, 22, 23];

export const SHOWS: Record<string, Show> = {
  EXAM: {
    steps: [[0, "A look no photo can replace"], [3.2, "Teeth, gums and the soft parts"]],
    length: 8, done: 4, on: "row", teeth: FRONT, whole: "wide",
  },
  SPECIALIST_REFERRAL: {
    steps: [[0, "The soft parts, looked at and felt"], [3.6, "Most changes turn out to be harmless"]],
    length: 8, done: 4, on: "row", teeth: [43, 42, 41, 31, 32, 33], whole: "wide",
  },
  CLEAN: {
    steps: [[0, "Tartar and stains"], [1.2, "Scaled, then polished"], [5.6, "Smooth again"]],
    length: 7.4, done: 6.4, on: "row", teeth: FRONT,
  },
  SRP: {
    steps: [[0, "Tartar, under the gum too"], [1.2, "Cleaned along the roots"], [5.6, "Now the gums can settle"]],
    length: 7.4, done: 6.4, on: "row", teeth: [43, 42, 41, 31, 32, 33],
  },
  FILLING: {
    steps: [[0, "A soft spot"], [1.2, "The decay comes out"], [3.4, "Tooth-coloured filling goes in"]],
    length: 6.6, done: 5.4, on: "one", teeth: [46],
  },
  RCT: {
    steps: [[0, "The nerve inside is inflamed"], [1.4, "It comes out, and the canals are cleaned and sealed"], [4.6, "A crown protects the tooth"]],
    length: 8, done: 7, on: "one", teeth: [46],
  },
  WHITEN_HOME: {
    steps: [[0, "A tray made for you, with a mild gel"], [1.8, "Worn every day for 2 to 4 weeks"], [6, "Lighter"]],
    length: 8, done: 7, on: "row", teeth: FRONT,
  },
  WHITEN_OFFICE: {
    steps: [[0, "Gums covered, then a stronger gel goes on"], [1.6, "45 to 90 minutes in the chair"], [5.8, "Lighter the same day"]],
    length: 7.8, done: 6.8, on: "row", teeth: FRONT, whole: "shut",
  },
  BONDING: {
    steps: [[0, "A small chip"], [1.2, "Resin, shaped by hand"], [3, "A blue light sets it"], [4.2, "Polished, and done"]],
    length: 6.4, done: 5, on: "few", teeth: [21],
  },
  ALIGNERS: {
    steps: [[0, "A clear tray clicks on"], [2.8, "A new one every week or two, each a small move"], [6.4, "In line, and a retainer keeps it so"]],
    length: 9, done: 7.8, on: "row", teeth: FRONT,
  },
  BRACES: {
    steps: [[0, "Brackets and one wire go on"], [2.8, "Adjusted every 4 to 8 weeks"], [6.4, "In line, and a retainer keeps it so"]],
    length: 9, done: 7.8, on: "row", teeth: FRONT,
  },
  VENEER: {
    steps: [[0, "A thin layer comes off, for good"], [1.8, "Porcelain fronts go on"], [4.8, "A new front"]],
    length: 7, done: 5.8, on: "few", teeth: [12, 11, 21, 22],
  },
  CROWN: {
    steps: [[0, "The tooth is shaped"], [2, "A cap goes over all of it"], [3.8, "Strong again"]],
    length: 6, done: 5, on: "one", teeth: [46],
  },
  BRIDGE: {
    steps: [[0, "A gap"], [1, "The teeth beside it are shaped"], [2.8, "Three crowns in one piece"]],
    length: 6.4, done: 5.4, on: "one", teeth: [25],
  },
  IMPLANT: {
    steps: [[0, "A gap"], [1, "A post goes in and heals for 2 to 6 months"], [4.4, "A crown goes on top"]],
    length: 7.4, done: 6.4, on: "one", teeth: [25],
  },
};

/** The six front teeth of the row that a tooth is in, left to right on the screen. */
function frontRow(fdi: number) {
  const { jaw } = flatTeeth.find((t) => t.fdi === fdi)!;
  return flatTeeth.filter((t) => t.jaw === jaw && t.fdi % 10 <= 3).sort((a, b) => a.x - b.x).map((t) => t.fdi);
}

/** Which teeth to act a treatment out on: the ones a photo named, or a typical place. */
export function teethFor(code: string, named: number[] = []): number[] {
  const show = SHOWS[code] as Show | undefined;
  if (!show) return [];
  const row = (mainGroup(named) ?? []).sort((a, b) => a.x - b.x).map((t) => t.fdi);
  if (!row.length) return show.teeth;
  if (show.on === "row") return frontRow(row[0]);
  if (show.on === "few") {
    // Resin and porcelain fronts are for teeth that show.
    const seen = row.filter((fdi) => fdi % 10 <= 4);
    return seen.length ? seen.slice(0, 4) : show.teeth;
  }
  // A bridge rests on a tooth at either side, so the very last one can't be shown.
  return code === "BRIDGE" ? middleOf(row.filter((fdi) => fdi % 10 < 7)).slice(0, 1).concat(show.teeth).slice(0, 1) : middleOf(row).slice(0, 1);
}

/** Which step a moment in the loop belongs to. */
export const stepAt = (show: Show, t: number) => show.steps.filter(([at]) => t >= at).length - 1;
