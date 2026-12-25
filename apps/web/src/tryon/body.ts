import type { Point } from "@/teeth/outline";
import { turned } from "@/teeth/rows";

/** In so many directions we say how far a tooth reaches. */
export const WAYS = 96;

/** A tooth as something that can be moved, turned and stretched: a tilted box, and how far it reaches from the middle of that box. */
export interface Body {
  middle: Point;
  /** How far the box is tilted, as an angle. */
  lean: number;
  /** Half the box's width and height. */
  wide: number;
  high: number;
  /** How far the tooth reaches in every direction, with the box stretched to a square from -1 to 1. */
  reach: Float32Array;
}

/** The angle of each of them. */
export const wayOf = (k: number) => (2 * Math.PI * k) / WAYS;

/** How far an outline goes in every direction from the point 0, 0. The furthest place counts where it folds back. */
function reachOf(outline: Point[]): Float32Array {
  return Float32Array.from({ length: WAYS }, (_, k) => {
    const [dx, dy] = [Math.cos(wayOf(k)), Math.sin(wayOf(k))];
    return outline.reduce((far, [ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length];
      const [ex, ey] = [bx - ax, by - ay];
      const cross = dx * ey - dy * ex;
      const along = (ax * dy - ay * dx) / cross;
      return cross && along >= 0 && along <= 1 ? Math.max(far, (ax * ey - ay * ex) / cross) : far;
    }, 0.05);
  });
}

export function bodyOf(outline: Point[], lean: number): Body {
  const lying = outline.map((p) => turned(p, lean));
  const [xs, ys] = [lying.map((p) => p[0]), lying.map((p) => p[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [x, y, wide, high] = [(left + right) / 2, (top + bottom) / 2, (right - left) / 2, (bottom - top) / 2];
  return { middle: turned([x, y], -lean), lean, wide, high, reach: reachOf(lying.map(([px, py]): Point => [(px - x) / wide, (py - y) / high])) };
}

/** How far it reaches in the direction of this angle, as a share of its box. */
export function reachAt({ reach }: Body, angle: number): number {
  const at = ((angle / (2 * Math.PI)) * WAYS + 2 * WAYS) % WAYS;
  const k = Math.floor(at);
  return reach[k] + (at - k) * (reach[(k + 1) % WAYS] - reach[k]);
}

/** From the square around a body to the picture. */
export function toPicture({ middle, lean, wide, high }: Body, [x, y]: Point): Point {
  const [dx, dy] = turned([x * wide, y * high], -lean);
  return [middle[0] + dx, middle[1] + dy];
}

export const outlineOf = (body: Body): Point[] =>
  Array.from(body.reach, (r, k) => toPicture(body, [r * Math.cos(wayOf(k)), r * Math.sin(wayOf(k))]));

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Every direction's value, worked out from those around it, `far` steps to each side: `of` is the mean, the most or the least of them. */
export const around = (reach: Float32Array, far: number, of: (near: number[]) => number): Float32Array =>
  reach.map((_, k) => of(Array.from({ length: 2 * far + 1 }, (_, i) => reach[(k + i - far + WAYS) % WAYS])));
export const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Part of the way from one body to another. */
export const between = (a: Body, b: Body, t: number): Body => ({
  middle: [mix(a.middle[0], b.middle[0], t), mix(a.middle[1], b.middle[1], t)],
  lean: mix(a.lean, b.lean, t),
  wide: mix(a.wide, b.wide, t),
  high: mix(a.high, b.high, t),
  reach: a.reach.map((r, k) => mix(r, b.reach[k], t)),
});
