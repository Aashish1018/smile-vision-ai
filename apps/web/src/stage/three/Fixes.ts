import {
  BoxGeometry, BufferAttribute, CatmullRomCurve3, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, ShaderMaterial,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry, type Material, type Object3D,
} from "three";
import { section } from "@/jaw/anatomy";
import { chippedTooth, crownCap, holoMaterial, preparedTooth, trayBump, veneerShell, wornTooth } from "@/jaw/three/holo";
import type { JawModel, LiveTooth } from "@/jaw/three/JawModel";
import { createToothMaterial } from "@/jaw/three/materials";
import { createGlow, implantPost, Tool, type Tip } from "@/jaw/three/tools";
import { SHOWS, stepAt, type Fix, type Show } from "../fixes";
import type { Side } from "../brushing";
import { contactOn, Hand } from "./Hand";

const ramp = (t: number, from: number, to: number) => MathUtils.smootherstep(t, from, to);
const backOut = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;
const within = (t: number, from: number, long: number) => MathUtils.clamp((t - from) / long, 0, 1);
/** 1 at `at`, gone `wide` seconds before and after. */
const flash = (t: number, at: number, wide: number) => Math.max(0, 1 - Math.abs(t - at) / wide);

/** How crooked each of six front teeth starts: along, forwards and twist. */
const CROOKED: [along: number, forward: number, twist: number][] = [[0.5, -0.4, 0.4], [-0.8, -2.4, -0.62], [-0.9, 1.2, 0.34], [1.3, -0.4, -0.3], [0.4, -2.2, 0.7], [-0.6, 0.8, -0.42]];

/** Moves everything to where it is `t` seconds into the loop. `power` fades the whole act in and out. */
type Play = (t: number, power: number, dt: number) => void;

/** Props for one act. Whatever it adds or changes, `end` takes away or puts back. */
class Kit {
  private readonly undo: (() => void)[] = [];
  /** Things that are held in a hand, or shine. They live in the scene, not in the jaw. */
  readonly scene = new Group();
  readonly teeth: LiveTooth[];
  readonly arch: Group;
  /** The first tooth of the act, for those that need only one. */
  readonly one: LiveTooth;

  constructor(readonly model: JawModel, readonly fdis: number[], readonly show: Show, readonly clock: { value: number }) {
    this.teeth = fdis.map((fdi) => model.get(fdi)!);
    this.one = this.teeth[0];
    this.arch = model.archOf(this.one.tooth.jaw);
  }

  private keep(geo: BufferGeometry, material: Material) {
    this.undo.push(() => {
      geo.dispose();
      material.dispose();
    });
    return new Mesh(geo, material);
  }
  put<T extends Object3D>(thing: T, into: Object3D): T {
    into.add(thing);
    this.undo.push(() => thing.removeFromParent());
    return thing;
  }
  /** Adds a shape to a tooth. It goes wherever the tooth goes. */
  on(tooth: LiveTooth, geo: BufferGeometry, material: Material, order = 0) {
    const mesh = this.put(this.keep(geo, material), tooth.mesh);
    mesh.renderOrder = order;
    return mesh;
  }
  /** Adds a shape at the place where a tooth belongs. It stays there when the tooth moves. */
  at(tooth: LiveTooth, geo: BufferGeometry, material: Material, order = 0, into: Object3D = this.arch) {
    const mesh = this.put(this.keep(geo, material), into);
    mesh.position.copy(tooth.home);
    mesh.quaternion.copy(tooth.turn);
    mesh.renderOrder = order;
    return mesh;
  }
  group() {
    return this.put(new Group(), this.arch);
  }
  /** Porcelain like the teeth, a shade lighter. */
  porcelain() {
    const { material, uniforms } = createToothMaterial();
    material.side = DoubleSide;
    uniforms.uStain.value = -0.22;
    return material;
  }
  metal() {
    return new MeshStandardMaterial({ color: "#c3bac4", metalness: 1, roughness: 0.26 });
  }

