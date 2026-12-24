import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshPhysicalMaterial, SphereGeometry, Vector3 } from "three";
import { reducedMotion } from "../scroll";
import { play } from "../sound";
import { bubblegum, jaw } from "./shared";

const BLOBS = 34;
/** Between the front teeth, in the jaw's own millimetres. */
const LIPS = new Vector3(0, -2.5, 26);

/** `bubblegum.size` from here on bursts the bubble. */
export const POP = 1.8;

/**
 * Bubble gum blown by the jaw: it grows, wobbles, then bursts. Not on the page at the moment. It's kept
 * because it's meant to come back inside the app; mount it next to <JawActor /> and set `bubblegum.size`.
 */
export function Bubble() {
  const calm = useMemo(reducedMotion, []);
  const parts = useMemo(() => {
    const uniforms = { uTime: { value: 0 }, uWobble: { value: 0 }, uThin: { value: 0 } };
    const gum = new MeshPhysicalMaterial({
      color: new Color("#ff5d8d"), roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.04, transparent: true,
    });
    gum.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime, uWobble;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float ripple = sin(position.x * 4.0 + uTime * 6.0) * sin(position.y * 5.0 - uTime * 7.0) * sin(position.z * 3.0 + uTime * 5.0);
          transformed *= 1.0 + uWobble * ripple;
          float neck = smoothstep(-0.55, -1.0, position.z); // drawn in where it leaves the teeth
          transformed.xy *= 1.0 - neck * 0.45;
          transformed.z -= neck * 0.12;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uThin;")
        .replace(
          "#include <opaque_fragment>",
          `float rim = 1.0 - saturate(dot(normalize(vViewPosition), normal));
          outgoingLight += vec3(1.0, 0.45, 0.6) * pow(rim, 2.4) * 0.35;
          outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.1, 1.35, 1.3) + 0.05, uThin * (1.0 - rim)); // stretched gum goes pale
          diffuseColor.a = mix(0.97, mix(0.55, 0.98, pow(rim, 1.3)), uThin);
          #include <opaque_fragment>`,
        );
    };
    const group = new Group();
    const ball = new Mesh(new SphereGeometry(1, 72, 54), gum);
    group.add(ball);
    const bits = new InstancedMesh(new SphereGeometry(1, 14, 10), new MeshPhysicalMaterial({ color: "#ff5d8d", roughness: 0.25, clearcoat: 1 }), BLOBS);
    bits.frustumCulled = false;
    bits.visible = false;
    group.add(bits);
    const flying = Array.from({ length: BLOBS }, () => ({ at: new Vector3(), v: new Vector3(), size: 1 }));
    return { group, ball, bits, uniforms, flying };
  }, []);
  const state = useRef({ size: 0, speed: 0, popped: false, age: 9 });
  const m = useMemo(() => new Matrix4(), []);

  useEffect(
    () => () => {
      parts.group.removeFromParent();
      for (const mesh of [parts.ball, parts.bits]) {
        mesh.geometry.dispose();
        (mesh.material as MeshPhysicalMaterial).dispose();
      }
    },
    [parts],
  );

  useFrame((_, delta) => {
    const model = jaw.model;
    if (!model) return;
    const { group, ball, bits, uniforms, flying } = parts;
    if (group.parent !== model.upper) model.upper.add(group);
    const dt = Math.min(delta, 1 / 30);
    const s = state.current;
    const want = bubblegum.size;

    if (!s.popped && want >= POP && s.size > POP * 0.86) {
      s.popped = true;
      s.age = 0;
      play.pop();
      model.wobble(1);
      const r = radius(s.size);
      flying.forEach((b, i) => {
        // Evenly spread directions, so the burst looks round from any side.
        const y = 1 - (2 * (i + 0.5)) / BLOBS;
        const a = i * 2.39996;
        const ring = Math.sqrt(1 - y * y);
        b.at.set(Math.cos(a) * ring, y, Math.sin(a) * ring).multiplyScalar(r).add(ball.position);
        b.v.copy(b.at).sub(ball.position).normalize().multiplyScalar(95 + (i % 5) * 22);
        b.v.y += 35;
        b.size = 0.9 + (i % 4) * 0.55;
      });
    }
    if (s.popped && want < POP * 0.8) {
      s.popped = false;
      s.size = s.speed = 0;
    }

    // Springy growth: a jump in the quote makes the bubble overshoot and settle.
    const target = s.popped ? 0 : Math.min(want, POP);
    s.speed += ((target - s.size) * 60 - s.speed * 9) * dt;
    s.size = calm ? target : Math.max(0, s.size + s.speed * dt);
    const r = radius(s.size);
    ball.visible = r > 0.4 && !s.popped;
    ball.scale.setScalar(Math.max(r, 0.01));
    ball.position.copy(LIPS);
    ball.position.z += r * 0.93;
    const over = MathUtils.clamp((s.size - 1) / (POP - 1), 0, 1);
    uniforms.uTime.value += calm ? 0 : dt;
    uniforms.uWobble.value = 0.012 + over * 0.035 + Math.min(0.06, Math.abs(s.speed) * 0.012);
    uniforms.uThin.value = MathUtils.smoothstep(s.size, 0.6, POP);

    s.age += dt;
    bits.visible = s.age < 1.1 && !calm;
    if (bits.visible) {
      flying.forEach((b, i) => {
        b.v.y -= 240 * dt;
        b.at.addScaledVector(b.v, dt);
        m.makeScale(1, 1, 1).scale(new Vector3().setScalar(b.size * Math.max(0.001, 1 - s.age / 1.1)));
        bits.setMatrixAt(i, m.setPosition(b.at));
      });
      bits.instanceMatrix.needsUpdate = true;
    }
  });
  return null;
}

/** Radius in millimetres: quick to appear, then growing steadily. */
function radius(size: number): number {
  return size <= 0.02 ? 0 : 3 + 14.5 * size;
}
