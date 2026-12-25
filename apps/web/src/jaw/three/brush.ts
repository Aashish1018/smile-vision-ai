import {
  BufferAttribute, Color, CylinderGeometry, Group, InstancedMesh, LatheGeometry, MathUtils, Matrix4, Mesh, MeshPhysicalMaterial, Quaternion,
  SphereGeometry, Vector2, Vector3, type BufferGeometry,
} from "three";

const BLUE = "#3a4fe0";
const SKY = "#a9b8ff";
const CREAM = "#fff7ee";
/** How long the bristles are, in the jaw's millimetres. */
const BRISTLES = 7.5;
const FOAM = 46;

/**
 * A toothbrush. Its origin is where the tips of the bristles touch, y points from there to the back of
 * the head, and x along the handle.
 */
function brushBody(material: MeshPhysicalMaterial): Mesh {
  // Turned like wood on a lathe, laid down, then flattened and bent a little.
  const outline: [along: number, radius: number][] = [
    [-10, 0.01], [-9.6, 2.2], [-8, 3.6], [-3, 4.3], [4, 4.2], [9, 3.1], [14, 1.9], [24, 1.75], [36, 2.3], [43.9, 3.4], [44.1, 3.42], [50, 4], [61.9, 4.8], [62.1, 4.82], [66, 5], [86, 4.6], [106, 5.2], [126, 4.7], [134, 3.4], [137, 0.01],
  ];
  const geo = new LatheGeometry(outline.map(([along, radius]) => new Vector2(radius, along)), 24).rotateZ(-Math.PI / 2);
  const pos = geo.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  const [blue, cream] = [new Color(BLUE), new Color(CREAM)];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const flat = MathUtils.smoothstep(x, 8, 30); // the head is flat, the handle round
    pos.setY(i, pos.getY(i) * MathUtils.lerp(0.5, 1, flat) + BRISTLES + 1.9 + Math.max(0, x - 14) ** 2 * 0.0011);
    ((x > 44 && x < 62) || x > 126 ? cream : blue).toArray(colors, i * 3);
  }
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return new Mesh(geo, material);
}

/** The brush and the foam it makes. Lives in the scene, not in the jaw, so it can come and go. */
export class Brush {
  readonly group = new Group();
  /** The brush itself: whatever moves it writes to this. */
  readonly body = new Group();
  private readonly foam: InstancedMesh;
  private readonly bubbles = Array.from({ length: FOAM }, () => ({ at: new Vector3(), drift: new Vector3(), age: 9, life: 1, size: 0 }));
  private next = 0;
  private due = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly things: { dispose(): void }[] = [];

  constructor() {
    const plastic = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 });
    const nylon = new MeshPhysicalMaterial({ roughness: 0.55, sheen: 0.6, sheenColor: new Color("#ffffff") });
    const wet = new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, emissive: "#ffffff", emissiveIntensity: 0.16 });
    const body = brushBody(plastic);
    const tuft: BufferGeometry = new CylinderGeometry(0.82, 0.72, BRISTLES, 8).translate(0, BRISTLES / 2, 0);
    const spots: [number, number][] = [];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) spots.push([-7.6 + i * 1.85, -2.55 + j * 1.7]);
    const tufts = new InstancedMesh(tuft, nylon, spots.length);
    spots.forEach(([x, z], i) => {
      const edge = i % 4 === 0 || i % 4 === 3;
      tufts.setMatrixAt(i, this.m.makeTranslation(x, 0, z));
      tufts.setColorAt(i, new Color(edge ? CREAM : SKY));
    });
    this.body.add(body, tufts);
    const drop = new SphereGeometry(1, 14, 10);
    this.foam = new InstancedMesh(drop, wet, FOAM);
    this.foam.frustumCulled = false;
    this.group.add(this.body, this.foam);
    this.things.push(plastic, nylon, wet, body.geometry, tuft, drop, tufts, this.foam);
    this.group.visible = false;
  }

  /** Foam rises from the tips while `busy`. */
  update(dt: number, busy: boolean) {
    const scale = this.body.scale.x;
    this.due -= dt;
    if (busy && this.due < 0) {
      this.due = 0.05;
      const b = this.bubbles[(this.next = (this.next + 1) % FOAM)];
      const [a, c] = [Math.random() * 2 - 1, Math.random() * 2 - 1];
      this.v.set(a * 9, 0.6 + Math.random() * 2, c * 4.4).multiplyScalar(scale).applyQuaternion(this.body.quaternion);
      b.at.copy(this.body.position).add(this.v);
      b.drift.set(a * 2, 1 + Math.random() * 3, 2 + Math.random() * 3).multiplyScalar(scale);
      Object.assign(b, { age: 0, life: 0.7 + Math.random() * 1.1, size: (0.5 + Math.random() ** 2 * 1.5) * scale });
    }
    this.bubbles.forEach((b, i) => {
      b.age += dt;
      const k = b.age / b.life;
      b.at.addScaledVector(b.drift, dt);
      const size = k < 1 ? b.size * Math.min(1, k * 5) * (1 - MathUtils.smoothstep(k, 0.82, 1)) : 0;
      this.foam.setMatrixAt(i, this.m.compose(b.at, this.q, this.v.setScalar(Math.max(1e-5, size))));
    });
    this.foam.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const thing of this.things) thing.dispose();
  }
}