  /** Lets a tooth turn into another shape of the same tooth, by 0 to 1. */
  morph(tooth: LiveTooth, into: BufferGeometry): (k: number) => void {
    const own = tooth.mesh.geometry;
    const geo = own.clone();
    tooth.mesh.geometry = geo;
    this.undo.push(() => {
      tooth.mesh.geometry = own;
      geo.dispose();
      into.dispose();
    });
    const pairs = ["position", "normal"].map((name) => ({ from: own.getAttribute(name).array, to: into.getAttribute(name).array, now: geo.getAttribute(name) }));
    let at = 0;
    return (k) => {
      if (k === at) return;
      at = k;
      for (const { from, to, now } of pairs) {
        for (let i = 0; i < from.length; i++) now.array[i] = from[i] + (to[i] - from[i]) * k;
        now.needsUpdate = true;
      }
    };
  }
  crook(k: number) {
    this.teeth.forEach(({ crooked }, i) => {
      const [along, forward, twist] = CROOKED[i % CROOKED.length];
      Object.assign(crooked, { along: along * k, forward: forward * k, twist: twist * k });
    });
  }

  /**
   * A tool that comes in from the side its handle is on, works along the teeth, and leaves again. `tilt` leans
   * it past the biting edges, so it doesn't hide what it's working on.
   */
  tool(tip: Tip, side: Side, up: number, handle?: [number, number, number], tilt = 0) {
    const tool = new Tool(tip);
    this.scene.add(tool.body);
    this.undo.push(() => tool.dispose());
    const hand = new Hand(tool.body);
    let first = true;
    return {
      ...tool,
      /** `here` from 0 (gone) to 1 (at work), `place` along the row. */
      hold: (here: number, place: number, dt: number, wiggle: [number, number] = [0, 0]) => {
        tool.body.visible = here > 0.01;
        if (!tool.body.visible) return void (first = true);
        const to = contactOn(this.model, this.fdis, place, side, up);
        if (handle) to.handle.set(...handle);
        to.away.y += tilt;
        to.away.normalize();
        hand.hold(this.arch, to, dt, { back: (1 - here) ** 1.5 * 120, wiggle, jump: first });
        first = false;
      },
    };
  }
  /** Light at the tip of something. */
  glow(color: string, size: number, at: Object3D) {
    const glow = createGlow(color);
    this.scene.add(glow.mesh);
    this.undo.push(glow.dispose);
    return (power: number) => {
      glow.power.value = power;
      glow.mesh.visible = power > 0.01;
      glow.mesh.position.copy(at.position);
      glow.mesh.position.z += 0.3;
      glow.mesh.scale.setScalar(size * at.scale.x);
    };
  }

  end() {
    for (const undo of this.undo.reverse()) undo();
    for (const t of this.model.teeth) {
      Object.assign(t.crooked, { along: 0, forward: 0, twist: 0 });
      t.uniforms.uStain.value = t.uniforms.uDecay.value = 0;
      t.mesh.visible = true;
    }
    this.scene.removeFromParent();
  }
}

/** Points a handle to the lower right on the screen for upper teeth, and to the upper right for lower ones. */
const towardsHand = (kit: Kit): [number, number, number] => (kit.one.tooth.jaw === "upper" ? [-1, 0.42, 0.5] : [1, 0.42, 0.5]);

/** Plaque that a tool takes off, tooth by tooth. */
function cleaning(tip: Tip, up: number, tilt: number) {
  return (kit: Kit): Play => {
    const [, start, end] = kit.show.steps.map(([at]) => at);
    const last = kit.fdis.length - 1;
    const tool = kit.tool(tip, "outside", up, towardsHand(kit), tilt);
    const done = new Set<number>();
    return (t, power, dt) => {
      const here = ramp(t, 0.5, start + 0.2) * (1 - ramp(t, end - 0.4, end + 0.4)) * power;
      const place = within(t, start + 0.3, end - start - 0.9) * (last + 0.6) - 0.3;
      tool.hold(here, MathUtils.clamp(place, 0, last), dt, [Math.sin(t * 23) * 0.7, Math.cos(t * 23) * 0.7]);
      tool.spin.rotation.y += dt * 30;
      // The tool's own row gets clean as it passes. The other row isn't on the stage.
      kit.teeth.forEach((tooth, i) => {
        const clean = ramp(place, i - 0.45, i + 0.35);
        tooth.uniforms.uDirt.value = Math.max(1 - clean, ramp(t, kit.show.length - 0.4, kit.show.length)) * power;
        if (clean > 0.9 && !done.has(i) && t < end) {
          done.add(i);
          kit.model.poke(tooth.tooth.fdi, kit.clock.value, 0.22);
        }
      });
      if (t < start) done.clear();
    };
  };
}

