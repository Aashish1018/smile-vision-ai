/**
 * The jaw is generated from dental anatomy, not modelled by hand: average crown sizes placed along
 * an arch curve, each tooth lofted from a height profile. Pure maths with no imports, so the browser
 * builds the teeth with it and `scripts/bake-gums.ts` grows the gums around the very same shapes.
 *
 * Units are millimetres. Both arches share one local frame:
 *   x  across the mouth      z  towards the lips      +y  the way the teeth bite (0 = where they meet)
 * The upper arch is this frame turned half a turn around z.
 */

/** What makes the landing page's example mouth an example: a gap between its upper front teeth, and a chip. */
const EXAMPLE = { gap: 0.6, chipped: 21 };

export type Kind = "incisor" | "canine" | "premolar" | "molar";
export type Jaw = "upper" | "lower";

export interface ToothSpec {
  kind: Kind;
  /** Along the arch, at the widest point. */
  width: number;
  /** Lips/cheek to tongue. */
  depth: number;
  crown: number;
  root: number;
  /** Crown tipped towards the lips, in degrees. */
  lean: number;
  /** How far the biting edge stops short of the plane where the teeth meet. */
  short: number;
}

export interface PlacedTooth extends ToothSpec {
  jaw: Jaw;
  /** Position from the midline: 1 (front) to 7 (back). */
  position: number;
  /** +1 or -1: which way the tooth's own x axis has to go to move away from the midline. */
  distal: 1 | -1;
  /** FDI two-digit number, e.g. 11 for the upper right central incisor. */
  fdi: number;
  /** Neck of the tooth in the arch frame. */
  neck: [number, number, number];
  /** Unit vectors of the tooth's x (along the arch) and z (outwards) axes in the arch frame. */
  along: [number, number, number];
  out: [number, number, number];
  /** Distance along the arch from the midline, signed. */
  s: number;
  /** Has a chipped edge. */
  chipped: boolean;
}

// Average adult crowns, slightly rounded up in width for a friendlier look. Roots are shortened to
// about two thirds so the gums stay compact.
const UPPER: ToothSpec[] = [
  { kind: "incisor", width: 8.8, depth: 7.2, crown: 10.6, root: 9.5, lean: 9, short: 0 },
  { kind: "incisor", width: 6.9, depth: 6.4, crown: 9.4, root: 9.2, lean: 8, short: 0.7 },
  { kind: "canine", width: 7.7, depth: 7.9, crown: 10.4, root: 11.5, lean: 3, short: 0 },
  { kind: "premolar", width: 7.1, depth: 9.2, crown: 8.6, root: 9.4, lean: 1, short: 0.3 },
  { kind: "premolar", width: 6.9, depth: 9.2, crown: 8.1, root: 9.2, lean: 0, short: 0.3 },
  { kind: "molar", width: 10.3, depth: 11.0, crown: 7.6, root: 8.8, lean: -2, short: 0.3 },
  { kind: "molar", width: 9.6, depth: 10.8, crown: 7.2, root: 8.2, lean: -3, short: 0.5 },
];
const LOWER: ToothSpec[] = [
  { kind: "incisor", width: 5.6, depth: 6.0, crown: 8.8, root: 8.6, lean: 6, short: 0.6 },
  { kind: "incisor", width: 6.1, depth: 6.3, crown: 8.9, root: 9.2, lean: 5, short: 0.6 },
  { kind: "canine", width: 7.0, depth: 7.6, crown: 10.2, root: 10.6, lean: 2, short: 0.2 },
  { kind: "premolar", width: 7.0, depth: 7.8, crown: 8.4, root: 9.4, lean: 0, short: 0.4 },
  { kind: "premolar", width: 7.2, depth: 8.4, crown: 8.0, root: 9.4, lean: -1, short: 0.4 },
  { kind: "molar", width: 11.2, depth: 10.4, crown: 7.5, root: 8.6, lean: -4, short: 0.3 },
  { kind: "molar", width: 10.4, depth: 10.2, crown: 7.1, root: 8.2, lean: -5, short: 0.4 },
];

/** Arch curve z(x) = front - (a·t² + b·t⁴), t = |x| / half: round at the front, near-parallel sides. */
interface ArchCurve {
  half: number;
  a: number;
  b: number;
  front: number;
}
const CURVES: Record<Jaw, ArchCurve> = {
  upper: { half: 29.5, a: 14.6, b: 28.6, front: 22 },
  lower: { half: 27.6, a: 13.4, b: 27.4, front: 19.8 },
};

