import { useEffect, useState } from "react";
import { play } from "@/jaw/sound";

/** Two minutes, in seconds. */
export const BRUSHING = 120;

/** Phones dim after half a minute, which is a quarter of a brushing. Not every browser can be asked not to. */
function keepAwake(): () => void {
  let lock: Promise<WakeLockSentinel | void> | undefined;
  // It's lost whenever the page is hidden, so it's asked for again when you come back.
  const ask = () => {
    if (document.visibilityState === "visible") lock = navigator.wakeLock?.request("screen").catch(() => {});
  };
  ask();
  document.addEventListener("visibilitychange", ask);
  return () => {
    document.removeEventListener("visibilitychange", ask);
    void lock?.then((held) => held?.release());
  };
}

/** Two minutes, half a minute a corner: long enough to brush by. `left` is null until it's started. */
export function useBrushTimer() {
  const [left, setLeft] = useState<number | null>(null);
  /** When the two minutes are over, as a timestamp. */
  const [end, setEnd] = useState<number | null>(null);
  useEffect(() => {
    if (end === null) return;
    const sleep = keepAwake();
    const id = window.setInterval(() => {
      const now = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(now);
      if (now > 0) return;
      window.clearInterval(id);
      sleep();
      play.fanfare();
    }, 250);
    return () => {
      window.clearInterval(id);
      sleep();
    };
  }, [end]);
  return {
    left,
    end,
    /** 0 to 1 through the two minutes, or undefined when it isn't running. */
    done: left === null ? undefined : 1 - left / BRUSHING,
    start: () => {
      setLeft(BRUSHING);
      setEnd(Date.now() + BRUSHING * 1000);
    },
    stop: () => {
      setLeft(null);
      setEnd(null);
    },
  };
}
