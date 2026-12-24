/**
 * Grows the gums around the teeth and saves them as a small mesh the landing page can load.
 *
 *   pnpm bake:gums
 *
 * The gums are described as one smooth volume (a signed distance field): a rounded ridge along the
 * arch, a cuff hugging every tooth, and a ribbed palate, all melted together. Surface nets turn that
 * volume into triangles. It runs here rather than in the browser because it takes a few seconds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptSimplifier } from "meshoptimizer";
import { Arch, toothDistance, toToothFrame, type Jaw, type PlacedTooth } from "../src/landing/jaw/anatomy.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../src/landing/assets");
const CELL = 0.44; // mm
const TRIANGLES: Record<Jaw, number> = { upper: 34_000, lower: 26_000 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, v: number) => {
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

class Gum {
  readonly arch: Arch;
  readonly base: number;
  private readonly reach: number;

  constructor(jaw: Jaw) {
    this.arch = new Arch(jaw);
    this.base = jaw === "upper" ? -23.5 : -22;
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

    // A cuff around each tooth, scalloped: low in the middle of the tooth, high between neighbours.
    for (const t of c.near) {
      const [lx, ly, lz] = toToothFrame(t, x, y, z);
      const across = Math.min(1.05, Math.abs(lx) / (t.width / 2));
      const front = t.kind === "incisor" || t.kind === "canine";
      const papilla = front ? 3.3 : 2.2;
      const margin = 0.6 + papilla * across ** 1.9;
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

/** Naive surface nets: one vertex per cell the surface passes through, joined into quads. */
function polygonise(gum: Gum) {
  const { half, front } = gum.arch.curve;
  const min = [-(half + 13), gum.base - 2, front - 58];
  const max = [half + 13, -2, front + 10];
  const n = min.map((m, i) => Math.ceil((max[i] - m) / CELL) + 1);
  const [nx, ny, nz] = n;
  const px = (i: number) => min[0] + i * CELL;
  const py = (j: number) => min[1] + j * CELL;
  const pz = (k: number) => min[2] + k * CELL;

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

/** Surface direction, crevice darkness, thickness and region for every vertex, read from the field. */
function shade(gum: Gum, positions: Float32Array) {
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const ao = new Float32Array(count);
  const thin = new Float32Array(count);
  const palate = new Float32Array(count);
  const calm = new Float32Array(count);
  const teeth = gum.arch.teeth;
  const solid = (x: number, y: number, z: number) => {
    const c = gum.column(x, z);
    let d = gum.distance(x, y, z, c);
    for (const t of teeth) {
      if (Math.hypot(t.neck[0] - x, t.neck[2] - z) > 14) continue;
      d = Math.min(d, toothDistance(t, ...toToothFrame(t, x, y, z)));
    }
    return d;
  };
  for (let v = 0; v < count; v++) {
    let [x, y, z] = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
    const f = (a: number, b: number, c: number) => gum.distance(a, b, c, gum.column(a, c));
    const e = 0.22;
    let g = [0, 0, 0];
    for (let step = 0; step < 2; step++) {
      g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)];
      const len = Math.hypot(g[0], g[1], g[2]) || 1;
      g = g.map((q) => q / len);
      if (step === 0) {
        // Pull the vertex exactly onto the surface: this is what keeps the gloss free of ripples.
        const slope = len / (2 * e);
        const move = Math.max(-0.4, Math.min(0.4, f(x, y, z) / Math.max(0.5, slope)));
        x -= g[0] * move;
        y -= g[1] * move;
        z -= g[2] * move;
      }
    }
    positions.set([x, y, z], v * 3);
    normals.set(g, v * 3);

    let blocked = 0;
    let weight = 1;
    for (const h of [0.8, 1.8, 3.4, 5.6]) {
      blocked += weight * Math.max(0, h - solid(x + g[0] * h, y + g[1] * h, z + g[2] * h)) / h;
      weight *= 0.62;
    }
    ao[v] = clamp01(1 - blocked * 0.5);
    let depth = 0;
    for (const h of [1, 2, 3.5, 5]) if (f(x - g[0] * h, y - g[1] * h, z - g[2] * h) < 0) depth = h;
    thin[v] = 1 - depth / 5;
    const c = gum.column(x, z);
    // Fine detail stays at the gum line and on the palate; everything below gets a calm, liquid gloss.
    const roof = gum.arch.jaw === "upper" ? smoothstep(1, 3, -c.offset - c.halfDepth) * smoothstep(0, 0.3, g[1]) : 0;
    calm[v] = (0.3 + 0.7 * smoothstep(0, 4, c.neck - y)) * (1 - roof);
    palate[v] = gum.arch.jaw === "upper" ? smoothstep(0.5, 3.5, -c.offset - c.halfDepth - 1.4) : 0;
  }
  return { normals, ao, thin, palate, calm };
}