const SAMPLES = 1600;
const REACH = 1.26; // how far past `half` the curve is tabulated

export class Arch {
  readonly jaw: Jaw;
  readonly curve: ArchCurve;
  readonly teeth: PlacedTooth[];
  private readonly example: boolean;
  /** Signed arc length and position, tabulated from one end to the other. */
  private readonly table: { s: number; x: number; z: number }[];

  /** A regular set of teeth, or the landing page's example mouth. */
  constructor(jaw: Jaw, example = false) {
    this.jaw = jaw;
    this.example = example;
    this.curve = CURVES[jaw];
    this.table = this.tabulate();
    this.teeth = this.place(jaw === "upper" ? UPPER : LOWER);
  }

  /** How far inside the arch a point is: 0 on the curve, growing towards the throat. */
  inside(x: number, z: number): number {
    const { half, a, b, front } = this.curve;
    const t2 = (x / half) ** 2;
    return front - z - (a * t2 + b * t2 * t2);
  }

  at(s: number): { x: number; z: number; tx: number; tz: number } {
    const t = this.table;
    let lo = 0;
    let hi = t.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (t[mid].s <= s) lo = mid;
      else hi = mid;
    }
    const p = t[lo];
    const q = t[hi];
    const k = Math.min(1, Math.max(0, (s - p.s) / (q.s - p.s)));
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, tx: (q.x - p.x) / len, tz: (q.z - p.z) / len };
  }

  /** Nearest point on the stretch of arch that carries teeth: arc length, and signed offset (+ = lips). */
  nearest(x: number, z: number, reach: number): { s: number; offset: number } {
    let best = Infinity;
    let at = 0;
    this.table.forEach((p, i) => {
      if (Math.abs(p.s) > reach) return;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    });
    const p = this.table[at];
    return { s: p.s, offset: Math.sqrt(best) * (this.inside(x, z) > 0 ? -1 : 1) };
  }

  private tabulate() {
    const { half, a, b, front } = this.curve;
    const out: { s: number; x: number; z: number }[] = [];
    let s = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const t = (i / SAMPLES) * 2 * REACH - REACH;
      const x = t * half;
      const z = front - (a * t * t + b * t ** 4);
      const prev = out[out.length - 1];
      if (prev) s += Math.hypot(x - prev.x, z - prev.z);
      out.push({ s, x, z });
    }
    const middle = s / 2;
    return out.map((p) => ({ ...p, s: p.s - middle }));
  }

  private place(specs: ToothSpec[]): PlacedTooth[] {
    const teeth: PlacedTooth[] = [];
    for (const distal of [-1, 1] as const) {
      let edge = this.example && this.jaw === "upper" ? EXAMPLE.gap : 0;
      specs.forEach((spec, i) => {
        const s = distal * (edge + spec.width / 2);
        edge += spec.width * 0.985; // neighbours touch, with a hint of overlap to compress
        const { x, z, tx, tz } = this.at(s);
        const out: [number, number, number] = [-tz, 0, tx];
        // The curve runs through the contact points, so the neck of a leaning tooth sits further in.
        const back = Math.sin((spec.lean * Math.PI) / 180) * spec.crown * 0.7;
        const fdi = this.quadrant(distal) * 10 + i + 1;
        teeth.push({
          ...spec,
          jaw: this.jaw,
          position: i + 1,
          distal,
          fdi,
          chipped: this.example && fdi === EXAMPLE.chipped,
          neck: [x - out[0] * back, -spec.crown - spec.short, z - out[2] * back],
          along: [tx, 0, tz],
          out,
          s,
        });
      });
    }
    return teeth;
  }

  /** FDI quadrants, from the patient's point of view. The upper arch is turned over, which mirrors x. */
  private quadrant(side: 1 | -1): number {
    if (this.jaw === "upper") return side === 1 ? 1 : 2;
    return side === 1 ? 3 : 4;
  }
}

// ---------------------------------------------------------------------------------------------
// Tooth shapes
// ---------------------------------------------------------------------------------------------

type Curve = [at: number, value: number][];

