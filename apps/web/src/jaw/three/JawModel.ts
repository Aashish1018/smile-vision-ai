import { Group, MathUtils, Mesh, Quaternion, Vector3, type BufferGeometry, type Raycaster } from "three";
import { Arch, type Jaw, type PlacedTooth } from "../anatomy";
import { CHART_Z, columnX, MONTHS, type ToothChart } from "./chart";
import { SCALE, toothGeometry, toothTransform } from "./geometry";
import { createGumLine } from "./gumLine";
import { createGumMaterial, createInkMaterial, createToothMaterial, jawUniforms, stampMaterial, type ToothUniforms } from "./materials";

export interface LiveTooth {
  tooth: PlacedTooth;
  mesh: Mesh;
  home: Vector3;
  turn: Quaternion;
  uniforms: ToothUniforms;
  /** Spring: how far the tooth has popped out of the gum, in mm, and how fast it's moving. */
  lift: number;
  speed: number;
  glow: number;
  /** Pushed out of line: millimetres along the arch and forwards, and how it's twisted. */
  crooked: { along: number; forward: number; twist: number };
  /** Seconds into the entrance when this tooth pops in. */
  delay: number;
  /** The pen line around a tooth that a screening noticed: how wide it is, and how wide it's becoming. */
  ink: { mesh: Group; width: { value: number }; target: number };
}

export interface JawFrame {
  time: number;
  dt: number;
  /** Seconds since the jaw first appeared. */
  age: number;
  open: number;
  hovered: number | null;
  /** 0..1 plaque, on every tooth or for each. */
  dirt: number | ((fdi: number) => number);
  /** 0..1 how much the teeth have left the jaw to become a bar chart, which one, and its columns (0..1). */
  chart?: number;
  layout?: ToothChart;
  bars?: number[];
  still: number;
  /** Shows only the part of an arch around a spot (x and z in it), this many millimetres far. */
  keep?: { x: number; z: number; reach: number };
}

const HINGE = new Vector3(0, 8, -52);
const Z_CENTRE = 5;
const ALL = { x: 0, z: 0, reach: 1000 };
const UP = new Vector3(0, 1, 0);
const backOut = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** The whole jaw as plain three.js objects, animated by hand: 28 teeth, two gums, one hinge. */
export class JawModel {
  /** Two roots, because the lower jaw can slide off the screen on its own. */
  readonly upper = new Group();
  readonly lower = new Group();
  readonly teeth: LiveTooth[] = [];
  readonly gums: Mesh[] = [];
  readonly toothMeshes: Mesh[] = [];
  private readonly hinge = new Group();
  private readonly arches = { upper: new Group(), lower: new Group() };
  private readonly gumLines: { key: string; mesh: Mesh; width: { value: number }; target: number }[] = [];
  private readonly byFdi = new Map<number, LiveTooth>();
  private readonly pending: { at: number; tooth: LiveTooth; kick: number }[] = [];
  private jelly = 0;
  private bite = 0;
  private readonly v = new Vector3();
  private readonly q = new Quaternion();

  constructor(gum: { upper: BufferGeometry; lower: BufferGeometry }, example = false) {
    const material = createGumMaterial();
    for (const jaw of ["upper", "lower"] as const) {
      const arch = this.arches[jaw];
      if (jaw === "upper") {
        arch.rotation.z = Math.PI;
        arch.position.z = Z_CENTRE;
        this.upper.add(arch);
      } else {
        this.hinge.position.copy(HINGE);
        arch.position.copy(HINGE).negate();
        this.hinge.add(arch);
        const shift = new Group();
        shift.position.z = Z_CENTRE;
        shift.add(this.hinge);
        this.lower.add(shift);
      }
      const gumMesh = new Mesh(gum[jaw], material);
      this.gums.push(gumMesh);
      arch.add(gumMesh);
      for (const tooth of new Arch(jaw, example).teeth) {
        const { material: glaze, uniforms } = createToothMaterial();
        const mesh = new Mesh(toothGeometry(tooth), glaze);
        const { position, quaternion } = toothTransform(tooth);
        mesh.position.copy(position);
        mesh.quaternion.copy(quaternion);
        mesh.userData.fdi = tooth.fdi;
        const { material: pen, width } = createInkMaterial();
        const line = new Group();
        const stamp = new Mesh(mesh.geometry, stampMaterial);
        const ring = new Mesh(mesh.geometry, pen);
        stamp.renderOrder = 10;
        ring.renderOrder = 11; // after every stamp, so touching teeth share one outline
        line.add(stamp, ring);
        line.visible = false;
        mesh.add(line);
        const item: LiveTooth = {
          tooth, mesh, ink: { mesh: line, width, target: 0 }, home: position, turn: quaternion, uniforms, lift: 0, speed: 0, glow: 0, crooked: { along: 0, forward: 0, twist: 0 },
          delay: 0.25 + (jaw === "upper" ? 0 : 0.12) + (tooth.position - 1) * 0.085 + (tooth.distal === 1 ? 0.03 : 0),
        };
        arch.add(mesh);
        this.teeth.push(item);
        this.toothMeshes.push(mesh);
        this.byFdi.set(tooth.fdi, item);
      }
    }
  }

