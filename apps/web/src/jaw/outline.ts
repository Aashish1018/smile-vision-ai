/**
 * The mouth map as flat outlines, worked out from the same anatomy as the 3D jaw. Seen the way a dentist
 * charts it: the upper arch above, the lower below, the patient's right on the left. Units are millimetres.
 */
import { Arch, section, type Jaw, type PlacedTooth } from "./anatomy";

/** Half the distance between the two arches' own origins, and the size of the whole map around its middle. */
const APART = 31;
export const MAP = { width: 78, height: 128 } as const;
/** The 3D jaw lies down into the same map: this far from its middle each arch's own origin ends up. */
export const ARCH_ORIGIN = APART - 11;
/** The gums are a band this wide, a little further in than the middle of the teeth. */
const GUM = { width: 18.4, shift: -0.6 } as const;

export interface FlatTooth {
  fdi: number;
  jaw: Jaw;
  /** Outline of the crown, as an SVG path. */
  path: string;
  /** Middle of the crown, and the unit vector pointing out of the mouth there. */
  x: number;
  y: number;
  out: [number, number];
  /** From the middle of the crown to its outer face. */
  reach: number;
  /** Place along its arch, from the middle: what comes next to what. */
  s: number;
}

type Point = [number, number];

/** From the arch's own frame to the map. The upper arch is turned over in the mouth, which mirrors it. */
const toMap = (jaw: Jaw, x: number, z: number): Point => (jaw === "upper" ? [-x, -z + 6 - APART] : [x, z - 6 + APART]);

const at = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const line = (points: Point[]) => `M${points.map(at).join("L")}`;
/** The same, but bending gently past every point in between instead of turning at it. */
const curve = (points: Point[]) => {
  const between = points.slice(1, -2).map((p, i): string => {
    const next = points[i + 2];
    return `Q${at(p)} ${at([(p[0] + next[0]) / 2, (p[1] + next[1]) / 2])}`;
  });
  return `M${at(points[0])}${between.join("")}Q${points.slice(-2).map(at).join(" ")}`;
};

function crown(tooth: PlacedTooth): FlatTooth {
  // Front teeth lean, so their edge sits further out than their neck; the outline is taken where they're widest.
  const { a, b, shift, n } = section(tooth, tooth.crown * (tooth.kind === "incisor" || tooth.kind === "canine" ? 0.4 : 0.6));
  const lean = Math.sin((tooth.lean * Math.PI) / 180) * tooth.crown * 0.7;
  const spot = (across: number, deep: number): Point =>
    toMap(
      tooth.jaw,
      tooth.neck[0] + tooth.along[0] * across + tooth.out[0] * deep,
      tooth.neck[2] + tooth.along[2] * across + tooth.out[2] * deep,
    );
  const outline: Point[] = [];
  for (let i = 0; i < 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    const round = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / n);
    outline.push(spot(round(Math.cos(t)) * a * 0.97, round(Math.sin(t)) * b + shift + lean));
  }
  const [x, y] = spot(0, shift + lean);
  const [ox, oy] = spot(0, shift + lean + 1);
  return { fdi: tooth.fdi, jaw: tooth.jaw, path: `${line(outline)}Z`, x, y, out: [ox - x, oy - y], reach: b, s: tooth.s };
}

/** The line the gums follow around one arch, from one last molar to the other. */
function gums(jaw: Jaw): string {
  const arch = new Arch(jaw);
  const last = Math.max(...arch.teeth.map((t) => Math.abs(t.s) + t.width / 2)) - 5.5;
  const points: Point[] = [];
  for (let i = 0; i <= 60; i++) {
    const { x, z, tx, tz } = arch.at(-last + (i / 60) * 2 * last);
    points.push(toMap(jaw, x - tz * GUM.shift, z + tx * GUM.shift));
  }
  return line(points);
}

const JAWS = ["upper", "lower"] as const;
export const flatTeeth: FlatTooth[] = JAWS.flatMap((jaw) => new Arch(jaw).teeth.map(crown));
export const flatGums = {
  lines: JAWS.map(gums),
  width: GUM.width,
  /** The roof of the mouth, inside the upper arch. Its far edge bulges towards the throat. */
  palate: `${gums("upper")}Q0 6 ${gums("upper").slice(1).split("L")[0]}Z`,
};

const byFdi = new Map(flatTeeth.map((t) => [t.fdi, t]));

/** The teeth a note is about, split by arch and in order along it. Teeth that aren't on the map are left out. */
export function groups(teeth: number[]): FlatTooth[][] {
  const known = teeth.flatMap((fdi) => byFdi.get(fdi) ?? []);
  return JAWS.map((jaw) => known.filter((t) => t.jaw === jaw).sort((a, b) => a.s - b.s)).filter((g) => g.length > 0);
}

/** Teeth in both arches can't be looked at up close together. This is the row to look at: the longer one. */
export const mainGroup = (teeth: number[]): FlatTooth[] | undefined => groups(teeth).sort((a, b) => b.length - a.length)[0];

/** The one or two teeth in the middle of a group, for a pin to point at. */
export function middleOf<T>(group: T[]): T[] {
  const half = group.length / 2;
  return group.length % 2 ? [group[Math.floor(half)]] : group.slice(half - 1, half + 1);
}

/** A line along the outer edge of the gums next to these teeth, for notes about the gums. */
export function gumLine(group: FlatTooth[]): string {
  const beside = (t: FlatTooth, along: number): Point => {
    const [ox, oy] = t.out;
    const far = t.reach + 2.6;
    const k = t.jaw === "upper" ? -along : along;
    return [t.x + ox * far + oy * k, t.y + oy * far - ox * k];
  };
  // Past the middle of the first and the last tooth, so one tooth gets a line too.
  return curve([beside(group[0], -3), ...group.map((t) => beside(t, 0)), beside(group[group.length - 1], 3)]);
}
