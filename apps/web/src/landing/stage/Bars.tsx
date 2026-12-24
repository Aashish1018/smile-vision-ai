import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { CylinderGeometry, Group, MathUtils, Mesh, MeshPhysicalMaterial, SphereGeometry } from "three";
import { BAR } from "../jaw/JawModel";
import { live } from "../store";
import { jaw, looks } from "./shared";

const FOOT = -34;

/** Twelve gum-pink columns, one a month, that the teeth land on in the clinic's view. */
export function Bars() {
  const { group, columns } = useMemo(() => {
    const gum = new MeshPhysicalMaterial({ color: "#f0777a", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.94 });
    const group = new Group();
    const column = new CylinderGeometry(2.75, 2.95, 1, 28).translate(0, 0.5, 0);
    const cuff = new SphereGeometry(3.15, 28, 18).scale(1, 0.62, 1);
    const columns = Array.from({ length: 12 }, (_, i) => {
      const body = new Mesh(column, gum);
      const top = new Mesh(cuff, gum);
      body.position.set((i - 5.5) * BAR.step, FOOT, BAR.z);
      top.position.set((i - 5.5) * BAR.step, FOOT, BAR.z);
      group.add(body, top);
      return { body, top };
    });
    return { group, columns };
  }, []);

  useEffect(
    () => () => {
      group.removeFromParent();
      columns[0].body.geometry.dispose();
      columns[0].top.geometry.dispose();
      (columns[0].body.material as MeshPhysicalMaterial).dispose();
    },
    [group, columns],
  );

  useFrame(() => {
    const model = jaw.model;
    if (!model) return;
    if (group.parent !== model.upper) model.upper.add(group);
    group.visible = looks.clinic > 0.02;
    if (!group.visible) return;
    columns.forEach(({ body, top }, i) => {
      // Down well before the fade ends, or the last few would linger over the next view's words.
      const rise = MathUtils.smoothstep(looks.clinic, 0.24 + 0.02 * i, 0.62 + 0.03 * i);
      const height = Math.max(0.01, (BAR.floor + live.bars[i] * BAR.tall - FOOT + 0.6) * rise);
      body.scale.y = height;
      top.position.y = FOOT + height - 0.4;
      top.scale.setScalar(Math.min(1, rise * 6));
      top.visible = body.visible = rise > 0.01;
    });
  });
  return null;
}
