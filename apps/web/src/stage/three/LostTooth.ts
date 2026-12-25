import { MathUtils, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from "three";
import { play } from "@/jaw/sound";
import type { JawModel, LiveTooth } from "@/jaw/three/JawModel";
import { LOST } from "../store";

/** Seconds it wobbles before it drops, and then takes to come to rest. */
const LOOSE = 0.75;
const DROP = 1.5;
const RETURN = 0.62;
/** How it lies there: on its side, biting edge to the left. */
const LYING = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.15);
const FORWARD = new Vector3(0, 0, 1);

function bounce(k: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (k < 1 / d) return n * k * k;
  if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
  if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
  return n * (k -= 2.625 / d) * k + 0.984375;
}

/** A front tooth that falls out, lies there, and jumps back in once it's put back. */
export class LostTooth {
  /** What it casts on a floor that isn't there. Belongs in the scene, next to the jaw. */
  readonly shadow = new Mesh(
    new PlaneGeometry(27, 5), // in the jaw's millimetres
    new ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, uniforms: { uPower: { value: 0 } },
      vertexShader: "varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vAt; uniform float uPower; void main() { gl_FragColor = vec4(0.09, 0.008, 0.014, uPower * pow(max(0.0, 1.0 - length(vAt)), 1.6)); }",
    }),
  );
  private readonly tooth: LiveTooth;
  private state: "in" | "out" | "back" = "in";
  private t = 0;
  private readonly at = new Vector3();
  private readonly turn = new Quaternion();
  private readonly from = new Vector3();
  private readonly fromTurn = new Quaternion();
  private readonly home = new Vector3();
  private readonly homeTurn = new Quaternion();
  private readonly arch = new Quaternion();

  constructor(private readonly model: JawModel) {
    this.tooth = model.get(LOST)!;
    this.shadow.visible = false;
  }

  /** Call after the jaw itself has been placed. `floor` is where it comes to lie, in the scene. Tells whether anything moves. */
  update(out: boolean, floor: Vector3, dt: number, time: number, calm: boolean): boolean {
    if (out && this.state === "in") this.go("out", calm ? LOOSE + DROP : 0);
    if (!out && this.state === "out") {
      this.from.copy(this.at);
      this.fromTurn.copy(this.turn);
      this.go("back", calm ? RETURN : 0);
    }
    const { mesh } = this.tooth;
    const { shadow } = this;
    shadow.visible = this.state !== "in";
    if (this.state === "in") return false;
    const parent = mesh.parent!;
    const mm = parent.getWorldScale(shadow.scale).x; // the whole act shrinks with the jaw
    parent.getWorldQuaternion(this.arch);
    this.home.copy(mesh.position).applyMatrix4(parent.matrixWorld);
    this.homeTurn.copy(this.arch).multiply(mesh.quaternion);
    if (!calm) this.t += dt;

    if (this.state === "back") {
      const k = MathUtils.smootherstep(this.t, 0, RETURN);
      if (k === 1) {
        this.go("in");
        this.model.poke(LOST, time, 1.3);
        this.model.chomp();
        play.pop();
        return true;
      }
      this.at.lerpVectors(this.from, this.home, k);
      this.at.y += Math.sin(k * Math.PI) * 8 * mm;
      this.turn.slerpQuaternions(this.fromTurn, this.homeTurn, k);
    } else {
      const loose = Math.min(1, this.t / LOOSE);
      const k = MathUtils.clamp((this.t - LOOSE) / DROP, 0, 1);
      const slide = 1 - (1 - k) ** 2;
      this.at.lerpVectors(this.home, floor, slide);
      this.at.y = MathUtils.lerp(this.home.y, floor.y, bounce(k));
      this.turn.copy(this.homeTurn).slerp(LYING, MathUtils.smoothstep(k, 0, 0.35));
      const wobble = k === 0 ? Math.sin(this.t * 34) * 0.16 * loose : -(1 - slide) * Math.PI * 2;
      // Every few seconds it hops, so you notice it. It also hops when you point at it.
      const idle = Math.max(0, this.t - LOOSE - DROP - 1.2) % 3.4;
      const hop = k < 1 || calm ? 0 : Math.max(0, Math.sin(Math.min(1, idle / 0.42) * Math.PI));
      this.at.y += (hop * 3.6 + this.tooth.glow * 1.4) * mm;
      this.turn.premultiply(this.spin.setFromAxisAngle(FORWARD, wobble + hop * 0.35));
      if (k > 0 && this.t - dt <= LOOSE) play.pop();
    }
    // The higher the tooth, the fainter its shadow.
    const height = Math.max(0, this.at.y - floor.y) / mm;
    shadow.position.set(this.at.x, floor.y - 4.4 * mm, this.at.z - 3 * mm);
    shadow.material.uniforms.uPower.value = 0.62 * Math.exp(-height * 0.14);
    shadow.scale.setScalar(mm * (1 + height * 0.03));

    mesh.position.copy(this.at);
    parent.worldToLocal(mesh.position);
    mesh.quaternion.copy(this.arch).invert().multiply(this.turn);
    mesh.updateMatrixWorld(true);
    return this.t < LOOSE + DROP + 0.2 || this.state === "back" || !calm;
  }

  dispose() {
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
  }

  private readonly spin = new Quaternion();
  private go(state: "in" | "out" | "back", t = 0) {
    this.state = state;
    this.t = t;
  }
}
