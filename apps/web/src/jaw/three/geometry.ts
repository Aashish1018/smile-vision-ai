import { BufferAttribute, BufferGeometry, Color, Matrix4, Quaternion, Vector3 } from "three";
import { buildTooth, gumEdge, type PlacedTooth } from "../anatomy";

/** Millimetres to scene units. */
export const SCALE = 0.1;

const ROOT = new Color("#f1d3b3");
const NECK = new Color("#fbe9cd");
// Slightly green on paper: the pink studio light turns it back into a natural cream.
const BODY = new Color("#f5fbf3");
const EDGE = new Color("#eaf5f6");
const OPEN = new Color("#ffffff");
const BOUNCE = new Color("#eba596");

/** A tooth with its natural colour gradient: warm root, creamy body, cooler see-through edge. */
export function toothGeometry(tooth: PlacedTooth): BufferGeometry {
  const { positions, indices, heights, shade } = buildTooth(tooth);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setIndex(new BufferAttribute(new Uint16Array(indices), 1));
  geo.computeVertexNormals();

  const colors = new Float32Array(positions.length);
  const c = new Color();
  const tint = new Color();
  const front = tooth.kind === "incisor" || tooth.kind === "canine";
  heights.forEach((h, i) => {
    if (h < 0) c.copy(NECK).lerp(ROOT, Math.min(1, -h * 1.6));
    else if (h < 0.45) c.copy(NECK).lerp(BODY, h / 0.45);
    else c.copy(BODY).lerp(EDGE, front ? Math.max(0, (h - 0.72) / 0.28) : 0);
    // Shade is pink, not grey: next to gums, the light that reaches a crevice has bounced off them.
    const nearGum = h > 0 ? 0.42 * Math.max(0, 1 - h / 0.4) ** 1.5 : 0;
    c.multiply(tint.copy(OPEN).lerp(BOUNCE, Math.min(1, shade[i] * 0.8 + nearGum)));
    c.toArray(colors, i * 3);
  });
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  geo.setAttribute("aHeight", new BufferAttribute(heights, 1));
  // How far each point is above the gum, in mm, so a pen line can follow the part you can see.
  const bare = heights.map((h, i) => h * tooth.crown - gumEdge(tooth, positions[i * 3]) - 0.5);
  geo.setAttribute("aBare", new BufferAttribute(bare, 1));
  geo.computeBoundingSphere();
  return geo;
}

/** Where a tooth stands in its arch: neck position, turned to face outwards, crown leaning. */
export function toothTransform(tooth: PlacedTooth): { position: Vector3; quaternion: Quaternion } {
  const basis = new Matrix4().makeBasis(new Vector3(...tooth.along), new Vector3(0, 1, 0), new Vector3(...tooth.out));
  const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (tooth.lean * Math.PI) / 180);
  return {
    position: new Vector3(...tooth.neck),
    quaternion: new Quaternion().setFromRotationMatrix(basis).multiply(lean),
  };
}

/** Reads the file written by `scripts/bake-gums.ts` (layout documented there). */
export function parseGum(buffer: ArrayBuffer): BufferGeometry {
  const head = new DataView(buffer);
  const count = head.getUint32(0, true);
  const indexCount = head.getUint32(4, true);
  const lo = [8, 12, 16].map((o) => head.getFloat32(o, true));
  const size = [20, 24, 28].map((o) => head.getFloat32(o, true));

  const packed = new Uint16Array(buffer, 32, count * 4);
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < count; v++)
    for (let i = 0; i < 3; i++) positions[v * 3 + i] = lo[i] + (packed[v * 4 + i] / 65535) * size[i];

  // Normals and shading keep their padding byte, which is what the itemSize-4 view skips over.
  const normals = new Int8Array(buffer, 32 + count * 8, count * 4);
  const shade = new Uint8Array(buffer, 32 + count * 12, count * 4);
  const normal3 = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) for (let i = 0; i < 3; i++) normal3[v * 3 + i] = normals[v * 4 + i] / 127;

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("normal", new BufferAttribute(normal3, 3));
  geo.setAttribute("aShade", new BufferAttribute(shade, 4, true));
  geo.setIndex(new BufferAttribute(new Uint16Array(buffer, 32 + count * 16, indexCount), 1));
  geo.computeBoundingSphere();
  return geo;
}