  get(fdi: number) {
    return this.byFdi.get(fdi);
  }

  /** The group that one row of teeth stands in, for things that span several of them. */
  archOf(jaw: Jaw): Group {
    return this.arches[jaw];
  }

  /** Pops a tooth, with a ripple through its neighbours and a wobble through the gums. */
  poke(fdi: number, time: number, strength = 1) {
    const from = this.byFdi.get(fdi);
    if (!from) return;
    for (const t of this.teeth) {
      if (t.tooth.jaw !== from.tooth.jaw) continue;
      const steps = Math.abs(t.tooth.s - from.tooth.s) / 8;
      if (steps > 5) continue;
      this.pending.push({ at: time + steps * 0.045, tooth: t, kick: (78 * strength) / (1 + steps * 1.6) });
    }
    this.jelly = Math.max(this.jelly, 0.7 * strength);
  }

  chomp() {
    this.bite = 1;
    this.jelly = Math.max(this.jelly, 0.9);
  }

  wobble(amount: number) {
    this.jelly = Math.max(this.jelly, amount);
  }

  /** The nearest tooth along a ray. Writes the exact spot into `point`. */
  pick(ray: Raycaster): LiveTooth | null {
    const hit = ray.intersectObjects(this.toothMeshes, false)[0];
    return hit ? (this.byFdi.get(hit.object.userData.fdi as number) ?? null) : null;
  }

  /** World position of a spot on a tooth: `up` along the crown (1 = biting edge), `out` in front of it, in mm. */
  spot(fdi: number, up: number, out: number, target: Vector3, across = 0): Vector3 {
    const t = this.byFdi.get(fdi)!;
    target.set(across * t.tooth.distal, t.tooth.crown * up, out);
    return t.mesh.localToWorld(target);
  }

  update(f: JawFrame) {
    const { dt, time, age, chart = 0, layout = MONTHS, bars = [], keep = ALL } = f;
    jawUniforms.uKeep.value.set(keep.x, keep.z, keep.reach);
    jawUniforms.uTime.value = time;
    this.jelly = Math.max(0, this.jelly - dt * 1.5);
    jawUniforms.uWobble.value = this.jelly * this.jelly * 0.55 * (1 - f.still);

    // The bite snaps shut and springs back.
    this.bite = Math.max(0, this.bite - dt * 3.1);
    const shut = Math.sin(Math.min(1, (1 - this.bite) * 1.9) * Math.PI) * (this.bite > 0 ? 1 : 0);
    const breath = Math.sin(time * 1.3) * 0.018 * (1 - f.still);
    const enter = age < 0.9 ? 0 : backOut(Math.min(1, (age - 0.9) / 0.9));
    const open = Math.max(0, (f.open + breath) * enter * (1 - shut));
    this.hinge.rotation.x = open * 0.46 - 0.015;
    this.hinge.position.y = HINGE.y + 1.1 * (1 - Math.min(1, open * 3));

    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (time < this.pending[i].at) continue;
      this.pending[i].tooth.speed += this.pending[i].kick;
      this.pending.splice(i, 1);
    }

