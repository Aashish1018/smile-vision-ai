import { useEffect } from "react";
import { create } from "zustand";
import type { Mark } from "@/jaw/MouthMap";
import type { Fix } from "./fixes";

/** A numbered note, as the stage shows it: on the map, and beside the tooth when you fly up to it. */
export interface Note extends Mark {
  title: string;
  /** Such as "82% sure". */
  sure: string;
}

/** What the jaw on the app's screens is doing. Each page, or part of a page, asks for one. */
export type Act =
  /** Facing you, following the pointer. */
  | "hello"
  /** Both arches folded out into the mouth map, with the notes on it. */
  | "map"
  /** Shut, teeth showing, like in the photo. Whitens along with the before/after slider. */
  | "smile"
  /** The front teeth become the columns of a chart. */
  | "chart"
  /** Showing how to stand for the photo: turns away, comes back, and is framed. */
  | "pose"
  /** Blowing bubble gum while a photo is being checked. `live.gum` says how big. */
  | "blow"
  /** Chewing on something. */
  | "think"
  /** Answering a question. */
  | "talk"
  /** Acting out the treatment in `fix`. */
  | "fix"
  /** Getting its teeth brushed. `live.brushEnd` says until when. */
  | "brush"
  /** An instant camera: a print of `live.photo` slides out between the teeth. */
  | "print"
  /** A front tooth has fallen out. */
  | "lost"
  /** Out of sight: the page shows a person's own smile in its place, see `OnStage`. */
  | "mirror";

/** The tooth that falls out: one of the two front teeth, because nobody misses that. */
export const LOST = 21;

/** One column of the chart. */
export interface Column {
  name: string;
  /** Out of 100. */
  value: number;
  /** What to write above it, if that's not the value. */
  label?: string;
  /** The page it opens. */
  to?: string;
}

interface StageState {
  /** What the part of the page in the middle of the screen asks for. Read it with `actOf`. */
  act: Act;
  /** Something here needs a dentist: the stage goes dark and quiet. */
  serious: boolean;
  /** What the chart shows: one to eight columns. */
  columns: Column[];
  /** The treatment being acted out, and which step of it is on. */
  fix: Fix | null;
  step: number | null;
  notes: Note[];
  /** The note being looked at up close. */
  picked: number | null;
  /** The note being pointed at in the list. */
  hinted: number | null;
  /** The notes of a scan that's being pointed at. The jaw shows them for as long as you do. */
  peek: Note[] | null;
  /** The tooth that fell out has been put back, by a click on it or on the page. */
  found: boolean;
  /** The 3D scene has drawn its first frame. */
  ready: boolean;
}

const EMPTY = {
  act: "hello" as Act, serious: false, columns: [] as Column[], notes: [] as Note[], picked: null, hinted: null, peek: null, fix: null, step: null, found: false,
};
export const useStage = create<StageState>(() => ({ ...EMPTY, ready: false }));

export const setStage = (scene: Partial<StageState>) => useStage.setState(scene);
export const clearStage = () => useStage.setState(EMPTY);

/** What the jaw does right now. What you've pressed or point at comes before whatever part of the page you're at. */
export const actOf = ({ act, picked, peek }: StageState): Act => (picked === null && !peek ? act : "map");
export const notesOf = ({ notes, peek }: StageState): Note[] => peek ?? notes;

/** Shows a note up close, or with `null` goes back to what the page wants. */
export function pick(n: number | null) {
  live.pickedAt = window.scrollY;
  setStage({ picked: n, hinted: null });
}

/** Lets go of a pressed note once you've scrolled on to another part of the page. */
export function letGo() {
  const { act, picked } = useStage.getState();
  if (picked !== null && act !== "map" && Math.abs(window.scrollY - live.pickedAt) > 160) setStage({ picked: null });
}

/** Values that change every frame. Plain and mutable on purpose: React never re-renders for these. */
export const live = {
  /** The part of the stage the menu and buttons leave free, in CSS pixels. The jaw fits itself into it. */
  room: { x: 0, y: 0, w: 1, h: 1 },
  /** The pointer on the stage, -1..1 with y up. */
  pointer: { x: 0, y: 0, on: false },
  /** How far a drag has turned the jaw since the last frame, in pixels, and whether it's still held. */
  drag: { x: 0, y: 0, on: false },
  /** 0..1, how loudly the jaw is talking. */
  talk: 0,
  /** 0..1, how much of the photo's "before" is showing. */
  before: 0.5,
  /** Where the page was scrolled to when a note was pressed. */
  pickedAt: 0,
  /** Bubble gum: 0 is none, 1 a full bubble, and 2 bursts it. */
  gum: 0,
  /** The address of the photo to see inside the bubble, or on the print. */
  photo: null as string | null,
  /** When the two minutes of brushing are over, as a timestamp. Null before they start. */
  brushEnd: null as number | null,
};

/** The photo that the jaw hands out in the act "print". */
export function usePrint(photo: string | null) {
  useEffect(() => {
    live.photo = photo;
    scene.redraw();
    return () => void (live.photo = null);
  }, [photo]);
}

/** How the page talks to the 3D scene, which fills these in when it's there. */
export const scene = {
  /** Asks for a new frame: the scene only draws when something has changed. */
  redraw: () => {},
  /** The stage was clicked. */
  tap: () => {},
  /** Something went well: a wave runs through the teeth. */
  cheer: () => {},
};
