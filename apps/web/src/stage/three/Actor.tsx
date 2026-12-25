import { useCallback, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, MathUtils, Raycaster, Vector2, Vector3 } from "three";
import { useTheme } from "@/contexts/ThemeContext";
import { ARCH_ORIGIN, groups, MAP } from "@/jaw/outline";
import { spread } from "@/jaw/spread";
import { play } from "@/jaw/sound";
import { keyOf } from "@/jaw/teeth";
import { CHART_Z, columnChart, columnX, fitColumns, frontTeeth, MOST_COLUMNS } from "@/jaw/three/chart";
import { Bubble } from "@/jaw/three/Bubble";
import { Columns } from "@/jaw/three/Columns";
import { JawModel } from "@/jaw/three/JawModel";
import { inkScreen, jawUniforms } from "@/jaw/three/materials";
import type { SatinUniforms } from "@/jaw/three/satinUniforms";
import { useJaw } from "@/jaw/three/useJaw";
import { reducedMotion } from "@/lib/motion";
import { brushedBy } from "../brushing";
import { SHOWS } from "../fixes";
import { columnLabels, pins } from "../pins";
import { actOf, live, LOST, notesOf, pick, scene, setStage, useStage } from "../store";
import { Brushing } from "./Brushing";
import { Fixes } from "./Fixes";
import { glide, settled, type Glider } from "./glide";
import { LostTooth } from "./LostTooth";
import { brushView, closeUp, HELLO, POSES, WHOLE, type Pose } from "./poses";
import { Print } from "./Print";

const MOOD = {
  light: ["#f4a49f", "#fdd3ca", "#ee8f8b"].map((c) => new Color(c)),
  dark: ["#3a0f19", "#5a1b28", "#24080f"].map((c) => new Color(c)),
};
/** The jaw's rough size at s = 1, and the map's with its pins, in scene units. */
const JAW = { width: 7.6, height: 7.4 };
const FLAT = { width: (MAP.width + 14) * JawModel.scale, height: (MAP.height + 2) * JawModel.scale };
/** The arches lie down almost completely; the rest keeps a hint of depth. */
const LYING = 1.5;
const FIELDS = Object.keys(HELLO) as (keyof Pose)[];

const v = new Vector3();
const w = new Vector3();

