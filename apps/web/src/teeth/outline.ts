export type Point = [x: number, y: number];

/**
 * The line around everything above zero in a table of numbers, the longest one if there are several. In the table's own
 * coordinates, where the middle of the first cell is at 0, 0.
 */
export function outlineOf(value: Float32Array, columns: number, rows: number): Point[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= columns || y >= rows ? -1 : value[y * columns + x]);
  /** Where the line crosses between two neighbouring cells: one to the right (0) or one below (1). */
  const cross = (x: number, y: number, down: 0 | 1): Point => {
    const [a, b] = [at(x, y), down ? at(x, y + 1) : at(x + 1, y)];
    const t = Math.min(1, Math.max(0, a / (a - b)));
    return down ? [x, y + t] : [x + t, y];
  };
  const name = (x: number, y: number, down: 0 | 1) => ((y + 1) * (columns + 2) + x + 1) * 2 + down;
  const next = new Map<number, { to: number; point: Point }>();
  for (let y = -1; y < rows; y++)
    for (let x = -1; x < columns; x++) {
      const inside = [at(x, y) > 0, at(x + 1, y) > 0, at(x + 1, y + 1) > 0, at(x, y + 1) > 0];
      const sides = [
        { id: name(x, y, 0), point: () => cross(x, y, 0) },
        { id: name(x + 1, y, 1), point: () => cross(x + 1, y, 1) },
        { id: name(x, y + 1, 0), point: () => cross(x, y + 1, 0) },
        { id: name(x, y, 1), point: () => cross(x, y, 1) },
      ];
      // Going round a square of four cells, the line comes in where we step out of the thing, and leaves where we step in.
      const out = sides.filter((_, i) => inside[i] && !inside[(i + 1) % 4]);
      const back = sides.filter((_, i) => !inside[i] && inside[(i + 1) % 4]);
      out.forEach((from, i) => next.set(from.id, { to: back[out.length > 1 ? (i + 1) % 2 : 0].id, point: from.point() }));
    }
  let best: Point[] = [];
  while (next.size) {
    const line: Point[] = [];
    let id = next.keys().next().value!;
    for (let step = next.get(id); step; step = next.get(id)) {
      line.push(step.point);
      next.delete(id);
      id = step.to;
    }
    if (line.length > best.length) best = line;
  }
  return best;
}

/** How big it is inside an outline. */
export function areaOf(outline: Point[]): number {
  let sum = 0;
  outline.forEach(([x, y], i) => {
    const [nx, ny] = outline[(i + 1) % outline.length];
    sum += x * ny - nx * y;
  });
  return Math.abs(sum) / 2;
}

/** The outline without its dents, as if a rubber band went around it. */
export function hullOf(outline: Point[]): Point[] {
  const sorted = [...outline].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (points: Point[]) => {
    const line: Point[] = [];
    for (const p of points) {
      while (line.length > 1) {
        const [[ax, ay], [bx, by]] = line.slice(-2);
        if ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax) > 0) break;
        line.pop();
      }
      line.push(p);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function boxOf(points: Point[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [x, y] of points) {
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  return box;
}

/** Where two outlines come closest to each other: a point on each. */
export function closest(a: Point[], b: Point[]): [Point, Point] {
  let [best, far]: [[Point, Point], number] = [[a[0], b[0]], Infinity];
  for (const p of a)
    for (const q of b) {
      const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      if (d < far) [best, far] = [[p, q], d];
    }
  return best;
}

/** How far apart two outlines are at their closest, or 0 where they cross. */
export function distance(a: Point[], b: Point[]): number {
  if (inside(a, ...b[0]) || inside(b, ...a[0])) return 0;
  const [[ax, ay], [bx, by]] = closest(a, b);
  return Math.hypot(ax - bx, ay - by);
}

export function inside(outline: Point[], x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [[ax, ay], [bx, by]] = [outline[i], outline[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

export interface Shape {
  middle: Point;
  /** Which way it's longest, as an angle from the x axis, and how many times longer than across. */
  angle: number;
  longer: number;
}

export function shapeOf(outline: Point[]): Shape {
  // The moments of the area, triangle by triangle from the first corner's side of the origin.
  let [area, mx, my, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
  const [ox, oy] = outline[0];
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const [ax, ay, bx, by] = [p[0] - ox, p[1] - oy, q[0] - ox, q[1] - oy];
    const cross = ax * by - bx * ay;
    area += cross / 2;
    mx += ((ax + bx) * cross) / 6;
    my += ((ay + by) * cross) / 6;
    xx += ((ax * ax + ax * bx + bx * bx) * cross) / 12;
    yy += ((ay * ay + ay * by + by * by) * cross) / 12;
    xy += ((ax * by + 2 * ax * ay + 2 * bx * by + bx * ay) * cross) / 24;
  });
  const [cx, cy] = [mx / area, my / area];
  const [a, b, c] = [xx / area - cx * cx, xy / area - cx * cy, yy / area - cy * cy];
  const spread = Math.hypot((a - c) / 2, b);
  const [long, short] = [(a + c) / 2 + spread, Math.max(1e-9, (a + c) / 2 - spread)];
  return { middle: [ox + cx, oy + cy], angle: Math.atan2(2 * b, a - c) / 2, longer: Math.sqrt(long / short) };
}
