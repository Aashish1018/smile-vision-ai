import { BufferAttribute, CatmullRomCurve3, Mesh, TubeGeometry, Vector3 } from "three";
import type { PlacedTooth } from "../anatomy";
import { createInkMaterial } from "./materials";

/** A pen line on the gums, just above the necks of a row of neighbouring teeth. In the arch's own frame. */
export function createGumLine(row: PlacedTooth[]): { mesh: Mesh; width: { value: number } } {
  const points = row.flatMap((t) =>
    [-0.4, 0, 0.4].map((k) => {
      const across = k * t.width;
      const out = t.depth / 2 + 1.7;
      return new Vector3(t.neck[0] + t.along[0] * across + t.out[0] * out, t.neck[1] - 0.9, t.neck[2] + t.along[2] * across + t.out[2] * out);
    }),
  );
  // A hair-thin tube: the ink material widens it to the same number of pixels at any distance.
  const tube = new TubeGeometry(new CatmullRomCurve3(points), points.length * 5, 0.02, 6);
  tube.setAttribute("aBare", new BufferAttribute(new Float32Array(tube.getAttribute("position").count).fill(1), 1));
  const { material, width } = createInkMaterial();
  const mesh = new Mesh(tube, material);
  mesh.renderOrder = 12;
  mesh.visible = false;
  return { mesh, width };
}
