import { describe, expect, it } from "vitest";
import { straightness, type Fact, type Straightness } from "./crooked";
import type { Tooth } from "./find";
import { areaOf, boxOf, shapeOf, type Point } from "./outline";
import { measure, regularTeeth } from "./ruler";

const SCALE = 12;
type Change = (line: Point[]) => Point[];
const moved = (dx: number, dy: number): Change => (line) => line.map(([x, y]) => [x + dx * SCALE, y + dy * SCALE]);
/** Something lies in front of it: only what's to the right of this many millimetres from its left edge still shows. */
const behind = (mm: number): Change => (line) => {
  const { left } = boxOf(line);
  return line.map(([x, y]) => [Math.max(x, left + mm * SCALE), y]);
};
const lip = (mm: number): Change => (line) => {
  const { top } = boxOf(line);
  return line.map(([x, y]) => [x, Math.max(y, top + mm * SCALE)]);
};
const size = (line: Point[]) => boxOf(line).right - boxOf(line).left;
const toTooth = (outline: Point[]): Tooth => ({ outline, box: boxOf(outline), area: areaOf(outline), shape: shapeOf(outline), sure: 1, colour: [70, 2, 12] });

/** The front of a regular jaw, five teeth to each side, with some of them out of line. */
function mouth(changes: Record<number, Change> = {}, all: Change = (line) => line) {
  const teeth = regularTeeth(SCALE).filter(({ fdi }) => fdi % 10 <= 5);
  // The outline runs through every corner of the tooth, so it takes more of them for a lip to have something to cut off.
  const fine = (line: Point[]) => line.flatMap(([x, y], i): Point[] => [0, 0.25, 0.5, 0.75].map((t) => [0, 1].map((c) => [x, y][c] + t * (line[(i + 1) % line.length][c] - [x, y][c])) as Point));
  return teeth.map(({ fdi, outline }) => toTooth(all((changes[fdi] ?? ((line) => line))(fine(outline)))));
}
const look = (teeth: Tooth[]): Straightness => straightness(measure(teeth)!);
const facts = (teeth: Tooth[]) => look(teeth).facts;
const about = (mm: number) => expect.closeTo(mm, -0.31) as unknown as number;

describe("how straight the front teeth stand", () => {
  it("has nothing to say about a regular row", () => {
    const { rows, facts } = look(mouth());
    expect(facts).toEqual([]);
    expect(rows.map((r) => r.row)).toEqual(["upper", "lower"]);
    for (const { uneven, off } of rows) {
      expect(uneven).toBeLessThan(3);
      expect(off).toEqual([]);
    }
  });

  it("finds a canine that stands high above the row", () => {
    const { rows, facts } = look(mouth({ 13: moved(0, -3) }));
    expect(facts).toEqual([{ row: "upper", kind: "higher", tooth: 13, beside: 12, mm: about(3) } satisfies Fact]);
    expect(rows.map((r) => r.off)).toEqual([[13], []]);
  });

  it("finds it as well when the lip covers all the necks", () => {
    const covered = (line: Point[]) => (boxOf(line).bottom < 0 ? lip(2.5)(line) : line);
    expect(facts(mouth({ 13: moved(0, -3) }, covered))).toContainEqual(expect.objectContaining({ kind: "higher", tooth: 13 }));
  });

  it("knows which one is behind the other", () => {
    expect(facts(mouth({ 22: behind(3) }))).toContainEqual({ row: "upper", kind: "behind", tooth: 22, beside: 21, mm: about(3) });
  });

  it("doesn't take a lip for a tooth in front of it", () => {
    const corner: Change = (line) => {
      const { left, bottom } = boxOf(line);
      return line.filter(([x, y]) => x - left < 3 * SCALE && bottom - y > 4.5 * SCALE);
    };
    expect(facts(mouth({ 33: corner })).filter((f) => f.kind === "behind")).toEqual([]);
  });

  it("adds up a lot of small things, none of which would count alone", () => {
    const up = moved(0, -1);
    const { rows, facts } = look(mouth({ 13: up, 11: up, 22: up }));
    expect(facts).toEqual([]);
    expect(rows[0].uneven).toBeGreaterThan(3.6);
    expect(rows[0].off).not.toEqual([]);
    expect(rows[1].off).toEqual([]);
    expect(rows[1].uneven).toBeLessThan(3);
  });

  it("finds a gap, unless there's something in it", () => {
    const [left, right] = [moved(-0.9, 0), moved(0.9, 0)];
    const gappy = mouth({ 11: left, 12: left, 13: left, 14: left, 15: left, 21: right, 22: right, 23: right, 24: right, 25: right });
    expect(facts(gappy)).toEqual([{ row: "upper", kind: "gap", tooth: 11, beside: 21, mm: about(1.8) }]);
    expect(straightness(measure(gappy)!, () => false).facts).toEqual([]);
  });

  it("says nothing about a mouth from the side, or a row that hardly shows", () => {
    const side = regularTeeth(SCALE, { yaw: 0.45 }).filter(({ outline }) => size(outline) > 2 * SCALE);
    expect(look(side.map(({ outline }) => toTooth(outline))).rows).toEqual([]);
    const upper = mouth().slice(0, 10);
    expect(look(upper).rows.map((r) => r.row)).toEqual(["upper"]);
  });
});
