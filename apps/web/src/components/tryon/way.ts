import { useEffect, useRef, type RefObject } from "react";
import { reducedMotion } from "@/lib/motion";
import { isTall } from "@/lib/screen";

/** How far the page is on the way from today, 0, to all of it, 3. It changes with every frame, so React isn't asked. */
export interface Way {
  at: number;
  /** Called when it changes. Whoever draws the photo fills this in. */
  moved: () => void;
  /** Goes this far right away. The page scrolls after it. */
  go: (at: number) => void;
}

/** Around the middle of each part its look stays still, for this share of the way to the next. */
const REST = 0.3;

/** The height at which people read: the middle of what the stage leaves free. */
const eye = () => {
  const covered = isTall() ? (document.querySelector(".stage")?.getBoundingClientRect().bottom ?? 0) : 0;
  return (covered + window.innerHeight) / 2;
};

/** The look that a picture shows this far along. As soon as anything in it has changed, it isn't today any more. */
export const lookOf = (at: number) => (at > 0 ? Math.max(1, Math.round(at)) : 0);

/** Which look belongs to a height on the page, if the parts have their middles at these heights. */
export function wayAt(middles: number[], height: number): number {
  const next = middles.findIndex((m) => m > height);
  if (next === 0) return 0;
  if (next < 0) return middles.length - 1;
  const t = (height - middles[next - 1]) / (middles[next] - middles[next - 1]);
  return next - 1 + Math.min(1, Math.max(0, (t - REST) / (1 - 2 * REST)));
}

/** The other way round: at which height the page is this far. */
export function heightAt(middles: number[], at: number): number {
  const i = Math.min(middles.length - 2, Math.floor(at));
  const t = at === i ? 0 : at === i + 1 ? 1 : REST + (at - i) * (1 - 2 * REST);
  return middles[i] + (middles[i + 1] - middles[i]) * t;
}

/** Scrolling through the parts of a page that carry `data-look` leads through the looks. */
export function useWay(page: RefObject<HTMLElement | null>): Way {
  const way = useRef<Way>({ at: 0, moved: () => {}, go: () => {} }).current;
  useEffect(() => {
    const middles = () =>
      Array.from(page.current!.querySelectorAll("[data-look]"), (el) => {
        const { top, height } = el.getBoundingClientRect();
        return top + height / 2;
      });
    const show = (at: number) => {
      if (at === way.at) return;
      way.at = at;
      way.moved();
    };
    let frame = 0;
    let following = 0;
    const look = () => {
      frame = 0;
      if (!following) show(wayAt(middles(), eye()));
    };
    const scrolled = () => {
      frame ||= requestAnimationFrame(look);
    };
    const follow = () => {
      const left = heightAt(middles(), way.at) - eye();
      const near = Math.abs(left) < 4 || reducedMotion();
      const before = window.scrollY;
      window.scrollBy({ top: near ? left : left * 0.22, behavior: "instant" });
      // It's there, or the page has no more room to scroll.
      following = near || window.scrollY === before ? 0 : requestAnimationFrame(follow);
    };
    way.go = (at) => {
      show(at);
      following ||= requestAnimationFrame(follow);
    };
    look();
    window.addEventListener("scroll", scrolled, { passive: true });
    window.addEventListener("resize", scrolled);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(following);
      window.removeEventListener("scroll", scrolled);
      window.removeEventListener("resize", scrolled);
    };
  }, [page, way]);
  return way;
}
