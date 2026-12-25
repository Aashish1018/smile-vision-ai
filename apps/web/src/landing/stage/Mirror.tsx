import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { CircleGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, TorusGeometry } from "three";
import { shown } from "../director";
import { reducedMotion } from "@/lib/motion";
import { live } from "../store";

/** The dentist's mirror, which drifts in from outside while you're behind the teeth. */
export function Mirror() {
  const mirror = useMemo(() => {
    const steel = new MeshStandardMaterial({ color: "#a08f99", metalness: 1, roughness: 0.22 });
    const glass = new MeshStandardMaterial({ color: "#ffffff", metalness: 1, roughness: 0.02 });
    const group = new Group();
    const rod = new Mesh(new CylinderGeometry(0.035, 0.05, 3.4, 14).translate(0, -1.7, 0).rotateX(0.35), steel);
    rod.position.y = -0.44;
    group.add(
      new Mesh(new CircleGeometry(0.42, 48), glass),
      new Mesh(new TorusGeometry(0.43, 0.035, 14, 60), steel),
      new Mesh(new CircleGeometry(0.44, 48).rotateY(Math.PI), steel),
      rod,
    );
    return group;
  }, []);

  useEffect(
    () => () =>
      mirror.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        (o.material as MeshStandardMaterial).dispose();
      }),
    [mirror],
  );

  const calm = useMemo(reducedMotion, []);
  useFrame(({ clock }) => {
    const inside = MathUtils.smoothstep(shown.inside, 0.7, 1);
    mirror.visible = inside > 0.01;
    if (!mirror.visible) return;
    const [px, py, bob] = calm ? [0, 0, 0] : [live.px, live.py, Math.sin(clock.elapsedTime * 1.1) * 0.04];
    mirror.position.set(-2.5 - px * 0.35, MathUtils.lerp(-3.4, -0.5, inside) + py * 0.2 + bob, 1.35);
    mirror.rotation.set(0.25 + py * 0.2, Math.PI + 0.55 - px * 0.3, 0.42);
  });
  return <primitive object={mirror} />;
}
