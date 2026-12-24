import { Fragment, useMemo, useRef, type ElementType } from "react";
import { reducedMotion } from "../scroll";
import { live } from "../store";
import { useSeen, useTick } from "./hooks";

/**
 * A headline whose letters are gummy: near the cursor they swell and round off, using the weight and
 * roundness axes of the variable font. Screen readers get the plain sentence.
 */
export function Gummy({ as: Tag = "h2", lines, className = "" }: { as?: ElementType; lines: string[]; className?: string }) {
  const [ref, seen] = useSeen<HTMLElement>("0px 0px -8% 0px");
  const boxes = useRef<{ el: HTMLElement; x: number; y: number; k: number }[]>([]);
  const calm = useMemo(reducedMotion, []);
  const frame = useRef(0);

  useTick(() => {
    if (calm || !seen) return;
    const root = ref.current;
    if (!root) return;
    // Letter positions only change with layout and scroll, so reading them every few frames is plenty.
    if (frame.current++ % 6 === 0) {
      const old = boxes.current;
      const near = root.getBoundingClientRect();
      if (near.bottom < -80 || near.top > live.vh + 80) return;
      boxes.current = Array.from(root.querySelectorAll<HTMLElement>(".l-char"), (el, i) => {
        const r = el.getBoundingClientRect();
        return { el, x: r.left + r.width / 2, y: r.top + r.height / 2, k: old[i]?.k ?? 0 };
      });
    }
    const mx = ((live.px + 1) / 2) * live.vw;
    const my = ((1 - live.py) / 2) * live.vh;
    const reach = Math.max(110, live.vw * 0.12);
    for (const b of boxes.current) {
      const d = live.pointer ? Math.hypot(b.x - mx, (b.y - my) * 0.9) / reach : 9;
      const target = Math.max(0, 1 - d) ** 0.8;
      if (Math.abs(target - b.k) < 0.002 && target === 0) continue;
      b.k += (target - b.k) * 0.16;
      b.el.style.fontVariationSettings = `"ROND" ${Math.round(b.k * 100)}`;
      b.el.style.fontWeight = String(Math.round(780 + b.k * 200));
      b.el.style.transform = `translateY(${(-b.k * 0.05).toFixed(3)}em)`;
    }
  });

  let i = 0;
  return (
    <Tag ref={ref} className={`l-gummy ${className}`} data-seen={seen || undefined} aria-label={lines.join(" ")}>
      {lines.map((line) => (
        <span key={line} className="l-line" aria-hidden="true">
          {line.split(" ").map((word, w) => (
            <Fragment key={w}>
              {w > 0 && " "}
              <span className="l-word">
                {Array.from(word).map((ch, c) => (
                  <span key={c} className="l-rise" style={{ transitionDelay: `${i++ * 22}ms` }}>
                    <span className="l-char">{ch}</span>
                  </span>
                ))}
              </span>
            </Fragment>
          ))}
        </span>
      ))}
    </Tag>
  );
}
