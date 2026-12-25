import { useEffect, useRef } from "react";
import type { Vector3 } from "three";
import { anchors, type Anchor } from "@/jaw/anchors";
import { numberOf } from "@/jaw/teeth";
import { shown as pose } from "../director";
import { isTall } from "../scroll";
import { jaw } from "../stage/shared";
import { useLanding } from "../store";
import { useTick } from "./hooks";

const ALL = [1, 2, 3, 4].flatMap((q) => [1, 2, 3, 4, 5, 6, 7].map((n) => q * 10 + n));

/** Every tooth's number, 1 to 32, floating beside it in the patient's view. */
export function ToothNumbers() {
  const on = useLanding((s) => s.chapter === "views" && s.view === "patient");
  const box = useRef<HTMLDivElement>(null);
  const labels = useRef(ALL.map(() => ({ x: 0, y: 0, facing: 0, shown: false })));

  useEffect(() => {
    if (!on) return;
    let inner: Vector3 | undefined;
    const added = ALL.map((fdi, i): Anchor => {
      const el = box.current!.children[i] as HTMLElement;
      const label = labels.current[i];
      const anchor: Anchor = {
        at: (v) => {
          if (!jaw.model) return;
          jaw.model.spot(fdi, 0.5, 0, (inner ??= v.clone()));
          jaw.model.spot(fdi, 0.5, 10, v);
          label.facing = v.z - inner.z;
        },
        move: (x, y) => {
          Object.assign(label, { x, y });
          el.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
        },
      };
      anchors.add(anchor);
      return anchor;
    });
    return () => added.forEach((a) => anchors.delete(a));
  }, [on]);

  // Teeth that face you go first; a number that would sit on top of one of theirs waits its turn.
  useTick(() => {
    if (!on) return;
    const placed: { x: number; y: number }[] = [];
    const legible = !isTall() || pose.s > 0.5;
    const order = labels.current.map((l, i) => ({ l, i })).sort((a, b) => b.l.facing - a.l.facing);
    for (const { l, i } of order) {
      const room = l.shown ? 25 : 31; // so a number on the edge doesn't flicker
      const free = legible && l.facing > 0.12 && placed.every((p) => Math.hypot(p.x - l.x, (p.y - l.y) * 1.3) > room);
      if (free) placed.push(l);
      if (free === l.shown) continue;
      l.shown = free;
      (box.current!.children[i] as HTMLElement).style.opacity = free ? "1" : "0";
    }
  });

  return (
    <div ref={box} className="l-numbers" data-on={on || undefined} aria-hidden="true">
      {ALL.map((n) => (
        <span key={n} style={{ opacity: 0 }}>
          {numberOf(n)}
        </span>
      ))}
    </div>
  );
}
