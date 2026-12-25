import { useEffect, useRef } from "react";

interface Keys {
  press: (key: string) => void;
  release?: (key: string) => void;
}

/** One-letter shortcuts. They stay out of the way while you type, and while a dialog is open. */
export function useKeys(keys: Keys) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    const busy = (e: KeyboardEvent) =>
      e.ctrlKey || e.metaKey || e.altKey || !!(e.target as Element).closest?.("input, textarea, select") || !!document.querySelector("[role=dialog]");
    let held = "";
    const down = (e: KeyboardEvent) => {
      if (e.repeat || busy(e)) return;
      held = e.key.toLowerCase();
      latest.current.press(held);
    };
    const up = (e: KeyboardEvent) => latest.current.release?.(e.key.toLowerCase());
    const away = () => latest.current.release?.(held); // the browser doesn't say that a key came up in another window
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
    };
  }, []);
}
