import { useEffect, useRef } from "react";
import { keepRoom } from "../scroll";
import type { ChapterId } from "../store";

/** Empty space that the jaw fills on tall screens. On wide ones the jaw sits beside the words, and this is gone. */
export function Room({ id }: { id: ChapterId }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => keepRoom(id, ref.current!), [id]);
  return <div ref={ref} className="l-room" aria-hidden="true" />;
}