/** A clear tray over a row of teeth: depth first, then colour, so the bumps melt into one tray. */
function trayOver(kit: Kit) {
  const tray = kit.group();
  const materials = kit.teeth.map((tooth) => {
    const clear = holoMaterial("tray", kit.clock, 1);
    const shape = trayBump(tooth.tooth);
    kit.at(tooth, shape, new MeshBasicMaterial({ colorWrite: false, transparent: true }), 4, tray);
    kit.at(tooth, shape, clear, 5, tray);
    return clear;
  });
  /** `on` from 0 (off to the side of the biting edges) to 1 (in place). */
  return (on: number, shown: number) => {
    tray.visible = shown > 0.01;
    tray.position.y = (1 - on) * 15;
    for (const m of materials) m.uniforms.uPower.value = shown;
  };
}

/** Teeth that line up between the second step and the third, and are crooked again when the loop restarts. */
const lineUp = (show: Show, t: number) => 1 - ramp(t, show.steps[1][0], show.steps[2][0]) + ramp(t, show.length - 0.5, show.length);

/** A cap that comes down over a tooth that's been shaped, and leaves again at the end of the loop. */
function capOver(kit: Kit, tooth: LiveTooth) {
  const cap = kit.at(tooth, crownCap(tooth.tooth), kit.porcelain());
  return (on: number, away: number) => {
    cap.visible = on > 0;
    cap.position.copy(tooth.home);
    cap.position.y += (1 - on) * 17 + away * 17;
    cap.scale.setScalar(Math.max(0.001, Math.min(1, on * 3) * (1 - away)));
  };
}

/** A mirror that takes its time along the insides. */
function looking(kit: Kit): Play {
  const mirror = kit.tool("mirror", "inside", 0.9, [1, 0.5, 1.4]);
  const last = kit.fdis.length - 1;
  return (t, power, dt) => mirror.hold(ramp(t, 0.2, 1.4) * (1 - ramp(t, 6.8, 7.9)) * power, last * (0.5 + 0.42 * Math.sin(t * 0.95 - 1.4)), dt);
}

