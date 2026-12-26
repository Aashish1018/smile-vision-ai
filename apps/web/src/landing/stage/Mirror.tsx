import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { CircleGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, type PerspectiveCamera, TorusGeometry, Vector3 } from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { shown } from "../director";
import { reducedMotion } from "@/lib/motion";
import { progressOf } from "../scroll";
import { live } from "../store";
import { jaw } from "./shared";

const UP = new Vector3(0, 1, 0);
/** The dentist's hand, outside and below the chin. */
const HAND = new Vector3(1.4, -3.4, 13);
/** Where the hand is on wide screens: off to the side, so that the handle doesn't run behind the words. */
const SIDE = new Vector3(11, -13, 13);
/** On wide screens the mirror has the empty space left of the words: where on screen, and how wide, from the middle to an edge. */
const LEFT = { x: 0.745, y: -0.12, wide: 0.165 };
/** In between the front teeth, on its way in. */
const DOOR = new Vector3(0.5, -1, 6.5);
/** It's held up to the back of these, one after the other: the patient's upper left side, from the canine to the molars. */
const FIRST = 23;
const LAST = 25;

/** The dentist's mirror. It comes in through the open mouth while you're behind the teeth, and checks the left side. */
export function Mirror() {
  const { all, head, rod, glass } = useMemo(() => {
    const steel = new MeshStandardMaterial({ color: "#a08f99", metalness: 1, roughness: 0.22 });
    const glass = new Reflector(new CircleGeometry(0.42, 48), { color: "#cfcfcf", textureWidth: 512, textureHeight: 512, multisample: 2 });
    const head = new Group();
    head.add(glass, new Mesh(new TorusGeometry(0.43, 0.035, 14, 60), steel), new Mesh(new CircleGeometry(0.44, 48).rotateY(Math.PI).translate(0, 0, -0.03), steel));
    const rod = new Mesh(new CylinderGeometry(0.075, 0.035, 1, 14).translate(0, 0.5, 0), steel); // one long, stretched to the hand
    const all = new Group();
    all.add(head, rod);
    // The mirror doesn't see itself: its steel is away while the glass is drawing what it shows.
    const look = glass.onBeforeRender;
    const metal = [...head.children, rod].filter((part) => part !== glass);
    glass.onBeforeRender = (...scene) => {
      for (const part of metal) part.visible = false;
      look.apply(glass, scene);
      for (const part of metal) part.visible = true;
    };
    return { all, head, rod, glass };
  }, []);

  useEffect(
    () => () => {
      glass.dispose();
      all.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        (o.material as MeshStandardMaterial).dispose();
      });
    },
    [all, glass],
  );

  const calm = useMemo(reducedMotion, []);
  const at = useMemo(() => ({ look: new Vector3(), eye: new Vector3(), teeth: new Vector3(), last: new Vector3(), rim: new Vector3() }), []);
  useFrame(({ clock, camera, viewport }) => {
    const inside = MathUtils.smoothstep(shown.inside, 0.72, 1);
    all.visible = inside > 0.01;
    if (!all.visible || !jaw.model) return;
    const along = calm ? 0.5 : MathUtils.smoothstep(progressOf("visit"), 0.45, 0.68);
    const [px, py, bob] = calm ? [0, 0, 0] : [live.px, live.py, Math.sin(clock.elapsedTime * 1.1) * 0.03];
    // Behind that tooth and a little below it.
    const size = jaw.model.upper.scale.x;
    const wide = viewport.aspect > 0.9; // as in `fly`
    const behind = wide ? -2 : -7;
    jaw.model.spot(FIRST, 0.6, behind, at.teeth).lerp(jaw.model.spot(LAST, 0.6, behind, at.last), along * 0.55);
    if (wide) {
      const up = Math.tan(MathUtils.degToRad((camera as PerspectiveCamera).fov / 2));
      const away = 0.44 / (LEFT.wide * up * viewport.aspect);
      head.position.set(camera.position.x + LEFT.x * up * viewport.aspect * away - px * 0.08, camera.position.y + LEFT.y * up * away + py * 0.06 + bob, camera.position.z + away);
    } else head.position.set(at.teeth.x - 5 * size - px * 0.12, at.teeth.y - 8.5 * size + py * 0.1 + bob, at.teeth.z - 8 * size);
    head.position.lerp(DOOR, 1 - inside);

    // Turned so that you see those teeth in it: half way between your eye and them.
    at.eye.copy(camera.position).sub(head.position).normalize();
    at.teeth.sub(head.position).normalize();
    head.lookAt(at.look.copy(at.eye).add(at.teeth).normalize().add(head.position));

    rod.position.copy(head.position);
    at.rim.copy(wide ? SIDE : HAND).sub(head.position);
    rod.scale.set(1, at.rim.length(), 1);
    rod.quaternion.setFromUnitVectors(UP, at.rim.normalize());
    rod.position.addScaledVector(at.rim, 0.4);
  });
  return <primitive object={all} />;
}
