import { describe, expect, it } from "vitest";
import type { Tooth } from "@/teeth/find";
import { areaOf, boxOf, distance, shapeOf, type Point } from "@/teeth/outline";
import { turned } from "@/teeth/rows";
import { measure, regularTeeth } from "@/teeth/ruler";
import { outlineOf } from "./body";
import { changeOf } from "./change";
import { plan, type Move } from "./plan";

const SCALE = 12;
type Shift = (line: Point[]) => Point[];
const moved = (dx: number, dy: number): Shift => (line) => line.map(([x, y]) => [x + dx * SCALE, y + dy * SCALE]);
/** Something lies in front of it: only what's to the right of this many millimetres from its left edge still shows. */
const behind = (mm: number): Shift => (line) => {
  const { left } = boxOf(line);
  return line.map(([x, y]) => [Math.max(x, left + mm * SCALE), y]);
};
const lip = (mm: number): Shift => (line) => {
  const { top } = boxOf(line);
  return line.map(([x, y]) => [x, Math.max(y, top + mm * SCALE)]);
};
const same: Shift = (line) => line;
/** A neck that isn't covered by a lip ends round. */
const roundNeck: Shift = (line) => {
  const { left, right, top } = boxOf(line);
  return line.map(([x, y]) => [x, Math.max(y, top + 0.5 * (right - left) * Math.abs((2 * x - left - right) / (right - left)) ** 2)]);
};
/** The outline runs through every corner of the tooth, so it takes more of them for a lip to have something to cut off. */
const finer = (line: Point[]) =>
  line.flatMap(([x, y], i) => {
    const [nx, ny] = line[(i + 1) % line.length];
    return [0, 0.25, 0.5, 0.75].map((t): Point => [x + t * (nx - x), y + t * (ny - y)]);
  });
const toTooth = (outline: Point[]): Tooth => ({ outline, box: boxOf(outline), area: areaOf(outline), shape: shapeOf(outline), sure: 1, colour: [70, 2, 12] });

interface How {
  all?: Shift;
  without?: number[];
  /** The photo ends in the middle of these. */
  cut?: number[];
  pose?: object;
}
/** The front of a regular jaw, five teeth to each side, with some of them out of line and some not found. */
function look(changes: Record<number, Shift> = {}, { all = same, without = [], cut = [], pose = {} }: How = {}) {
  const teeth = regularTeeth(SCALE, pose).filter(({ fdi }) => fdi % 10 <= 5 && !without.includes(fdi));
  const fit = measure(teeth.map(({ fdi, outline }) => ({ ...toTooth(all((changes[fdi] ?? same)(finer(outline)))), cut: cut.includes(fdi) })))!;
  const moves = plan(fit);
  const of = (fdi: number) => moves.find((m) => m.match.fdi === fdi)!;
  return { fit, moves, of, change: changeOf(moves, fit) };
}
/** What an upper tooth does, in millimetres: how far to the right it goes, how far its biting edge and its neck come down, and how much wider it gets. */
function does({ from, to }: Move) {
  const [a, b] = [from, to].map((body) => boxOf(outlineOf(body)));
  return [to.middle[0] - from.middle[0], b.bottom - a.bottom, b.top - a.top, 2 * (to.wide - from.wide)].map((v) => v / SCALE);
}
const apart = (a: Move, b: Move) => distance(outlineOf(a.to), outlineOf(b.to)) / SCALE;
const about = (mm: number) => expect.closeTo(mm, -0.31) as unknown as number;