const ACTS: Record<string, (kit: Kit) => Play> = {
  EXAM: looking,
  SPECIALIST_REFERRAL: looking,

  CLEAN: cleaning("cup", 0.35, 1.5),
  SRP: cleaning("scaler", 0.06, 0.4),

  FILLING: (kit) => {
    const drill = kit.tool("drill", "chewing", 1, towardsHand(kit));
    const lamp = kit.tool("lamp", "chewing", 1, towardsHand(kit));
    const shine = kit.glow("#4a63f0", 15, lamp.body);
    const [, out, fill] = kit.show.steps.map(([at]) => at);
    return (t, power, dt) => {
      kit.one.uniforms.uDecay.value = power * (1 - ramp(t, out + 0.5, fill - 0.3) + ramp(t, kit.show.length - 0.4, kit.show.length));
      drill.hold(ramp(t, out - 0.8, out + 0.3) * (1 - ramp(t, fill - 0.3, fill + 0.5)) * power, 0, dt, [Math.sin(t * 9) * 1.1, Math.cos(t * 7) * 1.1]);
      drill.spin.rotation.y += dt * 60;
      lamp.hold(ramp(t, fill, fill + 0.9) * (1 - ramp(t, fill + 2, fill + 2.8)) * power, 0, dt);
      const lit = ramp(t, fill + 0.8, fill + 1) * (1 - ramp(t, fill + 1.8, fill + 2)) * power;
      shine(lit);
    };
  },

  RCT: (kit) => {
    const [, out, crown] = kit.show.steps.map(([at]) => at);
    const nerve = canals(kit, kit.one);
    const stump = kit.morph(kit.one, preparedTooth(kit.one.tooth));
    const cap = capOver(kit, kit.one);
    return (t, power) => {
      const away = ramp(t, kit.show.length - 0.7, kit.show.length - 0.1);
      nerve(power * (1 - ramp(t, crown, crown + 0.8) + away), ramp(t, out + 0.2, out + 1.6), ramp(t, out + 1.5, crown - 0.2));
      stump(power * ramp(t, crown - 0.5, crown + 0.4) * (1 - away));
      cap(backOut(within(t, crown + 0.5, 0.8)) * power, away);
    };
  },

  WHITEN_HOME: (kit) => {
    const [, wear, light] = kit.show.steps.map(([at]) => at);
    const tray = trayOver(kit);
    return (t, power) => {
      const off = ramp(t, light - 0.2, light + 0.7);
      tray(backOut(within(t, 0.7, 0.8)) - off, power * within(t, 0.7, 0.3) * (1 - off));
      // Night after night: three soft pulses, and a bit lighter after each.
      const nights = within(t, wear, light - wear - 0.4) * 3;
      const lighter = (Math.floor(nights) + ramp(nights % 1, 0.2, 0.9)) / 3;
      const again = ramp(t, kit.show.length - 0.5, kit.show.length);
      for (const tooth of kit.teeth) tooth.uniforms.uStain.value = MathUtils.lerp(0.85, -0.4, Math.min(1, lighter) * (1 - again)) * power;
    };
  },

  WHITEN_OFFICE: (kit) => {
    const [, start, end] = kit.show.steps.map(([at]) => at);
    const lamp = kit.tool("lamp", "outside", 0.95, [-1, 0.42, 0.5], 2);
    const shine = kit.glow("#4a63f0", 26, lamp.body);
    const reach = Math.max(...kit.model.teeth.map((t) => Math.abs(t.tooth.s)));
    return (t, power, dt) => {
      const here = ramp(t, 0.6, start + 0.3) * (1 - ramp(t, end - 0.3, end + 0.5)) * power;
      const sweep = within(t, start + 0.2, end - start - 0.6);
      lamp.hold(here, sweep * (kit.fdis.length - 1), dt, [0, 0]);
      shine(here * ramp(t, start - 0.1, start + 0.3) * (1 - ramp(t, end - 0.5, end - 0.1)));
      const again = ramp(t, kit.show.length - 0.5, kit.show.length);
      for (const { tooth, uniforms } of kit.model.teeth) {
        const across = (tooth.jaw === "upper" ? -tooth.s : tooth.s) / reach; // -1 to 1, left to right on the screen
        const lit = ramp(sweep * 2.6 - 1.3, across * 0.7 - 0.25, across * 0.7 + 0.25);
        uniforms.uStain.value = MathUtils.lerp(0.9, -0.45, lit * (1 - again)) * power;
      }
    };
  },

  BONDING: (kit) => {
    const [, shape, set, polish] = kit.show.steps.map(([at]) => at);
    const chipped = kit.teeth.map((tooth) => {
      const { broken, resin } = chippedTooth(tooth.tooth);
      const paste = holoMaterial("resin", kit.clock);
      const mesh = kit.on(tooth, resin, paste, 3);
      return { chip: kit.morph(tooth, broken), paste: paste.uniforms, mesh };
    });
    const lamp = kit.tool("lamp", "outside", 0.95, towardsHand(kit), 1.5);
    const shine = kit.glow("#4a63f0", 15, lamp.body);
    const middle = (kit.fdis.length - 1) / 2;
    return (t, power, dt) => {
      const whole = t > set + 0.7 && t < kit.show.length - 0.25;
      for (const { chip, paste, mesh } of chipped) {
        chip(whole ? 0 : power);
        mesh.visible = !whole && t > shape && t < kit.show.length - 0.5;
        paste.uPower.value = power;
        paste.uGrow.value = ramp(t, shape, set - 0.3);
        paste.uFlash.value = flash(t, set + 0.6, 0.4) * 0.7;
      }
      const here = ramp(t, set - 0.6, set + 0.2) * (1 - ramp(t, polish - 0.1, polish + 0.7)) * power;
      lamp.hold(here, middle, dt);
      shine(here * ramp(t, set + 0.1, set + 0.4) * (1 - ramp(t, polish - 0.3, polish)));
    };
  },

  ALIGNERS: (kit) => {
    const last = kit.show.steps[2][0];
    const tray = trayOver(kit);
    return (t, power) => {
      kit.crook(lineUp(kit.show, t) * power);
      const off = ramp(t, last + 0.4, last + 1.3);
      tray(backOut(within(t, 0.9, 0.9)) - off, power * within(t, 0.9, 0.3) * (1 - off));
    };
  },

  BRACES: (kit) => {
    const metal = kit.metal();
    const band = new MeshPhysicalMaterial({ color: "#3a4fe0", roughness: 0.4, clearcoat: 1 });
    const brackets = kit.teeth.map((tooth) => {
      const y = tooth.tooth.crown * 0.52;
      const { b, shift } = section(tooth.tooth, y);
      const face = shift + b;
      const body = kit.on(tooth, new BoxGeometry(3.3, 3.3, 1.5), metal);
      const ring = kit.on(tooth, new TorusGeometry(1.75, 0.42, 10, 28), band);
      return { tooth, body, ring, at: new Vector3(0, y, face + 0.5), hook: new Vector3(0, y, face + 1.35) };
    });
    const wire = kit.at(kit.one, new TubeGeometry(), metal);
    wire.position.set(0, 0, 0);
    wire.quaternion.identity();
    let drawn = -1;
    return (t, power) => {
      const crooked = lineUp(kit.show, t) * power;
      kit.crook(crooked);
      const gone = ramp(t, kit.show.length - 0.6, kit.show.length - 0.1);
      brackets.forEach(({ body, ring, at }, i) => {
        const size = Math.max(0.001, backOut(within(t, 0.4 + i * 0.12, 0.45)) * power * (1 - gone));
        for (const part of [body, ring]) {
          part.position.copy(at);
          part.scale.setScalar(size);
        }
        ring.position.z += 0.7;
      });
      const through = ramp(t, 1.4, 2.6) * (1 - gone) * power;
      wire.visible = through > 0.02;
      if (!wire.visible || Math.abs(crooked - drawn) < 0.002) return void showPart(wire.geometry, through);
      drawn = crooked;
      const hooks = brackets.map(({ tooth, hook }) => hook.clone().applyQuaternion(tooth.mesh.quaternion).add(tooth.mesh.position));
      wire.geometry.dispose();
      wire.geometry = new TubeGeometry(new CatmullRomCurve3(hooks), 72, 0.36, 8);
      showPart(wire.geometry, through);
    };
  },

  VENEER: (kit) => {
    const [, on, end] = kit.show.steps.map(([at]) => at);
    const fronts = kit.teeth.map((tooth, i) => ({
      tooth, shell: kit.at(tooth, veneerShell(tooth.tooth), kit.porcelain()), wear: kit.morph(tooth, wornTooth(tooth.tooth, 0.7 + ((i * 7) % 5) * 0.16, 0.16)), side: Math.sign(tooth.tooth.s),
    }));
    const each = Math.min(0.4, (end - on - 0.9) / fronts.length);
    return (t, power) => {
      const again = ramp(t, kit.show.length - 0.6, kit.show.length - 0.05);
      fronts.forEach(({ tooth, shell, wear, side }, i) => {
        const k = within(t, on + i * each, 0.9);
        const away = 1 - backOut(k) + again * 1.4;
        wear(power);
        tooth.uniforms.uStain.value = 0.75 * power;
        shell.visible = k > 0 && again < 1;
        shell.position.copy(tooth.home);
        shell.position.x += tooth.tooth.out[0] * away * 13;
        shell.position.z += tooth.tooth.out[2] * away * 13;
        shell.position.y += away * 5;
        shell.quaternion.copy(tooth.turn);
        shell.rotateX(away * 0.7).rotateY(away * 1.1 * side);
        shell.scale.setScalar(Math.max(0.001, Math.min(1, k * 2.4) * (1 - again) * power));
      });
    };
  },

  CROWN: (kit) => {
    const on = kit.show.steps[1][0];
    const stump = kit.morph(kit.one, preparedTooth(kit.one.tooth));
    const cap = capOver(kit, kit.one);
    return (t, power) => {
      const away = ramp(t, kit.show.length - 0.7, kit.show.length - 0.1);
      stump(power * ramp(t, 0.4, on - 0.4) * (1 - away));
      cap(backOut(within(t, on, 0.8)) * power, away);
      if (t < on + 1) kit.one.uniforms.uDecay.value = power * 0.8 * (1 - ramp(t, 0.4, on - 0.4));
    };
  },

  BRIDGE: (kit) => {
    const [, shape, on] = kit.show.steps.map(([at]) => at);
    // The gap, and the tooth at either side of it.
    const { fdi, position } = kit.one.tooth;
    const acrossTheMiddle = [21, 11, 41, 31][Math.floor(fdi / 10) - 1];
    const beside = [position > 1 ? fdi - 1 : acrossTheMiddle, fdi + 1].map((f) => kit.model.get(f)!);
    const stumps = beside.map((tooth) => kit.morph(tooth, preparedTooth(tooth.tooth)));
    const caps = [beside[0], kit.one, beside[1]].map((tooth) => capOver(kit, tooth));
    return (t, power) => {
      const away = ramp(t, kit.show.length - 0.7, kit.show.length - 0.1);
      kit.one.mesh.scale.setScalar(Math.max(0.001, 1 - power * (1 - away)));
      for (const stump of stumps) stump(power * ramp(t, shape, on - 0.4) * (1 - away));
      for (const cap of caps) cap(backOut(within(t, on, 0.9)) * power, away);
    };
  },

  IMPLANT: (kit) => {
    const [, post, crown] = kit.show.steps.map(([at]) => at);
    const { tooth } = kit.one;
    const metal = kit.metal();
    const screw = kit.group();
    screw.position.copy(kit.one.home);
    screw.quaternion.copy(kit.one.turn);
    const turning = kit.put(new Group(), screw);
    const [core, thread, stub] = implantPost(tooth.root * 0.92, Math.min(tooth.width, tooth.depth) * 0.27).map((geo) => kit.at(kit.one, geo, metal, 0, turning));
    for (const part of [core, thread, stub]) {
      part.position.set(0, 0, 0);
      part.quaternion.identity();
    }
    const cap = capOver(kit, kit.one);
    return (t, power) => {
      const away = ramp(t, kit.show.length - 0.7, kit.show.length - 0.1);
      const down = ramp(t, post + 0.1, post + 2.2);
      kit.one.mesh.scale.setScalar(Math.max(0.001, 1 - power * (1 - away)));
      screw.visible = t > post && away < 1;
      screw.scale.setScalar(Math.max(0.001, power * within(t, post, 0.25) * (1 - away)));
      turning.position.y = (1 - down) * 24;
      turning.rotation.y = -(1 - down) * Math.PI * 9;
      stub.scale.setScalar(Math.max(0.001, ramp(t, crown - 0.9, crown - 0.3)));
      cap(backOut(within(t, crown, 0.8)) * power, away);
    };
  },
};

