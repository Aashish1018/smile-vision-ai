import { useEffect, useRef } from "react";
import { isTall } from "@/lib/screen";
import type { Fix } from "./fixes";
import { letGo, setStage, useStage, type Act, type Column, type Note } from "./store";

/** What an act is about, where a page has more than one chart, map or treatment. */
export interface Subject {
  columns?: Column[];
  notes?: Note[];
  fix?: Fix | null;
}

/** While this part of the page is in the middle of the screen, the jaw does `act`. Keep `subject` the same object between renders. */
export function useAct<T extends Element>(act: Act, subject?: Subject, on = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!on) return;
    // On tall screens the stage covers the top of the page, so the middle of what's left is lower down.
    const io = new IntersectionObserver(
      (entries) => {
        // A quick scroll can bring "came in" and "went out" at once. Only the last one still holds.
        const now = useStage.getState();
        if (!entries.at(-1)!.isIntersecting || (now.act === act && !subject)) return;
        setStage({ act, hinted: null, ...subject });
        letGo();
      },
      { rootMargin: isTall() ? "-66% 0px -33% 0px" : "-50% 0px -49% 0px" },
    );
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [act, subject, on]);
  return ref;
}