describe("where teeth go", () => {
  const tilted: Shift = (line) => line.map((p) => turned(p, 0.2));
  it.each([["from the front", {}], ["with the head tilted", { all: tilted }], ["a little from the side", { pose: { yaw: 0.2 } }], ["a little from below", { pose: { pitch: 0.15 } }]])(
    "a regular row stays as it is, %s",
    (_, how) => {
      const { moves, change } = look({}, how);
      expect(moves).toHaveLength(16);
      expect(moves.filter((m) => m.far).map((m) => m.match.fdi)).toEqual([]);
      expect(change).toEqual({ steps: [], unseen: [] });
    },
  );

  it("a canine that stands high comes down into the row, neck and all", () => {
    const { of, change } = look({ 13: (line) => moved(0, -3)(roundNeck(line)) });
    expect(does(of(13))).toEqual([about(0), about(3), about(3), about(0)]);
    for (const fdi of [12, 11, 21, 22, 23]) expect(Math.hypot(...does(of(fdi)))).toBeLessThan(0.5);
    expect(change.steps).toEqual([{ kind: "down", upper: true, teeth: [13], by: 3 }]);
  });

  it("where a lip lies over its neck, more of it comes out from there", () => {
    const covered = (line: Point[]) => (boxOf(line).bottom < 0 ? lip(2.5)(line) : line);
    expect(does(look({ 13: moved(0, -3) }, { all: covered }).of(13))).toEqual([about(0), about(3), about(0), about(0)]);
  });

  it("a gap closes, because both sides of the row move", () => {
    const out = Object.fromEntries([13, 12, 11, 21, 22, 23].map((fdi) => [fdi, moved(fdi < 20 ? -1 : 1, 0)]));
    const { of, change } = look(out);
    expect(does(of(11))).toEqual([about(1), about(0), about(0), about(0)]);
    expect(does(of(21))).toEqual([about(-1), about(0), about(0), about(0)]);
    expect(apart(of(11), of(21))).toBeLessThan(0.4);
    expect(change.steps).toEqual([{ kind: "gap", upper: true, teeth: [11, 21], by: about(2) }]);
  });

  it("a tooth that's half behind its neighbour comes out, in a natural width", () => {
    // The rest of the row has moved up, as it does where there's no room.
    const { of, change } = look({ 22: (line) => behind(2)(moved(-2, 0)(line)), 23: moved(-2, 0), 24: moved(-2, 0), 25: moved(-2, 0) });
    const [today, then] = [of(22).from.wide, of(22).to.wide].map((v) => (2 * v) / SCALE);
    const whole = (2 * look().of(22).from.wide) / SCALE;
    expect(today).toBeLessThan(0.7 * whole);
    expect(then).toBeGreaterThan(0.85 * whole);
    expect(then).toBeLessThan(1.05 * whole);
    expect(apart(of(21), of(22))).toBeLessThan(0.4);
    expect(change.steps[0]).toMatchObject({ kind: "out", teeth: [22] });
  });

  it("a chip stays: braces don't mend it", () => {
    const chip: Shift = (line) => {
      const { right, bottom } = boxOf(line);
      return line.filter(([x, y]) => !(x > right - 3 * SCALE && y > bottom - 3 * SCALE)).concat([[right, bottom - 3 * SCALE], [right - 3 * SCALE, bottom - 3 * SCALE], [right - 3 * SCALE, bottom]] as Point[]);
    };
    const sorted = (line: Point[]) => {
      const { middle } = shapeOf(line);
      return [...line].sort((a, b) => Math.atan2(a[1] - middle[1], a[0] - middle[0]) - Math.atan2(b[1] - middle[1], b[0] - middle[0]));
    };
    const { of } = look({ 11: (line) => sorted(chip(moved(0, -2)(line))) });
    const { from, to } = of(11);
    expect(does(of(11))[1]).toBeGreaterThan(1);
    // The corner that's gone, between the biting edge and the side of the other front tooth.
    for (const k of [10, 11, 12, 13, 14]) expect(to.reach[k]).toBeCloseTo(from.reach[k], 1);
  });
});

describe("where we can't tell, nothing moves", () => {
  it("next to a tooth that we didn't find, nobody moves away or closer", () => {
    const { of, change } = look({ 13: moved(-1.5, 0) }, { without: [12] });
    expect(does(of(13))[0]).toBe(0);
    expect(change.unseen).toEqual([12]);
    expect(change.steps).toEqual([]);
  });

  it("a tooth that the photo cuts off stays, because nobody knows what the rest of it looks like", () => {
    const high = { 13: (line: Point[]) => moved(0, -3)(roundNeck(line)) };
    expect(look(high).of(13).far).toBeGreaterThan(2);
    const { of, change } = look(high, { cut: [13] });
    expect(of(13)).toMatchObject({ far: 0, stays: true });
    expect(change).toEqual({ steps: [], unseen: [13] });
  });

  it("a tooth that fits nowhere keeps its room", () => {
    // Everything on the left side stands 3 mm too close to the middle, so the first small molar is taken for the canine.
    const { fit, of } = look({ 22: (line) => behind(3)(moved(-3, 0)(line)), 23: moved(-3, 0), 24: moved(-3, 0), 25: moved(-3, 0) });
    const [stray] = fit.strays;
    expect(stray.box.left).toBeGreaterThan(of(22).match.tooth.box.left);
    expect(stray.box.right).toBeLessThan(of(23).match.tooth.box.right);
    expect(boxOf(outlineOf(of(22).to)).right).toBeLessThan(stray.box.left + 0.5 * SCALE);
    expect(boxOf(outlineOf(of(23).to)).left).toBeGreaterThan(stray.box.right - 0.5 * SCALE);
  });

  it("two teeth in one outline stay, and it says so", () => {
    const teeth = regularTeeth(SCALE).filter(({ fdi }) => [41, 42].includes(fdi)).flatMap(({ outline }) => outline);
    const { right } = boxOf(teeth);
    const { moves, change } = look({ 41: (line) => line.map(([x, y]) => [x < boxOf(line).left + 0.5 * SCALE ? boxOf(teeth).left : Math.min(x, right), y]) }, { without: [42] });
    expect(moves.filter((m) => m.far)).toEqual([]);
    expect(change).toEqual({ steps: [], unseen: [42, 41] });
  });

  it("a head that's turned far away", () => {
    const { fit, moves } = look({ 13: moved(0, -3) });
    expect(moves).not.toEqual([]);
    expect(plan({ ...fit, pose: { ...fit.pose, yaw: 0.6 } })).toEqual([]);
  });
});