/** Averages each normal with its neighbours', so reflections flow over the places where shapes were blended. */
function smoothNormals(indices: Uint32Array, normals: Float32Array, amount: Float32Array, passes = 40) {
  for (let pass = 0; pass < passes; pass++) {
    const sum = new Float32Array(normals.length);
    for (let t = 0; t < indices.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = indices[t + e] * 3;
        const b = indices[t + ((e + 1) % 3)] * 3;
        for (let i = 0; i < 3; i++) {
          sum[a + i] += normals[b + i];
          sum[b + i] += normals[a + i];
        }
      }
    for (let v = 0; v < amount.length; v++) {
      const n = [0, 1, 2].map((i) => sum[v * 3 + i]);
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      const mixed = n.map((c, i) => normals[v * 3 + i] * (1 - amount[v] * 0.85) + (c / len) * amount[v] * 0.85);
      const size = Math.hypot(mixed[0], mixed[1], mixed[2]) || 1;
      for (let i = 0; i < 3; i++) normals[v * 3 + i] = mixed[i] / size;
    }
  }
}

/**
 * File layout (little-endian): Uint32 vertexCount, indexCount; Float32 min[3], size[3];
 * Uint16 positions xyz + pad; Int8 normals xyz + pad; Uint8 ao, thin, palate + pad; Uint16 indices.
 */
function pack(
  positions: Float32Array,
  indices: Uint32Array,
  s: { normals: Float32Array; ao: Float32Array; thin: Float32Array; palate: Float32Array },
): Buffer {
  const count = positions.length / 3;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  positions.forEach((v, i) => {
    lo[i % 3] = Math.min(lo[i % 3], v);
    hi[i % 3] = Math.max(hi[i % 3], v);
  });
  const buf = Buffer.alloc(32 + count * 16 + indices.length * 2);
  let o = 0;
  o = buf.writeUInt32LE(count, o);
  o = buf.writeUInt32LE(indices.length, o);
  for (const v of lo) o = buf.writeFloatLE(v, o);
  for (let i = 0; i < 3; i++) o = buf.writeFloatLE(hi[i] - lo[i], o);
  for (let v = 0; v < count; v++) {
    for (let i = 0; i < 3; i++) o = buf.writeUInt16LE(Math.round(((positions[v * 3 + i] - lo[i]) / (hi[i] - lo[i])) * 65535), o);
    o += 2;
  }
  for (let v = 0; v < count; v++) {
    for (let i = 0; i < 3; i++) o = buf.writeInt8(Math.round(s.normals[v * 3 + i] * 127), o);
    o += 1;
  }
  for (let v = 0; v < count; v++) {
    for (const a of [s.ao, s.thin, s.palate]) o = buf.writeUInt8(Math.round(a[v] * 255), o);
    o += 1;
  }
  for (const i of indices) o = buf.writeUInt16LE(i, o);
  return buf;
}

await MeshoptSimplifier.ready;
mkdirSync(OUT, { recursive: true });
const only = process.argv[2] as Jaw | undefined; // `pnpm bake:gums lower` redoes one jaw
for (const jaw of (["upper", "lower"] as const).filter((j) => !only || j === only)) {
  const t0 = performance.now();
  const gum = new Gum(jaw);
  const raw = polygonise(gum);
  const [kept] = MeshoptSimplifier.simplify(raw.indices, raw.positions, 3, TRIANGLES[jaw] * 3, 0.02);
  const [remap, unique] = MeshoptSimplifier.compactMesh(kept);
  const positions = new Float32Array(unique * 3);
  for (let v = 0; v < remap.length; v++) if (remap[v] !== 0xffffffff) positions.set(raw.positions.subarray(v * 3, v * 3 + 3), remap[v] * 3);
  if (unique > 65_535) throw new Error(`${unique} vertices don't fit 16-bit indices`);
  const surface = shade(gum, positions);
  smoothNormals(kept, surface.normals, surface.calm);
  const buf = pack(positions, kept, surface);
  writeFileSync(join(OUT, `gum-${jaw}.bin`), buf);
  const seconds = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`${jaw}: ${raw.indices.length / 3} → ${kept.length / 3} triangles, ${unique} vertices, ${(buf.length / 1024).toFixed(0)} KB, ${seconds}s`);
}