/** The jaw on the app's screens. Reads what the page asks for and glides there. */
export function Actor({ satin, resting }: { satin: SatinUniforms; resting: { current: boolean } }) {
  const model = useJaw();
  const dark = useTheme().theme === "dark";
  const layout = useMemo(() => columnChart(5), []);
  const columns = useMemo(() => new Columns(layout, MOST_COLUMNS), [layout]);
  const fixes = useMemo(() => new Fixes(model), [model]);
  const brushing = useMemo(() => new Brushing(model), [model]);
  const lost = useMemo(() => new LostTooth(model), [model]);
  const print = useMemo(() => new Print(() => scene.redraw()), []);
  const { invalidate, camera, gl, get } = useThree();
  const calm = useMemo(reducedMotion, []);
  const pose = useMemo(() => Object.fromEntries(FIELDS.map((f) => [f, { at: HELLO[f], speed: 0 }])) as Record<keyof Pose, Glider>, []);
  /** Moves the whole jaw so that the teeth being looked at end up in the middle. */
  const shift = useMemo(() => [0, 1, 2].map((): Glider => ({ at: 0, speed: 0 })), []);
  const state = useRef({
    time: 0, born: -1, yaw: 0, pitch: 0, lookX: 0, lookY: 0, tooth: null as number | null, busyUntil: 0, marks: "", chewed: 0, posed: 0, away: 0, mood: -1, shade: 0,
    keep: { x: 0, z: 0, reach: 40 }, heights: [] as number[], shake: 0,
  });
  const ray = useMemo(() => ({ caster: new Raycaster(), at: new Vector2() }), []);

  const stageEl = () => gl.domElement.closest<HTMLElement>(".stage");
  /** 1 when nothing about the jaw should breathe: laid out as a map, standing as a chart, or seen up close. */
  const stillness = useCallback(() => Math.min(1, Math.max(pose.unfold.at, pose.chart.at, pose.noUpper.at, pose.noLower.at)), [pose]);

  // Draw when something changes. Between changes the jaw breathes, a few frames at a time.
  useEffect(() => {
    let timer = 0;
    scene.redraw = () => {
      state.current.busyUntil = performance.now() + 700;
      invalidate();
    };
    const stop = useStage.subscribe(scene.redraw);
    const breathe = () => {
      if (resting.current && stillness() < 0.98 && !calm && document.visibilityState === "visible") invalidate();
      timer = window.setTimeout(breathe, 50);
    };
    breathe();
    scene.redraw();
    return () => {
      stop();
      window.clearTimeout(timer);
      scene.redraw = () => {};
    };
  }, [invalidate, calm, resting, stillness]);

  useEffect(() => scene.redraw(), [dark]);
  useEffect(() => {
    model.upper.add(columns.group, print.mesh);
    return () => {
      columns.dispose();
      print.dispose();
    };
  }, [model, columns, print]);
  useEffect(
    () => () => {
      fixes.stop();
      brushing.dispose();
      lost.dispose();
    },
    [fixes, brushing, lost],
  );

  // A click lands on a tooth: on one with a note it opens the note, on any other it plays the tooth's piano key.
  useEffect(() => {
    scene.tap = () => {
      const fdi = state.current.tooth;
      const stage = useStage.getState();
      if (fdi === null) {
        // With something between its teeth, it shakes it like a puppy.
        if (actOf(stage) === "print" && !calm) state.current.shake = 1;
        return scene.redraw();
      }
      if (fdi === LOST && actOf(stage) === "lost") return setStage({ found: true });
      model.poke(fdi, state.current.time, 1.1);
      play.piano(keyOf(fdi));
      const note = actOf(stage) === "map" ? notesOf(stage).find((n) => n.n !== stage.picked && n.teeth.includes(fdi)) : undefined;
      if (note) pick(note.n);
      scene.redraw();
    };
    scene.cheer = () => {
      model.chomp();
      for (const fdi of [11, 41]) model.poke(fdi, state.current.time + 0.45, 1.2);
      scene.redraw();
    };
    return () => {
      scene.tap = scene.cheer = () => {};
    };
  }, [model, calm]);

  // For the measuring scripts. Compiled out of production builds.
  if (import.meta.env.DEV) Object.assign(window, { stage: get, jaw: model, jawRests: resting, setStage, live, fixes, brushing });

  useFrame(({ size, clock }, delta) => {
    const dt = Math.min(delta, 1 / 20);
    const s = state.current;
    if (s.born < 0) {
      s.born = clock.elapsedTime;
      setStage({ ready: true });
    }
    const age = calm ? 10 : clock.elapsedTime - s.born;
    s.time += calm ? 0 : dt;

    // 1. What the page wants, and one step towards it.
    const stage = useStage.getState();
    const { picked, hinted, serious } = stage;
    const notes = notesOf(stage);
    const act = actOf(stage);
    const note = act === "map" ? notes.find((n) => n.n === picked) : undefined;
    const fix = act === "fix" ? stage.fix : null;
    const whole = fix ? SHOWS[fix.code]?.whole : undefined;
    const brushed = brushedBy(live.brushEnd);
    const spot = brushing.plan(act === "brush", brushed, dt, s.time, calm);
    const close = spot ? brushView(spot) : note ? closeUp(model, note.teeth) : fix && !whole ? closeUp(model, fix.teeth) : null;
    const want: Pose = { ...HELLO, ...POSES[act], ...(whole && WHOLE[whole]), ...close?.pose };
    if (fix && close) want.s *= 1.25; // no pins to leave room for
    if (act === "brush" && brushed === 1) Object.assign(want, POSES.smile);
    if (live.talk > 0) {
      want.open += live.talk * (0.2 + 0.2 * Math.sin(s.time * 19));
      live.talk = Math.max(0, live.talk - dt * 1.6);
    }
    let moving = age < 2.4;
    // Another number of columns takes other teeth, so the old ones go back into the gums first.
    const regroup = act === "chart" && stage.columns.length !== layout.teeth.length;
    if (regroup) {
      moving = true;
      if (pose.chart.at > 0.04) want.chart = 0;
      else layout.teeth = frontTeeth(stage.columns.length);
    }
    // The first time, the jaw says hello before it folds out.
    if (age < 0.9) Object.assign(want, HELLO);
    for (const f of FIELDS) {
      if (calm) pose[f].at = want[f];
      else glide(pose[f], want[f], act === "talk" && f === "open" ? 16 : 5.2, dt);
      moving ||= !settled(pose[f], want[f]);
    }
    // Looks away and comes back to face the camera, over and over: this is how to stand for the photo.
    if (act === "pose" && !calm) {
      moving = true;
      const t = (s.time - s.posed) % 7;
      const away = MathUtils.smoothstep(t, 3.6, 4.3) - MathUtils.smoothstep(t, 5.4, 6.1);
      s.away += (away - s.away) * Math.min(1, dt * 9);
    } else {
      s.posed = s.time;
      s.away = calm ? 0 : s.away * Math.exp(-dt * 6);
    }
    stageEl()?.toggleAttribute("data-framed", act === "pose" && s.away < 0.12 && age > 1.4);
    if (act === "blow" || act === "brush" || live.gum > 0) moving = true;
    if (act === "think") {
      moving = true;
      if (s.time - s.chewed > 0.85) {
        s.chewed = s.time;
        model.chomp();
      }
    }
    const ease = (from: number, to: number, rate: number) => {
      moving ||= Math.abs(to - from) > 0.004;
      return from + (to - from) * (calm ? 1 : Math.min(1, dt * rate));
    };
    const mood = dark || serious ? 1 : 0;
    s.mood = s.mood < 0 ? mood : ease(s.mood, mood, 3);
    s.shade = ease(s.shade, act === "smile" ? MathUtils.lerp(-0.5, 0.6, live.before) : 0, 7);
    [satin.uBase, satin.uLight, satin.uDeep].forEach((c, i) => c.value.copy(MOOD.light[i]).lerp(MOOD.dark[i], s.mood));
    const p = (f: keyof Pose) => pose[f].at;

    // 2. Turning after the pointer, and by dragging.
    const { pointer, drag, room } = live;
    const aim = pointer.on && !drag.on ? 1 : 0;
    s.lookX += (pointer.x * aim - s.lookX) * Math.min(1, dt * 4);
    s.lookY += (pointer.y * aim - s.lookY) * Math.min(1, dt * 4);
    s.yaw += drag.x * 0.009;
    s.pitch = MathUtils.clamp(s.pitch + drag.y * 0.005, -0.9, 0.9);
    drag.x = drag.y = 0;
    if (!drag.on) {
      s.yaw *= Math.exp(-dt * 1.5);
      s.pitch *= Math.exp(-dt * 1.8);
    }
    s.shake *= Math.exp(-dt * 2.6);
    moving ||= Math.abs(s.yaw) + Math.abs(s.pitch) + s.shake > 0.004 || Math.abs(pointer.x * aim - s.lookX) > 0.004;

    // 3. Place both arches in the free part of the stage.
    const viewH = 2 * 20 * Math.tan(MathUtils.degToRad(14));
    const unit = viewH / size.height;
    const cx = (room.x + room.w / 2 - size.width / 2) * unit;
    const cy = (size.height / 2 - room.y - room.h * (0.5 - p("up"))) * unit;
    const asJaw = Math.min((room.w * 0.92 * unit) / JAW.width, (room.h * 0.96 * unit) / JAW.height);
    const roomForPins = room.h < 220 ? 26 : 0;
    const asMap = Math.min((room.w * unit) / FLAT.width, ((room.h - roomForPins) * unit) / FLAT.height);
    const unfold = p("unfold");
    const flat = p("flat");
    const chart = MathUtils.clamp(p("chart"), 0, 1);
    const { width: chartW, height: chartH, ...sizes } = fitColumns(room.w / room.h, layout.teeth.length);
    Object.assign(layout, sizes);
    const asChart = Math.min((room.w * unit) / chartW, (room.h * unit) / chartH) / JawModel.scale;
    const fit = MathUtils.lerp(MathUtils.lerp(asJaw * p("s"), asMap, unfold), asChart, chart);
    const free = 1 - unfold * 0.8;
    const still = calm ? 1 : stillness();
    const float = Math.sin(s.time * 0.8) * 0.05 * (1 - still);
    const lift = (p("open") * 0.5 * (1 - Math.max(p("noUpper"), p("noLower"))) + float) * (1 - unfold) * fit;
    const rx = p("rx") - s.lookY * 0.2 * p("follow") + s.pitch * free + s.away * 0.2;
    const ry = p("ry") + s.lookX * 0.42 * p("follow") + s.yaw * free - s.away * 0.7 + Math.sin(s.time * 19) * 0.24 * s.shake;
    for (const [root, side] of [[model.upper, 1], [model.lower, -1]] as const) {
      root.scale.setScalar(JawModel.scale * fit);
      root.rotation.set(MathUtils.lerp(rx, -side * LYING + rx, unfold), ry, 0);
      root.position.set(cx, cy + lift + side * unfold * ARCH_ORIGIN * JawModel.scale * fit, 0);
    }
    model.upper.position.y += p("noUpper") * viewH * 1.2;
    model.lower.position.y -= Math.min(1, p("noLower") + chart) * viewH * 1.2;
    model.upper.visible = p("noUpper") < 0.97;
    model.lower.visible = p("noLower") + chart < 0.97;

    if (act === "chart" && !regroup) s.heights = stage.columns.map(({ value }, i) => (chart > 0.2 ? ease(s.heights[i] ?? 0, value / 100, 5) : value / 100));
    const heights = s.heights;
    stageEl()?.toggleAttribute("data-charted", act === "chart" && !regroup && chart > 0.9);
    if (close) s.keep = close.keep;
    const keep = { ...s.keep, reach: MathUtils.lerp(140, s.keep.reach, p("near")) };
    model.update({ time: s.time, dt, age, open: p("open"), hovered: s.tooth, dirt: brushing.dirt, still, chart, layout, bars: heights, keep });
    columns.update(chart, heights);
    jawUniforms.uShade.value = s.shade;
    jawUniforms.uFlat.value = MathUtils.clamp(flat, 0, 1);
    jawUniforms.uXray.value = 0;

    // 4. Bring the teeth being looked at to the middle.
    const at = [0, 0, 0];
    if (close) {
      const root = model.get(close.teeth[0])!.tooth.jaw === "upper" ? model.upper : model.lower;
      const aside = !note ? 0 : root === model.upper ? 0.06 : -0.06; // leaves space for the pin, which hangs off the biting edge
      const slid = root === model.upper ? p("noUpper") : -p("noLower");
      root.updateMatrixWorld(true);
      w.set(0, 0, 0);
      for (const fdi of close.teeth) w.add(model.spot(fdi, 0.5, 2, v));
      w.divideScalar(close.teeth.length);
      at[0] = cx - w.x;
      at[1] = cy + room.h * aside * unit - (w.y - slid * viewH * 1.2);
      at[2] = -w.z;
    }
    shift.forEach((g, i) => {
      if (calm) g.at = at[i];
      else glide(g, at[i], 5.2, dt);
      moving ||= !settled(g, at[i]);
    });
    for (const root of [model.upper, model.lower]) {
      root.position.x += shift[0].at;
      root.position.y += shift[1].at;
      root.position.z += shift[2].at;
      root.updateMatrixWorld(true);
    }

    // 5. Whatever is being done to the teeth.
    if (brushing.move(act === "brush", spot, dt, s.time, calm)) moving = true;
    const step = age > 1.2 ? fixes.update(fix, dt, calm) : null;
    if (!fixes.idle) moving ||= !calm;
    if (step !== stage.step) setStage({ step });
    if (print.update(act === "print" && age > 1.6, live.photo, ry, dt, s.time, calm)) moving = true;
    w.set(cx + room.w * 0.24 * unit, cy - room.h * 0.4 * unit, 2.4);
    if (lost.update(act === "lost" && age > 2.2, w, dt, s.time, calm)) moving = true;

    // 6. The tooth under the pointer.
    let tooth: number | null = null;
    if (pointer.on && !drag.on && chart < 0.1) {
      ray.caster.setFromCamera(ray.at.set(pointer.x, pointer.y), camera);
      tooth = model.pick(ray.caster)?.tooth.fdi ?? null;
    }
    if (tooth !== s.tooth) {
      s.tooth = tooth;
      stageEl()?.toggleAttribute("data-on-tooth", tooth !== null);
      if (tooth !== null && unfold < 0.5) model.poke(tooth, s.time, 0.2);
      scene.redraw();
    }

    // 7. Pen lines and pins.
    const strong = act === "map" ? (picked ?? hinted) : null;
    const drawn = act === "map" && age > 1.6 ? notes.filter((n) => strong === null || n.n === strong) : [];
    const key = drawn.map((n) => `${n.n}:${n.teeth}`).join();
    if (key !== s.marks) {
      s.marks = key;
      model.mark(drawn.filter((n) => !n.gums).flatMap((n) => n.teeth));
      model.markGums(drawn.filter((n) => n.gums).flatMap((n) => groups(n.teeth).map((g) => g.map((t) => t.fdi))));
      scene.redraw();
    }
    inkScreen.value.set(size.width, size.height);
    const screen = (from: Vector3) => {
      from.project(camera);
      return { x: (from.x * 0.5 + 0.5) * size.width, y: (0.5 - from.y * 0.5) * size.height };
    };
    const spots = [...pins].map((pin) => {
      const { jaw, depth } = model.get(pin.teeth[0])!.tooth;
      const middle = (up: number, out: number) => {
        w.set(0, 0, 0);
        for (const fdi of pin.teeth) w.add(model.spot(fdi, up, model.get(fdi)!.tooth.depth / 2 + out, v));
        return screen(w.divideScalar(pin.teeth.length));
      };
      const face = pin.gums ? middle(MathUtils.lerp(-0.1, 0.45, unfold), 1.7) : middle(MathUtils.lerp(0.55, 0.45, unfold), MathUtils.lerp(-1, 0.4, unfold));
      // On the map a pin stands outside the arch. Up close it hangs just off the biting edge, whichever side of it is further out.
      const lying = middle(0.6, 9.6);
      const [front, behind] = [middle(1, 0), middle(1, -depth)];
      const off = Math.min(52, room.h * 0.14);
      const facing = jaw === "upper" ? Math.max(front.y, behind.y) + off : Math.min(front.y, behind.y) - off;
      return { pin, face, x: MathUtils.lerp((front.x + behind.x) / 2, lying.x, unfold), y: MathUtils.lerp(facing, lying.y, unfold) };
    });
    if (unfold > 0.5) spread(spots, size.width < 700 ? 36 : 46);
    for (const spot of spots) spot.pin.move(spot.x, spot.y, spot.face.x, spot.face.y);

    for (const [i, move] of columnLabels) {
      if (i >= layout.teeth.length) continue; // still regrouping
      const x = columnX(layout, i);
      const at = (y: number) => screen(model.upper.localToWorld(v.set(x, y, CHART_Z)));
      const { crown, width } = model.get(layout.teeth[i])!.tooth;
      const tip = at(layout.floor + (heights[i] ?? 0) * layout.tall + (crown * layout.crown) / width + 1);
      move(tip.x, tip.y, at(layout.floor - 8).y);
    }

    satin.uGlowAt.value = [0.5 + (cx / viewH) * (size.height / size.width), 0.5 + cy / viewH];
    const busy = moving || pointer.on || drag.on || live.talk > 0 || performance.now() < s.busyUntil;
    resting.current = !busy;
    if (busy) invalidate();
  });

  return (
    <>
      <primitive object={model.upper} />
      <primitive object={model.lower} />
      <primitive object={fixes.scene} />
      <primitive object={brushing.brush.group} />
      <primitive object={lost.shadow} />
      <Bubble model={model} size={() => live.gum} photo={() => live.photo} />
    </>
  );
}