/** Smooth interpolation through a few hand-set values (monotone between neighbours). */
function sample(curve: Curve, t: number): number {
  if (t <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [t1, v1] = curve[i];
    if (t <= t1) {
      const [t0, v0] = curve[i - 1];
      const before = curve[i - 2] ?? curve[i - 1];
      const after = curve[i + 1] ?? curve[i];
      const k = (t - t0) / (t1 - t0);
      const m0 = ((v1 - before[1]) / (t1 - before[0])) * (t1 - t0);
      const m1 = ((after[1] - v0) / (after[0] - t0)) * (t1 - t0);
      const k2 = k * k;
      const k3 = k2 * k;
      return (2 * k3 - 3 * k2 + 1) * v0 + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * v1 + (k3 - k2) * m1;
    }
  }
  return curve[curve.length - 1][1];
}

interface Cusp {
  x: number;
  z: number;
  h: number;
}

interface Profile {
  /** Half width, half depth and forward offset as a fraction of half the tooth, by crown height 0..1. */
  a: Curve;
  b: Curve;
  shift: Curve;
  /** Superellipse exponent: 2 is an ellipse, higher is squarer. */
  square: Curve;
  /** Height in mm left for the biting surface, and how much of the rim is rounded over (0..1). */
  cap: number;
  round: number;
  /** Rise of a cuspless cap: 2 is a round edge, lower is more pointed. */
  dome?: number;
  cusps: Cusp[];
}

const PROFILES: Record<Kind, Profile> = {
  incisor: {
    a: [[0, 0.74], [0.18, 0.8], [0.45, 0.93], [0.7, 1], [0.88, 0.985], [1, 0.93]],
    b: [[0, 0.9], [0.14, 0.97], [0.32, 0.9], [0.52, 0.69], [0.72, 0.49], [0.88, 0.37], [1, 0.3]],
    shift: [[0, 0], [0.14, 0], [0.32, 0.1], [0.52, 0.28], [0.72, 0.42], [0.88, 0.46], [1, 0.46]],
    square: [[0, 2], [0.4, 2.3], [1, 2.9]],
    cap: 1.5,
    round: 1,
    dome: 2.2,
    cusps: [],
  },
  canine: {
    a: [[0, 0.77], [0.3, 0.9], [0.58, 1], [0.78, 0.96], [0.92, 0.85], [1, 0.74]],
    b: [[0, 0.93], [0.16, 1], [0.42, 0.93], [0.62, 0.78], [0.82, 0.62], [1, 0.5]],
    shift: [[0, 0], [0.42, 0.06], [0.62, 0.16], [0.82, 0.25], [1, 0.28]],
    square: [[0, 2], [1, 2.2]],
    cap: 2.9,
    round: 1,
    dome: 1.35,
    cusps: [],
  },
  premolar: {
    a: [[0, 0.74], [0.3, 0.88], [0.66, 1], [0.86, 0.97], [1, 0.9]],
    b: [[0, 0.84], [0.3, 0.97], [0.55, 1], [0.82, 0.94], [1, 0.84]],
    shift: [[0, 0], [1, 0]],
    square: [[0, 2], [0.6, 2.35], [1, 2.4]],
    cap: 2.7,
    round: 0.34,
    cusps: [
      { x: 0, z: 0.52, h: 1.75 },
      { x: 0.05, z: -0.5, h: 1.2 },
    ],
  },
  molar: {
    a: [[0, 0.82], [0.28, 0.93], [0.6, 1], [0.85, 0.98], [1, 0.92]],
    b: [[0, 0.83], [0.28, 0.96], [0.5, 1], [0.8, 0.95], [1, 0.87]],
    shift: [[0, 0], [1, 0]],
    square: [[0, 2.4], [0.5, 2.9], [1, 3]],
    cap: 2.5,
    round: 0.28,
    cusps: [
      { x: -0.46, z: 0.5, h: 1.5 },
      { x: 0.42, z: 0.5, h: 1.35 },
      { x: -0.4, z: -0.5, h: 1.55 },
      { x: 0.46, z: -0.48, h: 1.15 },
    ],
  },
};

