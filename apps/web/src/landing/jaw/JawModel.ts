import { Group, MathUtils, Mesh, Quaternion, Vector3, type BufferGeometry, type Raycaster } from "three";
import { Arch, type PlacedTooth } from "./anatomy";
import { SCALE, toothGeometry, toothTransform } from "./geometry";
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
  dirt: number;
  /** 0..1 how much the teeth have left the jaw to become a bar chart, and the bars themselves. */
  chart: number;
  bars: number[];
  still: number;
}

const HINGE = new Vector3(0, 8, -52);
const Z_CENTRE = 5;
const UP = new Vector3(0, 1, 0);
const backOut = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
/** The clinic's chart, in the jaw's millimetres: column spacing, floor height, tallest column, crown width. */
export const BAR = { step: 6.6, floor: -26, tall: 40, crown: 5.8, z: 13 } as const;
const CHART_ORDER = [16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26];

/** The whole jaw as plain three.js objects, animated by hand: 28 teeth, two gums, one hinge. */
export class JawModel {
  /** Two roots, because the lower jaw can slide off the screen on its own. */
  readonly upper = new Group();
  readonly lower = new Group();
  readonly teeth: LiveTooth[] = [];
  readonly gums: Mesh[] = [];
  readonly toothMeshes: Mesh[] = [];
  private readonly hinge = new Group();
  private readonly byFdi = new Map<number, LiveTooth>();
  private readonly pending: { at: number; tooth: LiveTooth; kick: number }[] = [];
  private jelly = 0;
  private bite = 0;
  private readonly v = new Vector3();
  private readonly q = new Quaternion();

  constructor(gum: { upper: BufferGeometry; lower: BufferGeometry }) {
    const material = createGumMaterial();
    for (const jaw of ["upper", "lower"] as const) {
      const arch = new Group();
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
      for (const tooth of new Arch(jaw).teeth) {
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
          tooth, mesh, ink: { mesh: line, width, target: 0 }, home: position, turn: quaternion, uniforms, lift: 0, speed: 0, glow: 0,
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
    const { dt, time, age } = f;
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
      const size = born === 0 ? 0.0001 : backOut(born);

      this.v.copy(UP).applyQuaternion(t.turn);
      t.mesh.position.copy(t.home).addScaledVector(this.v, t.lift - (1 - size) * 9);
      t.mesh.quaternion.copy(t.turn);
      let scale = size * (1 + t.glow * 0.045);

      if (f.chart > 0.001) scale = this.chart(t, f, scale);
      t.mesh.scale.setScalar(Math.max(0.0001, scale));
      t.uniforms.uHover.value = t.glow;
      t.ink.width.value += (t.ink.target - t.ink.width.value) * Math.min(1, dt * 9);
      t.ink.mesh.visible = t.ink.width.value > 0.05;
      t.uniforms.uDirt.value = f.dirt;
      t.uniforms.uCrown.value = f.chart > 0.6 ? 1 : 0;
    }
    const gone = MathUtils.smoothstep(f.chart, 0, 0.7);
    const grow = MathUtils.clamp(age / 0.7, 0, 1);
    for (const g of this.gums) {
      g.visible = gone < 0.99;
      g.scale.setScalar((0.82 + 0.18 * backOut(grow)) * (1 - gone * 0.55));
      g.position.y = -gone * 60;
    }
  }

  /** Twelve upper teeth leave the jaw and line up as the tops of twelve bars. */
  private chart(t: LiveTooth, f: JawFrame, scale: number): number {
    const column = CHART_ORDER.indexOf(t.tooth.fdi);
    if (column < 0) return scale * (1 - f.chart);
    const k = MathUtils.smoothstep(f.chart, 0.02 * column, 0.55 + 0.035 * column);
    // The upper arch is turned over, so its x and y run backwards.
    this.v.set(-(column - 5.5) * BAR.step, -BAR.floor - f.bars[column] * BAR.tall, BAR.z - Z_CENTRE);
    t.mesh.position.lerp(this.v, k);
    this.q.setFromAxisAngle(this.v.set(0, 0, 1), Math.PI); // crowns up
    t.mesh.quaternion.slerp(this.q, k);
    return scale * MathUtils.lerp(1, BAR.crown / t.tooth.width, k);
  }

  /** Draws a pen line around these teeth, and rubs out any other. */
  mark(fdis: number[], pixels = 3.4) {
    for (const t of this.teeth) t.ink.target = fdis.includes(t.tooth.fdi) ? pixels : 0;
  }

  static readonly scale = SCALE;
}
