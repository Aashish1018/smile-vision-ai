import { useEffect, useRef } from "react";
import { anchors } from "@/jaw/anchors";
import { introduce } from "@/jaw/teeth";
import { jaw } from "../stage/shared";
import { live, useLanding } from "../store";

/** The tooth under the pointer introduces itself. */
export function ToothCard() {
  const tooth = useLanding((s) => s.tooth);
  const chapter = useLanding((s) => s.chapter);
  const el = useRef<HTMLDivElement>(null);
  const last = useRef(11);
  if (tooth !== null) last.current = tooth;
  const show = tooth !== null && (chapter === "top" || chapter === "views");
  const t = introduce(last.current);

  useEffect(() => {
    const anchor = {
      at: (v: Parameters<Parameters<typeof anchors.add>[0]["at"]>[0]) => void jaw.model?.spot(last.current, 0.5, 8, v),
      move: (x: number, y: number) => {
        const card = el.current;
        if (!card) return;
        const w = card.offsetWidth;
        const left = Math.min(live.vw - w - 16, Math.max(16, x + 26));
        const top = Math.min(live.vh - card.offsetHeight - 16, Math.max(16, y - card.offsetHeight - 22));
        card.style.translate = `${left}px ${top}px`;
      },
    };
    anchors.add(anchor);
    return () => void anchors.delete(anchor);
  }, []);

  return (
    <div ref={el} className="l-tooth-card" data-show={show || undefined} aria-hidden="true">
      <strong>{t.name}</strong>
      <span>{t.line}</span>
      <small>
        {t.where}. Tooth {t.number} of 32.
      </small>
    </div>
  );
}
