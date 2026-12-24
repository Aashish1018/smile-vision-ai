import { useEffect, useRef } from "react";
import { letGo, setStage, useStage, type Act } from "./store";

/** While this part of the page is in the middle of the screen, the jaw does `act`. */
export function useAct<T extends Element>(act: Act) {
  const ref = useRef<T>(null);
  useEffect(() => {
    // On tall screens the stage covers the top of the page, so the middle of what's left is lower down.
    const tall = window.matchMedia("(max-aspect-ratio: 9/10)").matches;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || useStage.getState().act === act) return;
        setStage({ act, hinted: null });
        letGo();
      },
      { rootMargin: tall ? "-66% 0px -33% 0px" : "-50% 0px -49% 0px" },
    );
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [act]);
  return ref;
}
