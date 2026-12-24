import { Fragment, useEffect, type ElementType } from "react";
import { useSeen } from "@/hooks/useSeen";
import { reducedMotion } from "@/lib/motion";
import "./gummy.css";

/**
 * A headline whose letters are gummy: near the cursor they swell and round off, using the weight and
 * roundness axes of the variable font. Screen readers get the plain sentence.
 */
export function Gummy({ as: Tag = "h2", lines, className = "" }: { as?: ElementType; lines: string[]; className?: string }) {
  const [ref, seen] = useSeen<HTMLElement>("0px 0px -8% 0px");
  const text = lines.join(" ");

  useEffect(() => {
    if (seen && !reducedMotion()) return swell(ref.current!);
  }, [seen, ref, text]);

  let i = 0;
  return (
    <Tag ref={ref} className={`gummy ${className}`} data-seen={seen || undefined} aria-label={text}>
      {lines.map((line) => (
        <span key={line} className="gummy-line" aria-hidden="true">
          {line.split(" ").map((word, w) => (
            <Fragment key={w}>
              {w > 0 && " "}
              <span className="gummy-word">
                {Array.from(word).map((ch, c) => (
                  <span key={c} className="gummy-rise" style={{ transitionDelay: `${i++ * 22}ms` }}>
                    <span className="gummy-char">{ch}</span>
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

/** Presses the letters under the pointer like gum. Draws only while something moves. Returns the clean-up. */
function swell(root: HTMLElement): () => void {
  const letters = Array.from(root.querySelectorAll<HTMLElement>(".gummy-char"), (el) => ({ el, x: 0, y: 0, k: 0 }));
  const at = { x: 0, y: 0, on: false };
  let frame = 0;
  let count = 0;

  const draw = () => {
    // Letter positions only change with layout and scroll, so reading them every few frames is plenty.
    if (count++ % 6 === 0)
      for (const l of letters) {
        const r = l.el.getBoundingClientRect();
        l.x = r.left + r.width / 2;
        l.y = r.top + r.height / 2;
      }
    const reach = Math.max(110, window.innerWidth * 0.12);
    let moving = false;
    for (const l of letters) {
      const d = at.on ? Math.hypot(l.x - at.x, (l.y - at.y) * 0.9) / reach : 9;
      const target = Math.max(0, 1 - d) ** 0.8;
      if (Math.abs(target - l.k) < 0.002 && target === 0) continue;
      moving = true;
      l.k += (target - l.k) * 0.16;
      l.el.style.fontVariationSettings = `"ROND" ${Math.round(l.k * 100)}`;
      l.el.style.fontWeight = String(Math.round(780 + l.k * 200));
      l.el.style.transform = `translateY(${(-l.k * 0.05).toFixed(3)}em)`;
    }
    frame = moving ? requestAnimationFrame(draw) : 0;
  };
  const wake = () => {
    if (frame) return;
    count = 0;
    frame = requestAnimationFrame(draw);
  };
  const move = (e: PointerEvent) => {
    Object.assign(at, { x: e.clientX, y: e.clientY, on: true });
    wake();
  };
  // A finger that lifts is gone; a mouse that lets go is still there.
  const lift = (e: PointerEvent) => {
    if (e.pointerType === "touch") at.on = false;
  };
  const leave = () => {
    at.on = false;
  };

  const passive = { passive: true };
  window.addEventListener("pointermove", move, passive);
  window.addEventListener("pointerup", lift, passive);
  window.addEventListener("pointercancel", lift, passive);
  window.addEventListener("scroll", wake, passive);
  document.documentElement.addEventListener("pointerleave", leave);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", lift);
    window.removeEventListener("pointercancel", lift);
    window.removeEventListener("scroll", wake);
    document.documentElement.removeEventListener("pointerleave", leave);
  };
}
