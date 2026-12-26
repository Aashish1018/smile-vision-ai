import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { Euler, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3, type Material } from "three";
import { toothTransform } from "@/jaw/three/geometry";
import { reducedMotion } from "@/lib/motion";
import { isTall } from "../scroll";
import { live, useLanding } from "../store";
import { beamMaterial, chippedTooth, frontTooth, holoMaterial, plainTooth, trayBump, veneerShell, wornTooth, type HoloUniforms } from "@/jaw/three/holo";
import { ceiling, platforms } from "./shared";

const ramp = (t: number, from: number, to: number) => MathUtils.smootherstep(t, from, to);
const backOut = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;

interface Show {
  /** Turned by the pointer. Holds the teeth, biting edges down. */
  turntable: Group;
  beam: Mesh;
  /** How wide the teeth are, in mm, and how much of the card they span. */
  width: number;
  span: number;
  length: number;
  /** Seconds into the loop that show the finished result, for people who don't want movement. */
  done: number;
  uniforms: HoloUniforms[];
  beamPower: { value: number };
  play: (t: number, power: number) => void;
}

/** The holograms float this far in front of the page's plane, so they're drawn smaller to look the right size. */
const FRONT = 1.5;
const NEAR = (20 - FRONT) / 20;

const SIX = [13, 12, 11, 21, 22, 23];
/** How crooked each of the six front teeth starts: along, forwards, twist and tilt. */
const CROOKED: [number, number, number, number][] = [
  [0.6, -0.4, 0.4, 0.15],
  [-0.9, -2.8, -0.7, -0.24],
  [-1, 1.4, 0.36, 0.12],
  [1.5, -0.4, -0.32, -0.15],
  [0.4, -2.6, 0.8, 0.25],
  [-0.6, 0.8, -0.46, -0.17],
];

