import { useEffect, useRef } from "react";
import gsap from "gsap";
import Lenis from "lenis";
import { CHAPTERS, live, useLanding, type ChapterId } from "./store";

interface Range {
  top: number;
  height: number;
}
const elements = new Map<ChapterId, HTMLElement>();
const ranges = new Map<ChapterId, Range>();
let fades: { el: HTMLElement; end: number; shown: number }[] = [];
let slides: { pin: HTMLElement; id: ChapterId; over: number; parts: number }[] = [];
let lenis: Lenis | null = null;

/** Free space for the jaw on tall screens, where it sits above the words: pixels from the top of its pinned screen. */
export const rooms = new Map<ChapterId, { top: number; height: number }>();
const roomElements = new Map<ChapterId, HTMLElement>();

/** Registers an element whose place on screen the jaw should fill. Returns the clean-up. */
export function keepRoom(id: ChapterId, el: HTMLElement): () => void {
  roomElements.set(id, el);
  const resized = new ResizeObserver(measure);
  resized.observe(el);
  return () => {
    resized.disconnect();
    roomElements.delete(id);
    rooms.delete(id);
  };
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Ref for a chapter's <section>, so the scene knows where on the page it is. */
export function useChapter(id: ChapterId) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current!;
    elements.set(id, el);
    measure();
    return () => {
      elements.delete(id);
      ranges.delete(id);
    };
  }, [id]);
  return ref;
}

function measure() {
  live.vh = window.innerHeight;
  live.vw = window.innerWidth;
  // On phones the canvas is as tall as the screen gets, so it doesn't jump when the browser's bars slide away.
  live.canvas = document.querySelector(".l-canvas")?.clientHeight || live.vh;
  for (const [id, el] of elements) {
    const box = el.getBoundingClientRect();
    ranges.set(id, { top: box.top + window.scrollY, height: box.height });
  }
  // A pinned block leaves when its section runs out; any other block when its last line is on screen.
  fades = Array.from(document.querySelectorAll<HTMLElement>("[data-fade]"), (el) => {
    const box = (el.dataset.fade === "pin" ? el.parentElement! : el).getBoundingClientRect();
    return { el, end: box.bottom + window.scrollY - live.vh, shown: Number(el.style.opacity || 1) };
  });
  for (const [id, el] of roomElements) {
    const box = el.getBoundingClientRect();
    if (box.height > 0) rooms.set(id, { top: box.top - el.closest(".l-pin, .l-hero")!.getBoundingClientRect().top, height: box.height });
    else rooms.delete(id);
  }
  slides = Array.from(document.querySelectorAll<HTMLElement>("[data-slide]"), (pin) => {
    const over = pin.scrollHeight - pin.clientHeight;
    return { pin, id: pin.parentElement!.id as ChapterId, over: over > 4 ? over : 0, parts: Number(pin.dataset.slide) || 1 };
  });
}

/** On very short screens a pinned block can be taller than the screen. Then scrolling moves it past, so all of it can be read. */
function slide() {
  for (const s of slides) {
    if (s.over === 0 && s.pin.scrollTop === 0) continue;
    const p = progressOf(s.id) * s.parts;
    const within = p >= s.parts ? 1 : p % 1;
    s.pin.scrollTop = s.over * Math.min(1, Math.max(0, (within - 0.25) / 0.5));
  }
}

/** Lets text go before it slides under the menu, so the two never overlap. */
function fade() {
  for (const f of fades) {
    const shown = 1 - Math.min(1, Math.max(0, (live.scroll - f.end) / (live.vh * 0.2)));
    if (shown === f.shown) continue;
    f.shown = shown;
    f.el.style.opacity = shown === 1 ? "" : shown.toFixed(3);
  }
}

/** Phones and upright tablets. The same limit as in landing.css. */
export const isTall = () => live.vw / live.vh <= 0.9;

