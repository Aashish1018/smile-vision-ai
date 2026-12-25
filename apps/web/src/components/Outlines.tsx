import type { Measured } from "@/lib/api";
import "./outlines.css";

/** The teeth that were found in a photo, drawn over it. The photo fills its box with `object-fit: contain`, and so does this. */
export function Outlines({ teeth, ratio, lit = [] }: { teeth: Measured["teeth"]; ratio: number; lit?: number[] }) {
  return (
    <svg viewBox={`0 0 ${100 * ratio} 100`} className="outlines" aria-hidden="true">
      {teeth.map(({ fdi, line }, i) => (
        <polygon
          key={i}
          points={line.map(([x, y]) => `${x * 100 * ratio},${y * 100}`).join(" ")}
          data-lit={(fdi !== null && lit.includes(fdi)) || undefined}
          style={{ animationDelay: `${i * 45}ms` }}
        />
      ))}
    </svg>
  );
}