/** Three small stories, one per treatment, floating over its card: what changes, on real tooth shapes. */
export function Holograms() {
  const calm = useMemo(reducedMotion, []);
  const { root, shows, time } = useMemo(() => {
    const time = { value: 0 };
    const root = new Group();

    const stand = (width: number, span: number) => {
      const turntable = new Group();
      const arch = new Group();
      arch.rotation.z = Math.PI; // upper teeth hang down
      arch.position.z = -15; // turn around the teeth, not around the throat
      turntable.add(arch);
      const beamStuff = beamMaterial(time);
      const beam = new Mesh(new PlaneGeometry(1, 1).translate(0, 0.5, 0), beamStuff);
      beam.renderOrder = 1;
      root.add(beam, turntable);
      return { turntable, arch, beam, beamPower: beamStuff.uniforms.uPower as { value: number }, width, span };
    };
    const place = (mesh: Mesh, fdi: number, order: number) => {
      const { position, quaternion } = toothTransform(frontTooth(fdi));
      mesh.position.copy(position);
      mesh.quaternion.copy(quaternion);
      mesh.renderOrder = order;
      return { mesh, home: position, turn: quaternion };
    };

    /* Bonding: a broken corner fills up, the lamp flashes, good as before. */
    const bonding = (): Show => {
      const s = stand(33, 0.7);
      const light = holoMaterial("light", time);
      const resin = holoMaterial("resin", time);
      for (const fdi of [12, 11, 21, 22]) {
        if (fdi === 21) {
          const parts = chippedTooth(frontTooth(fdi));
          s.arch.add(place(new Mesh(parts.broken, light), fdi, 2).mesh, place(new Mesh(parts.resin, resin), fdi, 3).mesh);
        } else s.arch.add(place(new Mesh(plainTooth(frontTooth(fdi)), light), fdi, 2).mesh);
      }
      return {
        ...s,
        length: 6.4,
        done: 4,
        uniforms: [light.uniforms, resin.uniforms],
        play: (t, power) => {
          const gone = ramp(t, 5.7, 6.2);
          resin.uniforms.uGrow.value = ramp(t, 1.1, 2.7);
          resin.uniforms.uFlash.value = Math.max(0, 1 - Math.abs(t - 3) / 0.35) * 0.8;
          light.uniforms.uPower.value = power;
          resin.uniforms.uPower.value = power * (1 - gone);
        },
      };
    };

    /* Aligners: a clear tray clicks on, the teeth follow it into line, and it comes off again. */
    const aligners = (): Show => {
      const s = stand(47, 0.88);
      const light = holoMaterial("light", time);
      const clear = holoMaterial("tray", time);
      const hidden = new MeshBasicMaterial({ colorWrite: false, transparent: true });
      const tray = new Group();
      const teeth = SIX.map((fdi, i) => {
        const tooth = place(new Mesh(plainTooth(frontTooth(fdi)), light), fdi, 2);
        const shape = trayBump(frontTooth(fdi));
        // Depth first, then colour: the bumps melt into one tray instead of showing their insides.
        const bumps = [place(new Mesh(shape, hidden), fdi, 4), place(new Mesh(shape, clear), fdi, 5)];
        tray.add(...bumps.map((b) => b.mesh));
        s.arch.add(tooth.mesh);
        // Straight also means the example mouth's little gap is closed.
        const spec = frontTooth(fdi);
        const close = new Vector3(...spec.along).multiplyScalar(-0.55 * spec.distal);
        for (const part of [tooth, ...bumps]) part.mesh.position.copy(part.home.add(close));
        const [along, forward, twist, tilt] = CROOKED[i];
        return { ...tooth, along, forward, wrong: new Quaternion().setFromEuler(new Euler(0, twist, tilt)) };
      });
      s.arch.add(tray);
      const straight = new Quaternion();
      const q = new Quaternion();
      return {
        ...s,
        length: 9.6,
        done: 8,
        uniforms: [light.uniforms, clear.uniforms],
        play: (t, power) => {
          const crooked = 1 - ramp(t, 3, 6) + ramp(t, 9.2, 9.45);
          const on = backOut(MathUtils.clamp((t - 1.7) / 0.9, 0, 1));
          const off = ramp(t, 6.5, 7.5);
          tray.visible = t > 1.7 && t < 7.5;
          tray.position.y = (1 - on) * 15 + off * 15;
          for (const tooth of teeth) {
            tooth.mesh.position.copy(tooth.home);
            tooth.mesh.position.x += tooth.along * crooked;
            tooth.mesh.position.z += tooth.forward * crooked;
            tooth.mesh.quaternion.copy(tooth.turn).multiply(q.copy(straight).slerp(tooth.wrong, crooked));
          }
          light.uniforms.uPower.value = power * (1 - 0.75 * Math.max(0, 1 - Math.abs(t - 9.33) / 0.16));
          clear.uniforms.uPower.value = power * Math.min(1, (t - 1.7) / 0.4) * (1 - off);
        },
      };
    };

    /* Veneers: thin porcelain fronts fly in and settle on worn, stained teeth, one after another. */
    const veneers = (): Show => {
      const s = stand(47, 0.88);
      const light = holoMaterial("light", time);
      const shells = SIX.map((fdi, i) => {
        s.arch.add(place(new Mesh(wornTooth(frontTooth(fdi), 0.5 + ((i * 7) % 5) * 0.22), light), fdi, 2).mesh);
        const porcelain = holoMaterial("shell", time);
        const shell = place(new Mesh(veneerShell(frontTooth(fdi)), porcelain), fdi, 3);
        s.arch.add(shell.mesh);
        const out = frontTooth(fdi).out;
        return { ...shell, porcelain, out, side: Math.sign(frontTooth(fdi).s) };
      });
      const spin = new Quaternion();
      const tumble = new Euler();
      return {
        ...s,
        length: 7.6,
        done: 5,
        uniforms: [light.uniforms, ...shells.map((x) => x.porcelain.uniforms)],
        play: (t, power) => {
          light.uniforms.uPower.value = power;
          light.uniforms.uGrow.value = 1;
          const gone = ramp(t, 6.7, 7.3);
          shells.forEach((x, i) => {
            const k = MathUtils.clamp((t - 0.8 - i * 0.3) / 0.85, 0, 1);
            const away = 1 - backOut(k);
            x.mesh.visible = k > 0;
            x.mesh.position.copy(x.home);
            x.mesh.position.x += x.out[0] * away * 13;
            x.mesh.position.z += x.out[2] * away * 13;
            x.mesh.position.y += away * 4;
            x.mesh.quaternion.copy(x.turn).multiply(spin.setFromEuler(tumble.set(away * 0.7, away * 1.1 * x.side, 0)));
            x.porcelain.uniforms.uPower.value = power * Math.min(1, k * 2.2) * (1 - gone);
          });
        },
      };
    };
    return { root, time, shows: [bonding(), aligners(), veneers()] };
  }, []);

  const state = useMemo(() => shows.map(() => ({ at: 0, power: 0, on: 0, yaw: 0, pitch: 0, near: 0 })), [shows]);

  useEffect(
    () => () =>
      root.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        (o.material as Material).dispose();
      }),
    [root],
  );

  useFrame(({ size }, delta) => {
    const here = useLanding.getState().chapter;
    root.visible = here === "visit" || here === "treatments" || here === "compare";
    if (!root.visible) return;
    const dt = Math.min(delta, 1 / 20);
    if (!calm) time.value += dt;
    const unit = (2 * 20 * Math.tan(MathUtils.degToRad(14))) / size.height; // CSS pixels to scene units
    const lowest = ceiling.el?.getBoundingClientRect().bottom ?? 0;

    shows.forEach((show, i) => {
      const card = platforms[i];
      const s = state[i];
      const box = card?.getBoundingClientRect();
      const landed = !!box && card!.dataset.in !== undefined && box.top < size.height && box.bottom > 0;
      s.on = landed ? s.on + dt : 0;
      // Old projectors stutter before they catch.
      const stutter = calm || s.on > 1.1 ? 1 : s.on < 0.35 ? 0 : 0.35 + 0.65 * Math.round(0.5 + 0.5 * Math.sin(s.on * 61) * Math.sin(s.on * 23));
      s.power += ((landed ? stutter : 0) - s.power) * Math.min(1, dt * 16);
      const shownNow = s.power > 0.01 && !!box;
      show.turntable.visible = show.beam.visible = shownNow;
      if (!shownNow) return;

      s.at = calm ? show.done : (s.at + (s.on > 0.9 ? dt : 0)) % show.length;
      show.play(s.at, s.power);
      show.beamPower.value = s.power;

      const cx = (box.left + box.width / 2 - size.width / 2) * unit;
      const top = (size.height / 2 - box.top) * unit;
      // Fill the space between the headline and the card, but never wider than the card.
      const room = Math.max(70, box.top - lowest - 8);
      const wide = Math.min(box.width * show.span * (isTall() ? 1.12 : 1), room * 1.7);
      const scale = ((wide * unit) / show.width) * (1 + s.near * 0.06) * NEAR;
      const mx = ((live.px + 1) / 2) * size.width;
      const my = ((1 - live.py) / 2) * size.height;
      const over = live.pointer && mx > box.left && mx < box.right && my > box.top - room && my < box.bottom ? 1 : 0;
      s.near += (over - s.near) * Math.min(1, dt * 6);
      const sway = calm ? 0.25 : Math.sin(time.value * 0.55 + i * 1.7) * 0.42;
      const turn = over ? ((mx - box.left) / box.width - 0.5) * 1.9 : sway;
      s.yaw += (turn - s.yaw) * Math.min(1, dt * 4);
      s.pitch += ((over ? ((my - box.top) / room) * 0.35 : 0) - s.pitch) * Math.min(1, dt * 4);

      const float = calm ? 0 : Math.sin(time.value * 1.1 + i * 2) * 0.03;
      show.turntable.position.set(cx * NEAR, (top + room * unit * 0.3 + float) * NEAR, FRONT);
      show.turntable.scale.setScalar(scale);
      show.turntable.rotation.set(0.12 + s.pitch, s.yaw, 0);
      show.beam.position.set(cx, top - 0.02, 0.4);
      show.beam.scale.set(box.width * unit * 0.86, room * unit * 0.98, 1);
    });
  });

  return <primitive object={root} />;
}

