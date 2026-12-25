import type { Vector3 } from "three";

/** Page elements that stick to a point in the 3D scene, such as the notes on the mouth map. */
export interface Anchor {
  /** Writes the point's world position into the vector. */
  at: (target: Vector3) => void;
  /** Receives the point in CSS pixels, every frame. */
  move: (x: number, y: number) => void;
}
export const anchors = new Set<Anchor>();