/** Shows a tube only up to a point along it. */
const showPart = (tube: BufferGeometry, upTo: number) => tube.setDrawRange(0, Math.ceil(((tube.index?.count ?? 0) * upTo) / 48) * 48);

/** The pulp and its canals, drawn over the tooth as if you could look inside. They empty from the top, then fill up from the tips. */
function canals(kit: Kit, { tooth }: LiveTooth) {
  const shared = { uPower: { value: 0 }, uOut: { value: 0 }, uFill: { value: 0 } };
  const material = () => new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: shared,
    vertexShader: /* glsl */ `
      attribute float aDown;
      varying float vDown;
      varying vec3 vNormal;
      void main() { vDown = aDown; vNormal = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying float vDown;
      varying vec3 vNormal;
      uniform float uPower, uOut, uFill;
      void main() {
        float light = 0.72 + 0.28 * normalize(vNormal).y + 0.2 * normalize(vNormal).z;
        vec3 red = vec3(0.86, 0.09, 0.16), sealed = vec3(1.0, 0.72, 0.42), hollow = vec3(0.32, 0.05, 0.08);
        vec3 c = mix(red, hollow, smoothstep(vDown - 0.04, vDown, uOut * 1.08));
        c = mix(c, sealed, smoothstep(1.0 - vDown - 0.04, 1.0 - vDown, uFill * 1.08));
        gl_FragColor = vec4(c * light, uPower * 0.94);
        #include <colorspace_fragment>
      }`,
  });
  const withDepth = (geo: BufferGeometry, down: (i: number) => number) =>
    geo.setAttribute("aDown", new BufferAttribute(Float32Array.from({ length: geo.getAttribute("position").count }, (_, i) => down(i)), 1));
  const chamber = new SphereGeometry(1, 24, 16).scale(tooth.width * 0.24, tooth.crown * 0.17, tooth.depth * 0.2).translate(0, tooth.crown * 0.36, 0);
  kit.on(kit.one, withDepth(chamber, () => 0), material(), 12);
  const feet = tooth.kind !== "molar" ? [[0, 0]] : tooth.jaw === "lower" ? [[-0.5, 0], [0.5, 0]] : [[-0.5, 0.42], [0.5, 0.42], [0, -0.46]];
  for (const [x, z] of feet) {
    const points = Array.from({ length: 9 }, (_, i) => {
      const k = i / 8;
      const splay = k * (1 + 0.42 * Math.sin(k * Math.PI * 0.72));
      return new Vector3((x * tooth.width * 0.41) * splay, MathUtils.lerp(tooth.crown * 0.32, -tooth.root * 0.9, k), z * tooth.depth * 0.415 * splay);
    });
    const tube = new TubeGeometry(new CatmullRomCurve3(points), 40, 0.7, 10);
    kit.on(kit.one, withDepth(tube, (i) => 0.12 + 0.88 * (Math.floor(i / 11) / 40)), material(), 12);
  }
  return (power: number, out: number, fill: number) => {
    shared.uPower.value = power;
    shared.uOut.value = out;
    shared.uFill.value = fill;
  };
}