/** What changes when a tooth has to look natural instead of friendly. */
const NATURAL: Partial<Record<Kind, Partial<Profile>>> = {
  incisor: {
    a: [[0, 0.76], [0.18, 0.82], [0.45, 0.93], [0.72, 1], [0.9, 0.995], [1, 0.975]],
    square: [[0, 2], [0.4, 2.4], [1, 3.4]],
    cap: 0.8,
    dome: 7,
  },
  canine: { a: [[0, 0.77], [0.3, 0.9], [0.58, 1], [0.78, 0.99], [0.92, 0.94], [1, 0.88]], cap: 2.2, dome: 1.7 },
};

/** Cross-section of a tooth at height y above its neck (negative: root), in mm. */
export function section(tooth: ToothSpec, y: number, p = PROFILES[tooth.kind]): { a: number; b: number; shift: number; n: number } {
  const halfW = tooth.width / 2;
  const halfD = tooth.depth / 2;
  if (y >= 0) {
    const h = Math.min(1, y / (tooth.crown - p.cap));
    return {
      a: halfW * sample(p.a, h),
      b: halfD * sample(p.b, h),
      shift: halfD * sample(p.shift, h),
      n: sample(p.square, h),
    };
  }
  // Molars split into separate roots further down, so their trunk is short and stubby.
  const length = tooth.kind === "molar" ? tooth.root * 0.55 : tooth.root;
  const t = Math.min(1, -y / length);
  const taper = (1 - (tooth.kind === "molar" ? 0.22 : 0.58) * t ** 1.25) * Math.sqrt(Math.max(0, 1 - t ** 5));
  return { a: halfW * p.a[0][1] * taper, b: halfD * p.b[0][1] * taper, shift: 0, n: p.square[0][1] };
}

/** Height of the biting surface above the crown's last ring, at a point inside the rim (-1..1). */
function bite(p: Profile, x: number, z: number, r: number): number {
  const rim = 1 - p.round;
  const over = Math.max(0, (r - rim) / p.round);
  if (p.dome) return p.cap * Math.max(0, 1 - r ** p.dome) ** (p.dome > 2 ? 0.5 : 1);
  const base = p.cap * 0.46 * Math.sqrt(Math.max(0, 1 - over * over));
  // A soft maximum of cones: the creases between cusps become the grooves of the tooth.
  const sharp = 5;
  let sum = 0;
  for (const c of p.cusps) sum += Math.exp(sharp * (c.h - 3.5 * Math.hypot(x - c.x, z - c.z) ** 1.35));
  const field = Math.max(-0.55, Math.log(sum) / sharp);
  const fade = 1 - Math.min(1, Math.max(0, (r - 0.72) / 0.28)) ** 2;
  return base + field * fade;
}

export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
  /** Height above the neck as a fraction of the crown; negative on the root. Used for colouring. */
  heights: Float32Array;
  /** 0..1, how shaded a spot is: grooves of the biting surface, and sides facing the next tooth. */
  shade: Float32Array;
}

const signedPow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;

/** Skins a stack of rings, closed at both ends, into one smooth mesh. */
class Loft {
  private readonly pos: number[] = [];
  private readonly idx: number[] = [];
  private readonly h: number[] = [];
  private readonly dark: number[] = [];
  private readonly crown: number;

  constructor(crown: number) {
    this.crown = crown;
  }

  add(
    rings: [number, number, number][][],
    first: [number, number, number],
    last: [number, number, number],
    shade: (x: number, y: number, z: number) => number = () => 0,
  ) {
    const push = ([x, y, z]: [number, number, number]) => {
      this.dark.push(shade(x, y, z));
      this.pos.push(x, y, z);
      this.h.push(y / this.crown);
      return this.pos.length / 3 - 1;
    };
    const seg = rings[0].length;
    const start = push(first);
    const base = start + 1;
    for (const ring of rings) ring.forEach(push);
    const end = push(last);
    for (let j = 0; j < seg; j++) {
      const k = (j + 1) % seg;
      this.idx.push(start, base + k, base + j);
      for (let i = 0; i < rings.length - 1; i++) {
        const p = base + i * seg;
        const q = p + seg;
        this.idx.push(p + j, p + k, q + j, p + k, q + k, q + j);
      }
      const top = base + (rings.length - 1) * seg;
      this.idx.push(end, top + j, top + k);
    }
  }

  build(): MeshData {
    return {
      positions: new Float32Array(this.pos),
      indices: new Uint32Array(this.idx),
      heights: new Float32Array(this.h),
      shade: new Float32Array(this.dark),
    };
  }
}