    for (const t of this.teeth) {
      const hot = f.hovered === t.tooth.fdi ? 1 : 0;
      t.glow += (hot - t.glow) * Math.min(1, dt * 14);
      t.speed += ((hot * 1.5 - t.lift) * 330 - t.speed * 15) * dt;
      t.lift += t.speed * dt;
      const born = MathUtils.clamp((age - t.delay) / 0.42, 0, 1);
      const far = Math.hypot(t.home.x - keep.x, t.home.z - keep.z);
      const size = born === 0 ? 0.0001 : backOut(born) * MathUtils.smoothstep(keep.reach - far, 1, 9);

      this.v.copy(UP).applyQuaternion(t.turn);
      t.mesh.position.copy(t.home).addScaledVector(this.v, t.lift - (1 - size) * 9);
      t.mesh.quaternion.copy(t.turn);
      const { along, forward, twist } = t.crooked;
      if (along || forward || twist) {
        t.mesh.position.addScaledVector(this.v.set(...t.tooth.along), along).addScaledVector(this.v.set(...t.tooth.out), forward);
        t.mesh.quaternion.multiply(this.q.setFromAxisAngle(UP, twist));
      }
      let scale = size * (1 + t.glow * 0.045);

      if (chart > 0.001) scale = this.chart(t, chart, layout, bars, scale);
      t.mesh.scale.setScalar(Math.max(0.0001, scale));
      t.uniforms.uHover.value = t.glow;
      t.ink.width.value += (t.ink.target - t.ink.width.value) * Math.min(1, dt * 9);
      t.ink.mesh.visible = t.ink.width.value > 0.05;
      t.uniforms.uDirt.value = typeof f.dirt === "number" ? f.dirt : f.dirt(t.tooth.fdi);
      t.uniforms.uCrown.value = chart > 0.6 ? 1 : 0;
    }
    for (const line of this.gumLines) {
      line.width.value += (line.target - line.width.value) * Math.min(1, dt * 9);
      line.mesh.visible = line.width.value > 0.05;
    }
    const gone = MathUtils.smoothstep(chart, 0, 0.7);
    const grow = MathUtils.clamp(age / 0.7, 0, 1);
    for (const g of this.gums) {
      g.visible = gone < 0.99;
      g.scale.setScalar((0.82 + 0.18 * backOut(grow)) * (1 - gone * 0.55));
      g.position.y = -gone * 60;
    }
  }

  /** Some upper teeth leave the jaw and line up as the tops of the columns. The others make room. */
  private chart(t: LiveTooth, chart: number, layout: ToothChart, bars: number[], scale: number): number {
    const column = layout.teeth.indexOf(t.tooth.fdi);
    if (column < 0) return scale * (1 - chart);
    const k = MathUtils.smoothstep(chart, 0.02 * column, 0.55 + 0.035 * column);
    // The upper arch is turned over, so its x and y run backwards.
    this.v.set(-columnX(layout, column), -layout.floor - (bars[column] ?? 0) * layout.tall, CHART_Z - Z_CENTRE);
    t.mesh.position.lerp(this.v, k);
    this.q.setFromAxisAngle(this.v.set(0, 0, 1), Math.PI); // crowns up
    t.mesh.quaternion.slerp(this.q, k);
    return scale * MathUtils.lerp(1, layout.crown / t.tooth.width, k);
  }

  /** Draws a pen line around these teeth, and rubs out any other. */
  mark(fdis: number[], pixels = 3.4) {
    for (const t of this.teeth) t.ink.target = fdis.includes(t.tooth.fdi) ? pixels : 0;
  }

  /** Draws a pen line along the gums beside each of these rows of neighbouring teeth, and rubs out any other. */
  markGums(rows: number[][], pixels = 2) {
    const wanted = new Set(rows.map((row) => row.join()));
    for (const line of this.gumLines) line.target = wanted.delete(line.key) ? pixels : 0;
    for (const row of rows) {
      if (!wanted.has(row.join())) continue;
      const teeth = row.map((fdi) => this.byFdi.get(fdi)!.tooth);
      const { mesh, width } = createGumLine(teeth);
      this.arches[teeth[0].jaw].add(mesh);
      this.gumLines.push({ key: row.join(), mesh, width, target: pixels });
    }
  }

  static readonly scale = SCALE;
}
