/** A numbered pin on the stage. The 3D scene works out where it belongs and moves it there. */
export interface Pin {
  n: number;
  /** The one or two teeth it points at. */
  teeth: number[];
  gums: boolean;
  /** Where the pin goes, and the spot its line starts from, in CSS pixels. */
  move: (x: number, y: number, fromX: number, fromY: number) => void;
}

export const pins = new Set<Pin>();

/** The words around one column of the smile score. Gets the column's middle, the tip of its tooth and its floor. */
export type ColumnLabel = (x: number, tip: number, floor: number) => void;

export const columnLabels = new Map<number, ColumnLabel>();