/** Where the gum's edge crosses a crown, in mm above the neck: low in the middle of the tooth, high between neighbours. */
export function gumEdge(tooth: Pick<ToothSpec, "kind" | "width">, x: number): number {
  const across = Math.min(1.05, Math.abs(x) / (tooth.width / 2));
  return 0.6 + (tooth.kind === "incisor" || tooth.kind === "canine" ? 3.3 : 2.2) * across ** 1.9;
}

/**
 * One tooth as a mesh in its own frame: neck at the origin, crown up, lips towards +z. The site's own jaw has friendly,
 * rounded front teeth. `natural` gives them a straight edge, corners and the two faint grooves of a real tooth, for when
 * they have to pass in a photo.
 */
export function buildTooth(tooth: PlacedTooth, segments = 36, natural = false): MeshData {
  const real = natural && tooth.kind === "incisor";
  const p = natural ? { ...PROFILES[tooth.kind], ...NATURAL[tooth.kind] } : PROFILES[tooth.kind];
  const loft = new Loft(tooth.crown);
  const rings: [number, number, number][][] = [];

  const wall = tooth.crown - p.cap;
  // Front teeth round off their corners, more towards the cheek than towards the midline. The
  // rounding fades in from mid-crown, so it never folds the surface over itself.
  const corner = (x: number, y: number) => {
    if (tooth.kind !== "incisor" || y <= 0) return 0;
    const k = Math.min(1, Math.max(0, (y / wall - 0.5) / 0.5));
    const away = x * tooth.distal;
    const chip = tooth.chipped ? 1.5 * Math.exp(-(((away - 0.6) / 0.24) ** 2)) : 0;
    const rounded = real ? (away > 0 ? 1.0 * away ** 5 : 0.35 * away ** 8) : away > 0 ? 1.15 * away ** 3 : 0.5 * away ** 4;
    return -(k * k * (3 - 2 * k)) * (rounded + chip);
  };
  /** Three soft lobes on the front of the crown, strongest near the edge. */
  const lobes = (x: number, y: number, z: number) =>
    real && z > 0 && y > 0 ? 0.011 * tooth.width * (Math.cos(x * 3 * Math.PI) - 1) * z * Math.min(1, y / wall) ** 1.5 * (1 - x ** 8) : 0;
  const ringAt = (y: number, scale = 1, lift?: (x: number, z: number) => number) => {
    const { a, b, shift, n } = section(tooth, y, p);
    const ring: [number, number, number][] = [];
    for (let j = 0; j < segments; j++) {
      const th = (j / segments) * Math.PI * 2;
      const cx = signedPow(Math.cos(th), 2 / n) * scale;
      const cz = signedPow(-Math.sin(th), 2 / n) * scale;
      ring.push([cx * a, y + corner(cx, y) + (lift ? lift(cx, cz) : 0), cz * b + shift + lobes(cx, y, cz)]);
    }
    return ring;
  };

  const trunk = tooth.kind === "molar" ? tooth.root * 0.55 : tooth.root;
  for (let i = 1; i <= 12; i++) {
    const t = Math.sin((i / 12) * (Math.PI / 2)); // closer together near the tip, where it curves most
    rings.push(ringAt(-trunk * (1 - t) - 0.0001));
  }
  for (let i = 1; i <= 14; i++) rings.push(ringAt((i / 14) * wall));

  const capRings = p.cusps.length ? 16 : 10;
  for (let i = 1; i < capRings; i++) {
    const k = i / capRings;
    const r = p.cusps.length ? 1 - k : Math.cos((k * Math.PI) / 2);
    rings.push(ringAt(wall, r, (x, z) => bite(p, x * tooth.distal, z, r)));
  }
  // Melt the crown's sides into its biting surface, or the gloss shows a crease where they meet.
  const rim = 12 + 14;
  for (let pass = 0; pass < 6; pass++)
    for (let i = rim - 5; i < Math.min(rim + 5, rings.length - 1); i++)
      rings[i] = rings[i].map((v, j) => v.map((c, d) => c / 2 + (rings[i - 1][j][d] + rings[i + 1][j][d]) / 4) as typeof v);

  const { a: rimA, b: rimB, shift } = section(tooth, wall, p);
  const shade = (x: number, y: number, z: number) => {
    if (y <= 0) return 0;
    const { a } = section(tooth, y, p);
    const beside = Math.min(1, Math.max(0, (Math.abs(x) / a - 0.7) / 0.3)) ** 1.5;
    if (!p.cusps.length || y <= wall) return beside * 0.75;
    // Grooves are dark only inside the ring of cusps, never on the outer face.
    const within = Math.min(1, Math.max(0, (0.86 - Math.hypot(x / rimA, (z - shift) / rimB)) / 0.3));
    const groove = within * Math.min(1, Math.max(0, 1 - (y - wall - 0.55) / 1.7));
    return Math.max(beside * 0.75 * (1 - within), groove * 0.62);
  };
  loft.add(rings, [0, -trunk, 0], [0, wall + bite(p, 0, 0, 0), shift], shade);

  if (tooth.kind === "molar") for (const root of molarRoots(tooth)) loft.add(root.rings, root.tip, root.cap);
  return loft.build();
}

