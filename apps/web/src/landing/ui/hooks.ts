import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { progressOf } from "../scroll";
import type { ChapterId } from "../store";

/** Runs a callback every frame while mounted. */
export function useTick(fn: (time: number, dt: number) => void) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    const tick = (time: number, dt: number) => latest.current(time, dt / 1000);
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);
}

/** How many of the marks (0..1 through the chapter) have been scrolled past. Re-renders only on a change. */
export function useStep(chapter: ChapterId, marks: number[]): number {
  const [step, setStep] = useState(0);
  useTick(() => {
    const p = progressOf(chapter);
    const next = marks.filter((m) => p >= m).length;
    if (next !== step) setStep(next);
  });
  return step;
}

/** True once the element has come into view. */
export function useSeen<T extends Element>(margin = "0px 0px -18% 0px") {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { rootMargin: margin });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [margin]);
  return [ref, seen] as const;
}
