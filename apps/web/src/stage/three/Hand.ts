import { MathUtils, Matrix4, Quaternion, Vector3, type Group, type Object3D } from "three";
import { section } from "@/jaw/anatomy";
import type { JawModel } from "@/jaw/three/JawModel";
import type { Side } from "../brushing";

/** A place on the teeth to hold something against, in the arch's own millimetres. */
export interface Contact {
  at: Vector3;
  /** Points straight away from the surface there. */
  away: Vector3;
  /** Roughly where the handle goes. */
  handle: Vector3;
}

/**
 * The spot `place` along a row of neighbouring teeth: 0 is the first tooth, 1.5 halfway between the second and
 * the third. `up` is how far up the crown, from the gum (0) to the biting edge (1).
 */
export function contactOn(model: JawModel, row: number[], place: number, side: Side, up = 0.5): Contact {
  const first = Math.min(row.length - 1, Math.max(0, Math.floor(place)));
  const pair = [row[first], row[Math.min(row.length - 1, first + 1)]].map((fdi) => {
    const { tooth, home, turn } = model.get(fdi)!;
    const at = new Vector3(0, tooth.crown, 0);
    const away = new Vector3(0, 1, 0);
    if (side !== "chewing") {
      const y = tooth.crown * up;
      const { b, shift } = section(tooth, y);
      const out = side === "outside" ? 1 : -1;
      at.set(0, y, shift + b * out);
      away.set(0, 0, out);
    }
    // Out of the mouth: towards the front along the arch, and clear of the other row.
    const handle = new Vector3(...tooth.along).multiplyScalar(-tooth.distal);
    if (side === "outside") handle.addScaledVector(new Vector3(0, 1, 0), 0.35);
    else handle.multiplyScalar(0.25).add(new Vector3(0, side === "inside" ? 0.75 : 0.12, 1));
    return { at: at.applyQuaternion(turn).add(home), away: away.applyQuaternion(turn), handle };
  });
  const k = MathUtils.clamp(place - first, 0, 1);
  const [a, b] = pair;
  return { at: a.at.lerp(b.at, k), away: a.away.lerp(b.away, k).normalize(), handle: a.handle.lerp(b.handle, k) };
}

/** An unseen hand. It takes a brush or a tool from spot to spot, over the teeth and never through them. */
export class Hand {
  private readonly at = new Vector3();
  private readonly turn = new Quaternion();
  private arch: Group | null = null;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly x = new Vector3();
  private readonly z = new Vector3();
  private readonly p = new Vector3();

  constructor(private readonly thing: Object3D) {}

  /**
   * Moves towards `to`. `back` is how far the hand holds back, in millimetres along the handle, and `wiggle`
   * how far it's off the spot right now, along and across the handle. The arch's matrices have to be up to date.
   */
  hold(arch: Group, to: Contact, dt: number, { back = 0, wiggle = [0, 0], jump = false } = {}) {
    if (this.arch !== arch) {
      if (!this.arch) jump = true;
      else {
        // The other row has its own idea of where things are: carry on from the same place.
        this.at.applyMatrix4(this.arch.matrixWorld).applyMatrix4(this.m.copy(arch.matrixWorld).invert());
        this.turn.premultiply(this.arch.getWorldQuaternion(this.q)).premultiply(arch.getWorldQuaternion(this.q).invert());
      }
      this.arch = arch;
    }
    const y = to.away;
    this.x.copy(to.handle).addScaledVector(y, -to.handle.dot(y)).normalize();
    this.z.crossVectors(this.x, y);
    this.q.setFromRotationMatrix(this.m.makeBasis(this.x, y, this.z));
    const far = this.at.distanceTo(to.at);
    const k = jump ? 1 : 1 - Math.exp(-dt * 9);
    this.at.lerp(to.at, k);
    this.turn.slerp(this.q, k);

    this.p.copy(this.at);
    this.p.y += Math.min(10, Math.max(0, far - 5)); // +y is where the biting edges are, in both arches
    this.p.addScaledVector(y, back * 0.3);
    this.p.add(this.x.set(back + wiggle[0], 0, wiggle[1]).applyQuaternion(this.turn));
    arch.matrixWorld.decompose(this.z, this.q, this.x);
    this.thing.position.copy(this.p.applyMatrix4(arch.matrixWorld));
    this.thing.quaternion.copy(this.q).multiply(this.turn);
    this.thing.scale.copy(this.x);
  }
}