/** Two roots below, three above: what makes a molar look like a molar through see-through gums. */
function molarRoots(tooth: PlacedTooth) {
  const a = (tooth.width / 2) * 0.82;
  const b = (tooth.depth / 2) * 0.83;
  const feet =
    tooth.jaw === "lower"
      ? [
          { x: -0.5, z: 0, rx: 0.4, rz: 0.72 },
          { x: 0.5, z: 0, rx: 0.4, rz: 0.68 },
        ]
      : [
          { x: -0.5, z: 0.42, rx: 0.42, rz: 0.46 },
          { x: 0.5, z: 0.42, rx: 0.4, rz: 0.44 },
          { x: 0, z: -0.46, rx: 0.52, rz: 0.46 },
        ];
  const seg = 18;
  return feet.map((f) => {
    const at = (t: number, grow = 1) => {
      const y = -tooth.root * (0.12 + 0.88 * t);
      const splay = 1 + 0.42 * Math.sin(t * Math.PI * 0.72); // out, then curving back in
      const taper = (1 - 0.62 * t) * Math.sqrt(Math.max(0, 1 - t ** 5)) * grow;
      const ring: [number, number, number][] = [];
      for (let j = 0; j < seg; j++) {
        const th = (j / seg) * Math.PI * 2;
        ring.push([f.x * a * splay + Math.cos(th) * f.rx * a * taper, y, f.z * b * splay - Math.sin(th) * f.rz * b * taper]);
      }
      return ring;
    };
    const rings: [number, number, number][][] = [];
    for (let i = 1; i <= 12; i++) rings.push(at(1 - Math.sin((i / 12) * (Math.PI / 2))));
    const mid = (t: number): [number, number, number] => {
      const splay = 1 + 0.42 * Math.sin(t * Math.PI * 0.72);
      return [f.x * a * splay, -tooth.root * (0.12 + 0.88 * t), f.z * b * splay];
    };
    return { rings, tip: mid(1), cap: mid(0) };
  });
}

/** Rough signed distance (mm) from a point in the tooth's own frame to its surface. */
export function toothDistance(tooth: ToothSpec, x: number, y: number, z: number): number {
  const top = tooth.crown;
  const bottom = -(tooth.kind === "molar" ? tooth.root * 0.55 : tooth.root);
  const { a, b, shift, n } = section(tooth, Math.min(top, Math.max(bottom * 0.98, y)));
  const zz = z - shift;
  const r = ((Math.abs(x) / a) ** n + (Math.abs(zz) / b) ** n) ** (1 / n);
  const side = (r - 1) * Math.min(a, b);
  const above = Math.max(y - top, bottom - y);
  return above > 0 ? Math.hypot(Math.max(0, side), above) : side;
}

/** A point in the arch frame, expressed in a tooth's own frame (undoing its lean). */
export function toToothFrame(tooth: PlacedTooth, x: number, y: number, z: number): [number, number, number] {
  const dx = x - tooth.neck[0];
  const dy = y - tooth.neck[1];
  const dz = z - tooth.neck[2];
  const lx = dx * tooth.along[0] + dz * tooth.along[2];
  const lz = dx * tooth.out[0] + dz * tooth.out[2];
  const lean = (tooth.lean * Math.PI) / 180;
  const c = Math.cos(lean);
  const s = Math.sin(lean);
  return [lx, dy * c + lz * s, lz * c - dy * s];
}
