export interface Glider {
  at: number;
  speed: number;
}

/** A critically damped spring: sets off gently, arrives gently, never overshoots. `pace` is roughly 4 / seconds taken. */
export function glide(g: Glider, to: number, pace: number, dt: number): void {
  const off = g.at - to;
  const pull = (g.speed + pace * off) * dt;
  const fade = Math.exp(-pace * dt);
  g.speed = (g.speed - pace * pull) * fade;
  g.at = to + (off + pull) * fade;
}

/** Close enough that nobody can see it move. */
export const settled = (g: Glider, to: number) => Math.abs(g.at - to) < 0.0015 && Math.abs(g.speed) < 0.004;
