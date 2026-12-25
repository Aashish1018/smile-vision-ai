/**
 * Grows the gums around the teeth and saves them as a small mesh the pages can load.
 *
 *   pnpm bake:gums
 *
 * It runs here rather than in the browser because it takes a few seconds. The shapes are in `gums.ts`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptSimplifier } from "meshoptimizer";
import { Arch, toothDistance, toToothFrame, type Jaw } from "../src/jaw/anatomy.ts";
import { clamp01, Gum, polygonise, smoothstep } from "./gums.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../src/jaw/assets");
const CELL = 0.44; // mm
const TRIANGLES: Record<Jaw, number> = { upper: 34_000, lower: 26_000 };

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
  const gum = new Gum(new Arch(jaw, true));
  const raw = polygonise(gum, CELL);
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
