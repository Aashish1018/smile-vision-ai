import { useEffect, useRef, useState } from "react";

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