/** Page position of a point in a chapter: 0..1 while it's pinned, below 0 or above 1 in screens before or after. */
export function positionOf(id: ChapterId, at: number): number {
  const r = ranges.get(id);
  if (!r) return Infinity;
  const pinned = Math.max(0, r.height - live.vh);
  if (at < 0) return r.top + at * live.vh;
  if (at > 1) return r.top + pinned + (at - 1) * live.vh;
  return r.top + at * pinned;
}

/** 0..1 progress through a chapter's pinned stretch. */
export function progressOf(id: ChapterId): number {
  const r = ranges.get(id);
  if (!r) return 0;
  return Math.min(1, Math.max(0, (live.scroll - r.top) / Math.max(1, r.height - live.vh)));
}

/** Keeps the page still while something lies on top of it. */
export function holdPage(on: boolean) {
  document.documentElement.style.overflow = on ? "clip" : "";
  if (on) lenis?.stop();
  else lenis?.start();
}

/** Scrolls to a chapter (optionally part of the way through it). Used by every link in the menu. */
export function goTo(id: ChapterId, at = 0) {
  measure();
  const y = Math.round(id === "top" ? 0 : positionOf(id, at));
  if (lenis) lenis.scrollTo(y, { duration: 1.6, easing: (t) => 1 - (1 - t) ** 4, force: true });
  else window.scrollTo({ top: y });
}

function currentChapter(): ChapterId {
  let best: ChapterId = "top";
  for (const id of CHAPTERS) {
    const r = ranges.get(id);
    if (r && live.scroll + live.vh * 0.45 >= r.top) best = id;
  }
  return best;
}

/** Runs smooth scrolling and keeps `live` in step with the page. Mount once. */
export function useScrollEngine() {
  useEffect(() => {
    const calm = reducedMotion();
    if (!calm) lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 0.95, anchors: false });
    let last = window.scrollY;
    const tick = (time: number) => {
      lenis?.raf(time * 1000);
      live.scroll = window.scrollY;
      live.velocity += ((live.scroll - last) / Math.max(1, live.vh) - live.velocity) * 0.2;
      last = live.scroll;
      fade();
      slide();
      const chapter = currentChapter();
      if (chapter !== useLanding.getState().chapter) useLanding.getState().set({ chapter });
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    measure();

    // Links such as /#safety land on their chapter once it has a size.
    const target = window.location.hash.slice(1) as ChapterId;
    if (CHAPTERS.includes(target)) requestAnimationFrame(() => goTo(target));

    // Tab can reach something its section hasn't scrolled into view yet, like the footer behind the open mouth.
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      const id = el.closest<HTMLElement>(".l-hero, .l-chapter")?.id as ChapterId | undefined;
      if (!id || !el.matches(":focus-visible")) return;
      const at = el.closest<HTMLElement>("[data-at]")?.dataset.at;
      const here = progressOf(id);
      const want = at === undefined ? here : Number(at);
      const pinned = live.scroll >= positionOf(id, 0) - 2 && live.scroll <= positionOf(id, 1) + 2;
      if (pinned && Math.abs(here - want) < 0.15) return;
      // The browser jumps to the element right after this. Lenis overrules it at once; without Lenis, wait for the jump.
      if (lenis) goTo(id, want);
      else requestAnimationFrame(() => goTo(id, want));
    };
    document.addEventListener("focusin", onFocus);

    return () => {
      gsap.ticker.remove(tick);
      observer.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("focusin", onFocus);
      lenis?.destroy();
      lenis = null;
    };
  }, []);
}

/** Tracks the pointer for the scene, and whether it's over something clickable. */
export function usePointer() {
  useEffect(() => {
    const move = (e: PointerEvent) => {
      live.px = (e.clientX / window.innerWidth) * 2 - 1;
      live.py = -(e.clientY / window.innerHeight) * 2 + 1;
      live.pointer = true;
      live.overUi = e.target instanceof Element && e.target.closest("a,button,input,select,label,[data-ui]") !== null;
    };
    const leave = () => {
      live.pointer = false;
    };
    // A finger that lifts is gone; a mouse that lets go is still there.
    const lift = (e: PointerEvent) => {
      if (e.pointerType === "touch") live.pointer = false;
    };
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", lift);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", lift);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);
}
