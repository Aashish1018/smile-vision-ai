/** The network looks at a picture of this size, the shape of a mouth with some room around it. */
export const WIDE = 768;
export const HIGH = 512;
/** Its answers come on a coarser grid, a cell for every four pixels. */
export const CELL = 4;
export const COLUMNS = WIDE / CELL;
export const ROWS = HIGH / CELL;
/** For every point it gives three answers: a part, the thing itself, and what that belongs to. */
export const ANSWERS = 3;

/** What the page asks the worker: to look at a picture, to say what's at some points of it, or only to get ready. */
export interface Asked {
  id: number;
  picture?: Float32Array<ArrayBuffer>;
  points?: Float32Array<ArrayBuffer>;
}
export type Told = { id: number; ok: true; masks?: Float32Array<ArrayBuffer>; scores?: Float32Array<ArrayBuffer> } | { id: number; ok: false; why: string };
