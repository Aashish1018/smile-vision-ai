import { create } from "zustand";

export const CHAPTERS = ["top", "scan", "treatments", "compare", "visit", "safety", "views", "end"] as const;
export type ChapterId = (typeof CHAPTERS)[number];

/** The chapters with a name. The footer has them all. */
export const SECTIONS: { id: ChapterId; label: string }[] = [
  { id: "scan", label: "Smile scan" },
  { id: "treatments", label: "Treatments" },
  { id: "compare", label: "Why SmileOS" },
  { id: "visit", label: "Look inside" },
  { id: "safety", label: "Safety" },
  { id: "views", label: "Uses" },
];
/** Four of them are enough for the menu. */
export const MENU = SECTIONS.filter(({ id }) => ["scan", "treatments", "visit", "views"].includes(id));

export const VIEWS = ["patient", "clinic", "engineer"] as const;
export type ViewId = (typeof VIEWS)[number];
/** Where a view sits in its section, for links that jump straight to one. */
export const viewAt = (id: ViewId) => (VIEWS.indexOf(id) + 0.5) / VIEWS.length;

interface LandingState {
  /** The section being read, for the menu and anything that isn't updated every frame. */
  chapter: ChapterId;
  view: ViewId;
  /** The 3D scene has drawn its first frame. */
  ready: boolean;
  /** FDI number of the tooth under the pointer. */
  tooth: number | null;
  /** The footer is up. It has the same links as the menu, which steps aside. */
  away: boolean;
  set: (patch: Partial<Omit<LandingState, "set">>) => void;
}

export const useLanding = create<LandingState>((set) => ({
  chapter: "top",
  view: "patient",
  ready: false,
  tooth: null,
  away: false,
  set: (patch) => set(patch),
}));

/** Values that change every frame. Plain and mutable on purpose: React never re-renders for these. */
export const live = {
  scroll: 0,
  velocity: 0,
  vh: 1,
  vw: 1,
  /** Height of the 3D canvas, which on phones reaches behind the browser's bars. */
  canvas: 1,
  /** Pointer in -1..1, y up; and whether it's a mouse-like pointer that has moved over the page. */
  px: 0,
  py: 0,
  pointer: false,
  /** Set while the pointer is over a button, link or input, so the jaw behind it ignores it. */
  overUi: false,
  /** Monthly values for the clinic's bar chart, 0..1. */
  bars: new Array<number>(12).fill(0),
};
