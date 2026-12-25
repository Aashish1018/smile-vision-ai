/**
 * The gums as one smooth volume (a signed distance field): a rounded ridge along the arch, a cuff hugging every tooth and
 * a ribbed palate, all melted together. Surface nets turn that volume into triangles.
 *
 * `bake-gums.ts` grows the site's gums with it, `people/teeth.ts` those of the people in our example photos.
 */
import { gumEdge, toothDistance, toToothFrame, type Arch, type PlacedTooth } from "../src/jaw/anatomy.ts";

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Smooth minimum and maximum: blend two shapes over a distance of about k. */
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** Everything about a vertical column of the grid that doesn't depend on its height. */
interface Column {
  s: number;
  offset: number;
  inside: number;
  neck: number;
  halfDepth: number;
  near: PlacedTooth[];
  bulge: number;
}

export class Gum {
  readonly arch: Arch;
  readonly base: number;
  private readonly reach: number;

  constructor(arch: Arch) {
    this.arch = arch;
    this.base = arch.jaw === "upper" ? -23.5 : -22;
    const last = this.arch.teeth.reduce((m, t) => (Math.abs(t.s) > Math.abs(m.s) ? t : m));
    this.reach = Math.abs(last.s) + last.width / 2 - 0.5;
  }

  column(x: number, z: number): Column {
    const { s, offset } = this.arch.nearest(x, z, this.reach);
    // Neck height and thickness change smoothly from tooth to tooth.
    let w = 0;
    let neck = 0;
    let halfDepth = 0;
    let bulge = 0;
    for (const t of this.arch.teeth) {
      const k = Math.exp(-(((s - t.s) / (t.width * 0.62)) ** 2));
      w += k;
      neck += k * t.neck[1];
      halfDepth += (k * t.depth) / 2;
      bulge = Math.max(bulge, Math.exp(-(((s - t.s) / (t.width * 0.36)) ** 2)));
    }
    const near = this.arch.teeth
      .filter((t) => Math.hypot(t.neck[0] - x, t.neck[2] - z) < 11)
      .sort((p, q) => Math.abs(p.s - s) - Math.abs(q.s - s))
      .slice(0, 3);
    return { s, offset, inside: this.arch.inside(x, z), neck: neck / w, halfDepth: halfDepth / w, near, bulge };
  }

  /** Where the palate's biting-side surface sits, with its midline and ridges. */
  palateHeight(x: number, z: number, inside: number): number {
    const front = this.arch.curve.front - z;
    const vault = 1 - Math.exp(-Math.max(0, inside - 3) / 13);
    const ax = Math.abs(x);
    const midline = 0.7 * Math.exp(-((x / 0.7) ** 2)) * smoothstep(9, 14, front) * (1 - smoothstep(38, 46, front));
    const papilla = 1.1 * Math.exp(-((x / 1.5) ** 2) - ((front - 8.6) / 2.4) ** 2);
    let ridges = 0;
    for (const at of [12, 16.4, 21]) {
      const line = front + 0.03 * ax * ax - 0.42 * ax; // sweeps forward, then curls back
      ridges += 0.95 * Math.exp(-(((line - at) / 0.8) ** 2));
    }
    ridges *= smoothstep(1, 2.6, ax) * (1 - smoothstep(8, 12.5, ax)) * smoothstep(1, 5, inside);
    return -11.2 - 7.4 * vault + midline + papilla + ridges;
  }

  distance(x: number, y: number, z: number, c: Column): number {
    // The ridge: a rounded box swept along the arch, thicker at its base, swelling over each root.
    const top = c.neck + 0.6;
    const base = this.base + 3.4 * smoothstep(12, this.reach + 4, Math.abs(c.s)); // slimmer at the back
    const mid = (top + base) / 2;
    const deep = clamp01((top - y) / (top - base));
    const half = c.halfDepth + 1.7 + 1.1 * Math.sin(Math.PI * deep) + 0.9 * c.bulge * Math.sin(Math.PI * clamp01(deep * 1.1));
    const round = Math.min(half - 0.3, 6.2);
    const dx = Math.abs(c.offset + 0.3) - (half - round);
    const dy = Math.abs(y - mid) - ((top - base) / 2 - round);
    let d = Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - round;

    // A cuff around each tooth, with a scalloped edge.
    for (const t of c.near) {
      const [lx, ly, lz] = toToothFrame(t, x, y, z);
      const margin = gumEdge(t, lx);
      const shell = toothDistance(t, lx, ly, lz) - 1.25;
      d = smin(d, smax(shell, (ly - margin) * 0.75, 1.1), 1.7);
    }

    if (this.arch.jaw === "upper") {
      const surface = this.palateHeight(x, z, c.inside);
      const thick = 1.5;
      const slope = 0.86;
      let slab = (Math.abs(y - (surface - thick)) - thick) * slope;
      slab = smax(slab, c.offset, 1);
      const back = this.arch.curve.front - z - (49 - 0.012 * x * x);
      slab = smax(slab, back, 3);
      d = smin(d, slab, 4.2);
    }
    return d;
  }
}

/** The box that holds the whole gum, as its lowest and highest corner. */
export function boxAround(gum: Gum): [number[], number[]] {
  const { half, front } = gum.arch.curve;
  return [[-(half + 13), gum.base - 2, front - 58], [half + 13, -2, front + 10]];
}

/** Naive surface nets: one vertex per cell the surface passes through, joined into quads. Cells are `cell` mm wide. */
export function polygonise(gum: Gum, cell: number, [min, max] = boxAround(gum)) {
  const n = min.map((m, i) => Math.ceil((max[i] - m) / cell) + 1);
  const [nx, ny, nz] = n;
  const px = (i: number) => min[0] + i * cell;
  const py = (j: number) => min[1] + j * cell;
  const pz = (k: number) => min[2] + k * cell;

  const field = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const c = gum.column(px(i), pz(k));
      for (let j = 0; j < ny; j++) field[id(i, j, k)] = gum.distance(px(i), py(j), pz(k), c);
    }

  const cellVertex = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        const corner = (c: number) => field[id(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
        for (let c = 0; c < 8; c++)
          for (const bit of [1, 2, 4]) {
            if (c & bit) continue;
            const v0 = corner(c);
            const v1 = corner(c | bit);
            if (v0 < 0 === v1 < 0) continue;
            const t = v0 / (v0 - v1);
            sx += (c & 1) + (bit === 1 ? t : 0);
            sy += ((c >> 1) & 1) + (bit === 2 ? t : 0);
            sz += ((c >> 2) & 1) + (bit === 4 ? t : 0);
            count++;
          }
        if (!count) continue;
        cellVertex[id(i, j, k)] = pos.length / 3;
        pos.push(px(i + sx / count), py(j + sy / count), pz(k + sz / count));
      }

  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const here = field[id(i, j, k)] < 0;
        const v = (a: number, b: number, c: number) => cellVertex[id(i - a, j - b, k - c)];
        if (here !== field[id(i + 1, j, k)] < 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), !here);
        if (here !== field[id(i, j + 1, k)] < 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), !here);
        if (here !== field[id(i, j, k + 1)] < 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), !here);
      }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
