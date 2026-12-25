import {
  CapsuleGeometry, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry, Group, LatheGeometry, MathUtils, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type BufferGeometry, type Material,
} from "three";

/** What sits on the end of a dentist's hand tool. */
export type Tip = "cup" | "scaler" | "drill" | "lamp" | "mirror";

const steel = () => new MeshStandardMaterial({ color: "#f3eef4", metalness: 0.82, roughness: 0.27, envMapIntensity: 1.25 });

/** Turned like wood on a lathe and laid down: [along, radius] pairs, from the head to the end of the handle. */
function handle(outline: [along: number, radius: number][], head: number): LatheGeometry {
  const geo = new LatheGeometry(outline.map(([along, radius]) => new Vector2(radius, along)), 28).rotateZ(-Math.PI / 2);
  const pos = geo.getAttribute("position");
  // It rises away from the teeth, so there's room for a hand.
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + head + Math.max(0, pos.getX(i) - 6) ** 1.6 * 0.022);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A dentist's hand tool in the jaw's millimetres, held like the toothbrush: its origin is where it touches,
 * y points away from the tooth, and x runs along the handle.
 */
export class Tool {
  readonly body = new Group();
  /** The part that turns, if there is one. */
  readonly spin = new Group();
  private readonly things: { dispose(): void }[] = [];

  constructor(tip: Tip) {
    const metal = steel();
    const add = (geo: BufferGeometry, material: Material, to: Group = this.body) => {
      this.things.push(geo, material);
      const mesh = new Mesh(geo, material);
      to.add(mesh);
      return mesh;
    };
    this.body.add(this.spin);

    if (tip === "mirror") {
      add(new CircleGeometry(9, 48).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: "#b4c2ff", metalness: 1, roughness: 0.03 }));
      add(new CircleGeometry(9.3, 48).rotateX(-Math.PI / 2).translate(0, 0.5, 0), metal);
      add(new TorusGeometry(9.2, 0.8, 14, 60).rotateX(Math.PI / 2), metal);
      add(handle([[9, 0.9], [20, 1], [40, 1.2], [46, 2.6], [90, 3], [130, 2.6], [131, 0.01]], 0), metal);
      return;
    }

    if (tip === "scaler") {
      // Held like a pencil: a slim handle with a fine hook, so you can see what it does.
      const hook = new CatmullRomCurve3([[0, 0], [0.2, 2.6], [2.4, 4.8], [6, 4.6], [11, 5], [17, 6.4]].map(([x, y]) => new Vector3(x, y, 0)));
      add(new TubeGeometry(hook, 40, 0.6, 12), metal);
      add(handle([[15, 0.6], [16, 1.7], [30, 3], [60, 3.6], [100, 3.4], [124, 2.6], [125, 0.01]], 5.6), metal);
      return;
    }

    const long = tip === "lamp" ? 3 : 4.6;
    add(new CylinderGeometry(3.9, 3.5, 9.5, 28).translate(0, long + 4.7, 0), metal);
    add(new CylinderGeometry(3.2, 3.9, 0.9, 28).translate(0, long + 9.9, 0), metal);
    add(handle([[0, 0.01], [0.1, 2.7], [12, 2.5], [24, 2.9], [42, 4], [84, 4.9], [124, 4.4], [125, 0.01]], long + 5), metal);
    add(new TorusGeometry(4.35, 0.55, 12, 40).rotateY(Math.PI / 2).translate(46, long + 5 + 40 ** 1.6 * 0.022, 0), new MeshPhysicalMaterial({ color: "#3a4fe0", roughness: 0.3, clearcoat: 1 }));

    if (tip === "cup") {
      const rubber = new MeshPhysicalMaterial({ color: "#3a4fe0", roughness: 0.5, clearcoat: 0.6 });
      add(new CylinderGeometry(1.5, 2.9, 4.4, 24, 1, true).translate(0, 2.2, 0), rubber, this.spin).material.side = 2;
      add(new CylinderGeometry(0.35, 0.35, 3, 6).translate(1.4, 2.6, 0), rubber, this.spin);
    } else if (tip === "drill") {
      add(new CylinderGeometry(0.5, 0.5, 5, 10).translate(0, 3.4, 0), metal, this.spin);
      add(new CylinderGeometry(1.15, 0.75, 2, 6).translate(0, 1, 0), metal, this.spin);
    } else {
      add(new CapsuleGeometry(2.5, 2, 8, 24).translate(0, 1.6, 0), new MeshBasicMaterial({ color: "#7fa0ff" }));
    }
  }

  dispose() {
    for (const thing of this.things) thing.dispose();
    this.body.removeFromParent();
  }
}

/** Light that spills out of a tool's tip: a soft disc that always faces you. `power` goes from 0 to 1. */
export function createGlow(color: string): { mesh: Mesh; power: { value: number }; dispose: () => void } {
  const power = { value: 0 };
  const geo = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    uniforms: { uColor: { value: new Color(color) }, uPower: power },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      uniform vec3 uColor;
      uniform float uPower;
      void main() {
        float r = length(vAt);
        float core = exp(-r * r * 30.0);
        gl_FragColor = vec4(mix(uColor, vec3(0.93, 0.96, 1.0), core), min(1.0, pow(max(0.0, 1.0 - r), 1.8) * 0.72 + core * 0.35) * uPower);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geo, material);
  mesh.renderOrder = 20;
  return {
    mesh, power,
    dispose: () => {
      geo.dispose();
      material.dispose();
      mesh.removeFromParent();
    },
  };
}

/** A titanium implant: a tapered core with a thread that shows how it turns. Its top is at the origin, its tip at -y. */
export function implantPost(length: number, radius: number): BufferGeometry[] {
  const turns = 7;
  const points = Array.from({ length: turns * 14 + 1 }, (_, i) => {
    const k = i / (turns * 14);
    const a = k * turns * Math.PI * 2;
    const r = radius * MathUtils.lerp(1, 0.62, k ** 1.4);
    return new Vector3(Math.cos(a) * r, -1.6 - k * (length - 2.6), Math.sin(a) * r);
  });
  return [
    new CylinderGeometry(radius * 0.92, radius * 0.5, length, 24).translate(0, -length / 2, 0),
    new TubeGeometry(new CatmullRomCurve3(points), turns * 22, 0.42, 6),
    new CylinderGeometry(radius * 0.62, radius * 0.95, 4.6, 24).translate(0, 2.3, 0), // what the crown sits on
  ];
}