/** Acts out treatments on the jaw's own teeth, one at a time. */
export class Fixes {
  /** For whatever is held in a hand. Belongs in the scene, next to the jaw. */
  readonly scene = new Group();
  private readonly clock = { value: 0 };
  private now: { fix: Fix; show: Show; kit: Kit; play: Play } | null = null;
  private t = 0;
  private power = 0;

  constructor(private readonly model: JawModel) {}

  /** Call after the jaw itself has been updated. Tells which step of the act is on, or null when nothing is. */
  update(fix: Fix | null, dt: number, calm: boolean): number | null {
    this.clock.value += calm ? 0 : dt;
    const same = !!fix && this.now?.fix.code === fix.code && this.now.fix.teeth.join() === fix.teeth.join();
    if (this.now && !same && (calm || this.power < 0.02)) this.stop();
    if (!this.now && fix && fix.teeth.length && ACTS[fix.code]) {
      const show = SHOWS[fix.code];
      const kit = new Kit(this.model, fix.teeth, show, this.clock);
      this.scene.add(kit.scene);
      this.now = { fix, show, kit, play: ACTS[fix.code](kit) };
      this.t = calm ? show.done : 0;
      this.power = 0;
    }
    if (!this.now) return null;
    const { show, play } = this.now;
    const leaving = this.now.fix !== fix && !same;
    this.power = calm ? 1 : MathUtils.clamp(this.power + (leaving ? -dt * 5 : dt * 2.6), 0, 1);
    if (!calm) this.t = (this.t + dt) % show.length;
    play(this.t, MathUtils.smoothstep(this.power, 0, 1), dt);
    return leaving ? null : stepAt(show, this.t);
  }

  /** Nothing on stage, and nothing on its way out. */
  get idle() {
    return this.now === null;
  }

  stop() {
    this.now?.kit.end();
    this.now = null;
  }
}
