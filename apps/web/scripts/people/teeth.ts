/**
 * Writes the mouths for the photo studio: every tooth of each person in people.json, and gums grown around exactly those
 * teeth. It's the same maths that draws the jaw on the site, only finer and with natural front teeth.
 *
 *   node scripts/people/teeth.ts [person]                  -> scripts/people/.work/<person>.mouth.json
 *   PEOPLE=some.json WORK=folder node .../teeth.ts         the same for other people, as services/teeth does by the thousand
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Arch, buildTooth, gumEdge, type PlacedTooth } from "../../src/jaw/anatomy.ts";
import { Gum, polygonise } from "../gums.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORK = process.env.WORK ?? join(HERE, ".work");
const PEOPLE = process.env.PEOPLE ?? join(HERE, "people.json");
const round = (a: Iterable<number>, digits = 3) => Array.from(a, (v) => Number(v.toFixed(digits)));

interface Mouth {
  /** They fell out, or never came. The gum closes over them. */
  missing?: number[];
  chipped: number[];
  /** By tooth: millimetres away from the midline, millimetres forwards, degrees turned around its own axis, and millimetres towards the gum. */
  moved: Record<string, [aside: number, forward: number, turn: number, high?: number]>;
}

/** Puts a tooth out of line, and turns its directions with it. */
function move(tooth: PlacedTooth, [aside, forward, turn, high = 0]: Mouth["moved"][string]) {
  const { neck, along, out, distal } = tooth;
  const a = (turn * Math.PI) / 180;
  tooth.neck = neck.map((v, i) => v + along[i] * aside * distal + out[i] * forward - (i === 1 ? high : 0)) as typeof neck;
  tooth.along = along.map((v, i) => v * Math.cos(a) - out[i] * Math.sin(a)) as typeof along;
  tooth.out = out.map((v, i) => v * Math.cos(a) + along[i] * Math.sin(a)) as typeof out;
}

mkdirSync(WORK, { recursive: true });
const people = JSON.parse(readFileSync(PEOPLE, "utf8")) as Record<string, { teeth: Mouth }>;
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(people)) {
  const mouth = people[name].teeth;
  const arches = (["upper", "lower"] as const).map((jaw) => new Arch(jaw));
  for (const arch of arches) arch.teeth.splice(0, Infinity, ...arch.teeth.filter((t) => !mouth.missing?.includes(t.fdi)));
  for (const tooth of arches.flatMap((arch) => arch.teeth)) {
    tooth.chipped = mouth.chipped.includes(tooth.fdi);
    tooth.width *= 1.03; // real neighbours press against each other
    if (mouth.moved[tooth.fdi]) move(tooth, mouth.moved[tooth.fdi]);
  }
  const teeth = arches.flatMap((arch) =>
    arch.teeth.map((tooth) => {
      const { positions, indices, heights, shade } = buildTooth(tooth, 72, true);
      return {
        ...tooth,
        positions: round(positions, 4),
        indices: Array.from(indices),
        heights: round(heights),
        shade: round(shade),
        /** How far each point is above the gum's edge, in mm. */
        bare: round(heights.map((h, i) => h * tooth.crown - gumEdge(tooth, positions[i * 3]))),
      };
    }),
  );
  // Only what a photo can show: the front, and not much below the teeth.
  const gums = arches.map((arch) => {
    const { front } = arch.curve;
    const mesh = polygonise(new Gum(arch), 0.32, [[-27, -16, front - 27], [27, -2, front + 9]]);
    return { jaw: arch.jaw, positions: round(mesh.positions), indices: Array.from(mesh.indices) };
  });
  writeFileSync(join(WORK, `${name}.mouth.json`), JSON.stringify({ teeth, gums }));
  console.log(`${name}: ${teeth.length} teeth, ${gums.map((g) => g.positions.length / 3).join(" + ")} gum points`);
}
