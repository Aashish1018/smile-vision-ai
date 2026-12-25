import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { groups, mainGroup, middleOf, type FlatTooth } from "@/jaw/outline";
import { columnLabels, pins, type Pin } from "./pins";
import { actOf, notesOf, pick, scene, setStage, useStage, type Column, type Note } from "./store";

/**
 * The numbers on the live mouth map. The list of notes on the page has the same controls for keyboards and
 * screen readers, so these are for pointers only.
 */
export function Pins() {
  const act = useStage(actOf);
  const notes = useStage(notesOf);
  const picked = useStage((s) => s.picked);
  const hinted = useStage((s) => s.hinted);
  const ready = useStage((s) => s.ready);
  const on = act === "map" && ready;

  // They drop in one after another once the jaw has unfolded. After that they answer at once.
  const [landing, setLanding] = useState(true);
  useEffect(() => {
    if (!on) return setLanding(true);
    const timer = window.setTimeout(() => setLanding(false), 2400);
    return () => window.clearTimeout(timer);
  }, [on]);

  return (
    <div className="pins" data-landing={landing || undefined} aria-hidden="true">
      {notes.map((note, i) => (
        <NotePins key={`${note.n} ${note.teeth}`} note={note} order={i} on={on} picked={picked} faint={hinted !== null && hinted !== note.n} />
      ))}
    </div>
  );
}

function NotePins({ note, order, on, picked, faint }: { note: Note; order: number; on: boolean; picked: number | null; faint: boolean }) {
  const rows = useMemo(() => groups(note.teeth), [note]);
  const main = useMemo(() => mainGroup(note.teeth)?.[0].jaw, [note]);
  return rows.map((row) => {
    const close = picked === note.n && row[0].jaw === main;
    return <OnePin key={row[0].jaw} note={note} row={row} order={order} show={on && (picked === null || close)} close={close} faint={faint} />;
  });
}

function OnePin({ note, row, order, show, close, faint }: { note: Note; row: FlatTooth[]; order: number; show: boolean; close: boolean; faint: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const line = useRef<SVGLineElement>(null);
  const dot = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const pin: Pin = {
      n: note.n,
      teeth: middleOf(row).map((t) => t.fdi),
      gums: note.gums ?? false,
      move: (x, y, fromX, fromY) => {
        if (button.current) button.current.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
        for (const [name, value] of Object.entries({ x1: fromX, y1: fromY, x2: x, y2: y }))
          line.current?.setAttribute(name, value.toFixed(1));
        dot.current?.setAttribute("cx", fromX.toFixed(1));
        dot.current?.setAttribute("cy", fromY.toFixed(1));
      },
    };
    pins.add(pin);
    scene.redraw();
    return () => void pins.delete(pin);
  }, [note, row]);

  const state = { "data-show": show || undefined, "data-close": close || undefined, "data-faint": faint || undefined };
  const style = { "--i": order } as CSSProperties;
  return (
    <>
      <svg className="pin-line" style={style} {...state}>
        <line ref={line} pathLength={1} />
        <circle ref={dot} r={4} />
      </svg>
      <button
        ref={button}
        type="button"
        tabIndex={-1}
        className="pin"
        style={style}
        {...state}
        onClick={() => pick(close ? null : note.n)}
        onPointerEnter={(e) => e.pointerType === "mouse" && setStage({ hinted: note.n })}
        onPointerLeave={() => setStage({ hinted: null })}
      >
        <b>{note.n}</b>
        <span className="pin-label">
          <strong>{note.title}</strong>
          <small>{note.sure}</small>
        </span>
      </button>
    </>
  );
}

/** Name and number for each column of the chart. The page has the same list in words. */
export function ColumnNames() {
  const columns = useStage((s) => s.columns);
  return (
    <div className="columns" aria-hidden="true">
      {columns.map((column, i) => (
        <OneColumn key={i} column={column} index={i} />
      ))}
    </div>
  );
}

function OneColumn({ column, index }: { column: Column; index: number }) {
  const value = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLDivElement>(null);
  useEffect(() => {
    columnLabels.set(index, (x, tip, floor) => {
      if (value.current) value.current.style.translate = `${x.toFixed(1)}px ${tip.toFixed(1)}px`;
      if (name.current) name.current.style.translate = `${x.toFixed(1)}px ${floor.toFixed(1)}px`;
    });
    return () => void columnLabels.delete(index);
  }, [index]);
  const linked = (words: ReactNode) =>
    column.to ? (
      <Link to={column.to} tabIndex={-1}>
        {words}
      </Link>
    ) : (
      words
    );
  return (
    <>
      <div ref={value}>{linked(<b>{column.label ?? column.value}</b>)}</div>
      <div ref={name}>{linked(<span>{column.name}</span>)}</div>
    </>
  );
}
