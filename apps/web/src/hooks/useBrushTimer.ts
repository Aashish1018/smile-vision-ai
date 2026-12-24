import { useEffect, useState } from "react";
import { play } from "@/jaw/sound";

const LONG = 120;

/** Two minutes, half a minute a corner: long enough to brush by. `left` is null until it's started. */
export function useBrushTimer() {
  const [left, setLeft] = useState<number | null>(null);
  const [end, setEnd] = useState<number | null>(null);
  useEffect(() => {
    if (end === null) return;
    const id = window.setInterval(() => {
      const now = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(now);
      if (now > 0) return;
      setEnd(null);
      play.fanfare();
    }, 250);
    return () => window.clearInterval(id);
  }, [end]);
  return {
    left,
    /** 0 to 1 through the two minutes, or undefined when it isn't running. */
    done: left === null ? undefined : 1 - left / LONG,
    start: () => {
      setLeft(LONG);
      setEnd(Date.now() + LONG * 1000);
    },
    stop: () => {
      setLeft(null);
      setEnd(null);
    },
  };
}
