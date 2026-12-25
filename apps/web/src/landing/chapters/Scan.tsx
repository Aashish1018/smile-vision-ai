import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Vector3 } from "three";
import { anchors } from "@/jaw/anchors";
import { isTall, useChapter } from "../scroll";
import { live } from "../store";
import { jaw } from "../stage/shared";
import { Gummy } from "@/components/Gummy";
import { Room } from "../ui/Room";
import { useStep } from "../ui/hooks";

interface NoteSpec {
  title: string;
  sure: number;
  /** Teeth outlined in blue, and the one the line points to. */
  teeth: number[];
  fdi: number;
  across: number;
  /** Label position on the roof of the mouth: mm from the middle, and from the back. Phones need them closer together. */
  label: [number, number];
  small: [number, number];
}

const NOTES: NoteSpec[] = [
  { title: "Small gap", sure: 82, teeth: [11, 21], fdi: 11, across: -3.4, label: [-9.5, 5], small: [-8.5, 8] },
  { title: "Chipped edge", sure: 71, teeth: [21], fdi: 21, across: 2.4, label: [10, 5], small: [5, 0] },
  { title: "Coffee stain", sure: 46, teeth: [25], fdi: 25, across: 0, label: [9, -14], small: [9, -12.5] },
];

/** A label on the map with a line to its tooth, like a dentist's pencil note. */
function Note({ note, show }: { note: NoteSpec; show: boolean }) {
  const label = useRef<HTMLDivElement>(null);
  const line = useRef<SVGLineElement>(null);
  const dot = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const from = { x: 0, y: 0 };
    const tooth = {
      at: (v: Vector3) => void jaw.model?.spot(note.fdi, 0.96, 0.6, v, note.across),
      move: (x: number, y: number) => {
        dot.current?.setAttribute("cx", String(x));
        dot.current?.setAttribute("cy", String(y));
        line.current?.setAttribute("x2", String(x));
        line.current?.setAttribute("y2", String(y));
        line.current?.setAttribute("x1", String(from.x));
        line.current?.setAttribute("y1", String(from.y));
      },
    };
    const text = {
      at: (v: Vector3) => {
        const [x, z] = isTall() || live.vh < 520 ? note.small : note.label;
        jaw.model?.upper.localToWorld(v.set(x, 12, z));
      },
      move: (x: number, y: number) => {
        from.x = x;
        from.y = y - 4;
        if (label.current) label.current.style.translate = `calc(${x}px - 50%) ${y}px`;
      },
    };
    anchors.add(text);
    anchors.add(tooth);
    return () => {
      anchors.delete(text);
      anchors.delete(tooth);
    };
  }, [note]);

  return (
    <>
      <svg className="l-note-line" data-show={show || undefined} aria-hidden="true">
        <line ref={line} pathLength={1} />
        <circle ref={dot} r={5} />
      </svg>
      <div ref={label} className="l-note" data-show={show || undefined} aria-hidden="true">
        <strong>{note.title}</strong>
        <span>{note.sure}% sure</span>
      </div>
    </>
  );
}

export function Scan() {
  const ref = useChapter("scan");
  const step = useStep("scan", [0.22, 0.34, 0.46, 0.985]);
  /** The note being pointed at in the list. Nothing picked shows all of them. */
  const [picked, setPicked] = useState<number | null>(null);
  const on = step >= 1 && step < 4;
  const visible = NOTES.map((_, i) => on && (picked === null ? step > i : picked === i));

  // Outline the teeth that carry a visible note.
  const key = NOTES.filter((_, i) => visible[i])
    .flatMap((n) => n.teeth)
    .join();
  useEffect(() => {
    jaw.model?.mark(key ? key.split(",").map(Number) : []);
  }, [key]);

  const point = (i: number | null) => {
    if (i !== null && i !== picked) for (const fdi of NOTES[i].teeth) jaw.model?.poke(fdi, jaw.time, 0.4);
    setPicked(i);
  };

  return (
    <section ref={ref} id="scan" className="l-chapter" style={{ height: "340vh" }} aria-label="Smile scan">
      <div data-fade="pin" data-slide="" className="l-pin l-split">
        <Room id="scan" />
        <div className="l-copy">
          <Gummy lines={["Your mouth,", "as a map."]} className="l-h2" />
          <p className="l-lead">One photo. Every note in plain words.</p>
          <div className="l-finds" data-at="0.6" onPointerLeave={(e) => e.pointerType === "mouse" && point(null)}>
            <p>
              Example scan.<span className="l-needs-3d"> Pick a note.</span>
            </p>
            <ul>
              {NOTES.map((n, i) => (
                <li key={n.title}>
                  <button
                    type="button"
                    aria-pressed={picked === i}
                    onPointerEnter={(e) => e.pointerType === "mouse" && point(i)}
                    onClick={(e) => point(picked === i && e.detail > 0 && !matchMedia("(hover: hover)").matches ? null : i)}
                    onFocus={() => point(i)}
                    onBlur={() => point(null)}
                  >
                    <strong>{n.title}</strong>
                    <span className="l-sure" style={{ "--sure": n.sure / 100 } as CSSProperties} aria-hidden="true" />
                    <span>{n.sure}% sure</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="l-notes" data-on={on || undefined}>
        {NOTES.map((n, i) => (
          <Note key={n.title} note={n} show={visible[i]} />
        ))}
      </div>
    </section>
  );
}
