import { Arch, type Jaw } from "@/jaw/anatomy";

/** Where the upper front teeth meet in a photo, and how many pixels a millimetre is there. */
export interface Place {
  x: number;
  y: number;
  scale: number;
}

const ARCH: Record<Jaw, Arch> = { upper: new Arch("upper"), lower: new Arch("lower") };
/** The arch runs through the middle of the teeth. What a photo shows is their fronts, this many millimetres further out. */
const OUT = 3.6;
const FRONT = ARCH.upper.curve.front + OUT;
/** How far away the phone is, in millimetres. It only decides how much smaller the back teeth look. */
const AWAY = 400;
const STEP = 0.25;
const REACH = 34;
const COUNT = (2 * REACH) / STEP + 1;

/**
 * One row of teeth, laid over a photo. It turns spots on the photo into millimetres on the teeth and back: `along` the arch
 * from the middle (negative is the patient's right, which is the photo's left), and `up` from where the rows meet.
 */
export class Row {
  /** Where each quarter of a millimetre along the arch is on the photo, and how far one millimetre up moves it. */
  private readonly x = new Float32Array(COUNT);
  private readonly y = new Float32Array(COUNT);
  private readonly dx = new Float32Array(COUNT);
  private readonly dy = new Float32Array(COUNT);
  /** The part of the arch that faces the camera, as indices. */
  private first = 0;
  private last = COUNT - 1;

  /** `turn` is how the head is turned: a rotation as nine numbers, row by row, with x to the right, y up and z to the viewer. */
  constructor(readonly jaw: Jaw, turn: readonly number[], place: Place) {
    for (let i = 0; i < COUNT; i++) {
      const at = ARCH[jaw].at(i * STEP - REACH);
      const [ax, az] = [at.x - at.tz * OUT, at.z + at.tx * OUT - FRONT];
      const [px, py] = this.project(turn, place, ax, 0, az);
      const [qx, qy] = this.project(turn, place, ax, 1, az);
      [this.x[i], this.y[i], this.dx[i], this.dy[i]] = [px, py, qx - px, qy - py];
    }
    // Towards the back the arch turns away from the camera, until it's only seen from the side.
    const flat = 0.15 * STEP * place.scale;
    this.first = this.last = (COUNT - 1) / 2;
    while (this.first > 0 && this.x[this.first] - this.x[this.first - 1] > flat) this.first--;
    while (this.last < COUNT - 1 && this.x[this.last + 1] - this.x[this.last] > flat) this.last++;
  }

  private project(m: readonly number[], { x, y, scale }: Place, ax: number, ay: number, az: number): [number, number] {
    const closer = (scale * AWAY) / (AWAY - (m[6] * ax + m[7] * ay + m[8] * az));
    return [x + (m[0] * ax + m[1] * ay + m[2] * az) * closer, y - (m[3] * ax + m[4] * ay + m[5] * az) * closer];
  }

  get from() {
    return this.first * STEP - REACH;
  }
  get to() {
    return this.last * STEP - REACH;
  }

  toPhoto(along: number, up: number): [x: number, y: number] {
    const at = Math.min(COUNT - 1.001, Math.max(0, (along + REACH) / STEP));
    const i = Math.floor(at);
    const k = at - i;
    const mix = (v: Float32Array) => v[i] + (v[i + 1] - v[i]) * k;
    return [mix(this.x) + up * mix(this.dx), mix(this.y) + up * mix(this.dy)];
  }

  /** Beyond the part that faces the camera it answers with that part's end. */
  toTeeth(px: number, py: number): [along: number, up: number] {
    let up = 0;
    let at = 0;
    for (let round = 0; round < 3; round++) {
      let [lo, hi] = [this.first, this.last];
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (this.x[mid] + up * this.dx[mid] <= px) lo = mid;
        else hi = mid;
      }
      const [a, b] = [this.x[lo] + up * this.dx[lo], this.x[hi] + up * this.dx[hi]];
      const k = Math.min(1, Math.max(0, (px - a) / (b - a)));
      at = lo + k;
      const y = this.y[lo] + (this.y[hi] - this.y[lo]) * k;
      up = (py - y) / (this.dy[lo] + (this.dy[hi] - this.dy[lo]) * k);
    }
    return [at * STEP - REACH, up];
  }
}
