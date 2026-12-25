import type { CSSProperties } from "react";
import { TOOTH } from "./tooth";
import "./score.css";

/** Ten little teeth in a gum, as many of them white as the score has points. `then` adds the ones that treatments would. */
export function Ten({ now, then = now }: { now: number; then?: number }) {
  const from = (score: number, i: number) => ({ clipPath: `inset(0 ${100 * (1 - Math.min(1, Math.max(0, score - i)))}% 0 0)` });
  return (
    <span className="ten" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <svg key={i} viewBox="1 2.5 22 22.5" style={{ "--i": i } as CSSProperties}>
          <path d={TOOTH} className="ten-empty" />
          <path d={TOOTH} className="ten-then" style={from(then, i)} />
          <path d={TOOTH} className="ten-now" style={from(now, i)} />
        </svg>
      ))}
    </span>
  );
}
