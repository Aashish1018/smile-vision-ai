import { play } from "@/jaw/sound";
import { Brush } from "@/jaw/three/brush";
import type { JawModel } from "@/jaw/three/JawModel";
import { plaqueLeft, spotAt, type Spot } from "../brushing";
import { contactOn, Hand } from "./Hand";

/** Two minutes of brushing, on the jaw. */
export class Brushing {
  readonly brush = new Brush();
  private readonly hand = new Hand(this.brush.body);
  /** 0 away, 1 at the teeth. */
  private here = 0;
  private plaque = 0;
  private done = 0;
  private quarter = 0;
  private strokes = 0;

  constructor(private readonly model: JawModel) {}

  /** Step one: how much plaque there is. `done` is null until the two minutes start. Returns where the brush goes, once they have. */
  plan(on: boolean, done: number | null, dt: number, time: number, calm: boolean): Spot | null {
    const brushing = on && done !== null && done < 1;
    if (on && done === 1 && this.done > 0 && this.done < 1) {
      this.model.poke(11, time, 1.2);
      this.model.poke(41, time, 1.2);
    }
    const wanted = !on ? 0 : done === null ? 0.9 : brushing ? 1 : 0;
    const k = calm ? 1 : 1 - Math.exp(-dt * 4);
    this.here += (wanted - this.here) * k;
    this.plaque += ((on ? 0.85 : 0) - this.plaque) * k;
    if (on) this.done = done ?? 0;
    return brushing ? spotAt(done) : null;
  }

  readonly dirt = (fdi: number) => this.plaque * plaqueLeft(fdi, this.done);

  /** Step two, once the jaw is where it should be: moves the brush. Returns whether it's still on the stage. */
  move(on: boolean, spot: Spot | null, dt: number, time: number, calm: boolean): boolean {
    const { group } = this.brush;
    const shown = this.here > 0.02;
    const appeared = shown && !group.visible;
    group.visible = shown;
    if (!shown) return on && this.plaque > 0.01;

    const { quarter, side, tooth } = spot ?? spotAt(on ? 0 : this.done);
    const row = [1, 2, 3, 4, 5, 6, 7].map((n) => (quarter + 1) * 10 + n);
    const beat = time * 17;
    const busy = spot !== null && !calm;
    const wiggle: [number, number] = !busy ? [0, 0] : side === "chewing" ? [Math.sin(beat) * 2.6, 0] : [Math.cos(beat) * 1.2, Math.sin(beat) * 1.2];
    const bob = spot || calm ? 0 : Math.sin(time * 1.6) * 1.6;
    this.hand.hold(this.model.archOf(quarter < 2 ? "upper" : "lower"), contactOn(this.model, row, tooth - 1, side, 0.42), dt, {
      back: (1 - this.here) ** 1.4 * 190 + bob, wiggle, jump: appeared || calm,
    });
    this.brush.update(calm ? 10 : dt, busy && this.here > 0.96);

    if (busy && Math.floor(beat / Math.PI) !== this.strokes) {
      this.strokes = Math.floor(beat / Math.PI);
      play.scrub();
    }
    // A quarter is done: its teeth hop, one after another.
    if (spot && quarter !== this.quarter) {
      this.model.poke((this.quarter + 1) * 10 + 4, time, 0.8);
      play.shine();
    }
    this.quarter = spot ? quarter : 0;
    return true;
  }

  dispose() {
    this.brush.dispose();
  }
}
