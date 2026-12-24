import { useEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Color, FileLoader, MathUtils, Raycaster, Vector2, Vector3, type PerspectiveCamera } from "three";
import upperUrl from "../assets/gum-upper.bin?url";
import lowerUrl from "../assets/gum-lower.bin?url";
import { anchors } from "../anchors";
import { keyOf } from "../data/teeth";
import { direct, shown, SIZE, TALL_WIDTH } from "../director";
import { parseGum } from "../jaw/geometry";
import { JawModel } from "../jaw/JawModel";
import { inkScreen, jawUniforms } from "../jaw/materials";
import { isTall, reducedMotion } from "../scroll";
import { play } from "../sound";
import { live, useLanding } from "../store";
import { backdropUniforms } from "./backdropUniforms";
import { jaw, looks } from "./shared";

const MOOD = {
  pink: [new Color("#f4a49f"), new Color("#fdd3ca"), new Color("#ee8f8b")],
  dark: [new Color("#3a0f19"), new Color("#5a1b28"), new Color("#24080f")],
  xray: [new Color("#0c1024"), new Color("#1a2450"), new Color("#060814")],
};

const spot = new Vector3();

export function JawActor() {
  const buffers = useLoader(FileLoader, [upperUrl, lowerUrl], (l) => l.setResponseType("arraybuffer")) as ArrayBuffer[];
  const model = useMemo(() => new JawModel({ upper: parseGum(buffers[0]), lower: parseGum(buffers[1]) }), [buffers]);
  const { gl } = useThree();
  const born = useRef<number | null>(null);
  const clock = useRef(0);
  const drag = useRef({ on: false, x: 0, y: 0, yaw: 0, pitch: 0, spin: 0, moved: 0 });
  const turn = useRef({ x: 0, y: 0 });
  const ray = useMemo(() => ({ caster: new Raycaster(), at: new Vector2() }), []);
  const calm = useMemo(reducedMotion, []);

  // Lets the measuring scripts reach the scene. Compiled out of production builds.
  const get = useThree((s) => s.get);
  if (import.meta.env.DEV) Object.assign(window, { stage: get, jaw: model });

  useEffect(() => {
    jaw.model = model;
    return () => {
      jaw.model = null;
    };
  }, [model]);

  // Drag to spin, click to poke. Listens on the window because the canvas sits behind the page.
  useEffect(() => {
    const d = drag.current;
    const down = (e: PointerEvent) => {
      if (live.overUi || e.button !== 0) return;
      Object.assign(d, { on: true, x: e.clientX, y: e.clientY, moved: 0 });
    };
    const move = (e: PointerEvent) => {
      if (!d.on) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.moved += Math.abs(dx) + Math.abs(dy);
      d.x = e.clientX;
      d.y = e.clientY;
      if (e.pointerType === "touch" && Math.abs(dy) > Math.abs(dx)) return;
      const reach = shown.follow > 0.3 ? 1 : 0;
      d.spin = dx * 0.009 * reach;
      d.yaw += d.spin;
      d.pitch = MathUtils.clamp(d.pitch + dy * 0.005 * reach, -0.9, 0.9);
    };
    const up = () => {
      if (d.on && d.moved < 6 && !live.overUi) {
        const { tooth, chapter } = useLanding.getState();
        if (tooth !== null) {
          model.poke(tooth, clock.current, 1.15);
          if (chapter === "top" && !useLanding.getState().sound) model.chomp();
          play.piano(keyOf(tooth));
        }
      }
      d.on = false;
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [model]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 1 / 20);
    const { viewport, size } = state;
    const camera = state.camera as PerspectiveCamera;
    const tall = isTall();
    direct(dt, tall, calm);
    const p = shown;
    const time = (jaw.time = clock.current += dt * (1 - p.still));
    if (born.current === null) {
      born.current = state.clock.elapsedTime;
      useLanding.getState().set({ ready: true });
    }
    const age = calm ? 10 : state.clock.elapsedTime - born.current;

    // The views fade in and out on their own time, whether you scrolled or clicked to them.
    const { view, chapter } = useLanding.getState();
    const lookAt = (id: string) => (chapter === "views" && view === id ? 1 : 0);
    for (const id of ["clinic", "engineer"] as const)
      looks[id] += (lookAt(id) - looks[id]) * (calm ? 1 : Math.min(1, dt * (id === "clinic" ? 3.2 : 5)));

    // The visible plane at the jaw's distance, however the camera is flying about.
    const viewH = 2 * 20 * Math.tan(MathUtils.degToRad(14));
    const viewW = viewH * viewport.aspect;
    const fit = tall ? (viewW * TALL_WIDTH) / SIZE.width : Math.min((viewW * 0.43) / SIZE.width, (viewH * 0.8) / SIZE.height);

    const d = drag.current;
    if (!d.on) {
      d.yaw = (d.yaw + d.spin) * Math.exp(-dt * 1.1);
      d.spin *= Math.exp(-dt * 3);
      d.pitch *= Math.exp(-dt * 1.6);
    }
    const aim = live.pointer && !d.on ? 1 : 0;
    turn.current.x += (live.px * aim - turn.current.x) * Math.min(1, dt * 4);
    turn.current.y += (live.py * aim - turn.current.y) * Math.min(1, dt * 4);

    const chart = looks.clinic;
    const float = Math.sin(time * 0.8) * 0.06 * (1 - p.flat) * (1 - p.inside);
    const lift = p.open * 0.5 * (1 - p.drop) * (1 - p.inside);
    for (const root of [model.upper, model.lower]) {
      root.position.set((p.x + chart * 0.004) * viewW, p.y * viewH + (float + lift * p.s) * fit, 0);
      root.scale.setScalar(JawModel.scale * fit * Math.max(p.s, 0.001) * (1 - chart * 0.09));
      root.rotation.set(
        (p.rx - turn.current.y * 0.2 * p.follow + d.pitch) * (1 - chart),
        (p.ry + turn.current.x * 0.42 * p.follow + d.yaw) * (1 - chart),
        p.rz * (1 - chart),
      );
    }
    model.lower.position.y -= (p.drop + chart) * viewH * 1.25;
    model.upper.visible = p.s > 0.02;
    model.lower.visible = p.s > 0.02 && p.drop < 0.995 && chart < 0.98;

    if (!calm && Math.abs(live.velocity) > 0.012) model.wobble(Math.min(0.75, Math.abs(live.velocity) * 9));

    // Which tooth is under the pointer.
    const store = useLanding.getState();
    let tooth: number | null = null;
    if (live.pointer && !live.overUi && p.dark < 0.5 && p.inside < 0.02 && chart < 0.1) {
      ray.caster.setFromCamera(ray.at.set(live.px, live.py), camera);
      tooth = model.pick(ray.caster)?.tooth.fdi ?? null;
    }
    if (tooth !== store.tooth) {
      store.set({ tooth });
      gl.domElement.ownerDocument.documentElement.classList.toggle("on-tooth", tooth !== null);
      if (tooth !== null) model.poke(tooth, time, 0.22);
    }

    model.update({ time, dt, age, open: p.open, hovered: tooth, dirt: p.dirt, chart, bars: live.bars, still: p.still });
    jawUniforms.uFlat.value = p.flat;
    jawUniforms.uXray.value = looks.engineer;

    const u = backdropUniforms;
    [u.uBase, u.uLight, u.uDeep].forEach((c, i) => {
      c.value.copy(MOOD.pink[i]).lerp(MOOD.dark[i], p.dark).lerp(MOOD.xray[i], looks.engineer);
    });
    u.uGlowAt.value = [0.5 + p.x, 0.5 + p.y];
    u.uLamp.value = MathUtils.smoothstep(p.inside, 0.55, 1);

    fly(camera, p.inside, viewport.aspect);
    camera.updateMatrixWorld();
    model.upper.updateMatrixWorld();
    model.lower.updateMatrixWorld();
    inkScreen.value.set(size.width, size.height);
    for (const a of anchors) {
      a.at(spot);
      spot.project(camera);
      a.move((spot.x * 0.5 + 0.5) * size.width, (-spot.y * 0.5 + 0.5) * size.height);
    }
  });

  return (
    <>
      <primitive object={model.upper} />
      <primitive object={model.lower} />
    </>
  );
}

/** The camera's trip: straight in between the front teeth, then a half turn to look back out. */
function fly(camera: PerspectiveCamera, inside: number, aspect: number) {
  const go = MathUtils.smootherstep(inside, 0, 0.62);
  const spin = MathUtils.smootherstep(inside, 0.45, 1);
  camera.position.set(0, -0.72 * go, MathUtils.lerp(20, -1.5, go));
  camera.rotation.set(0, Math.PI * spin, 0);
  camera.fov = MathUtils.lerp(28, aspect < 0.9 ? 96 : 74, go);
  camera.updateProjectionMatrix();
}
