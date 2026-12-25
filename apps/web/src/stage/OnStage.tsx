import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Something of the page's own, shown where the jaw is. Ask for the act "mirror" along with it, which takes the jaw away. */
export function OnStage({ children }: { children: ReactNode }) {
  const [room, setRoom] = useState<Element | null>(null);
  useEffect(() => setRoom(document.querySelector(".stage-room")), []);
  return room && createPortal(children, room);
}
