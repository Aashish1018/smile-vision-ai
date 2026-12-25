import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { flatGums, flatTeeth, groups, gumLine, MAP, middleOf } from "./outline";
import { spread } from "./spread";

/** One numbered note on the map. */
export interface Mark {
  n: number;
  /** FDI numbers. */
  teeth: number[];
  /** Drawn along the gums next to the teeth, and not around the teeth themselves. */
  gums?: boolean;
}

const PIN = 4.6;
const INK = "#2536b8";
/** The pins stand on whatever is behind the map, which may be dark. */
const PIN_COLOR = `var(--pin, ${INK})`;

/** Where each note's pins go: outside the arch, next to the middle of the teeth it's about. */
function pinsOf(marks: Mark[]) {
  const pins = marks.flatMap((mark) =>
    groups(mark.teeth).map((group) => {
      const middle = middleOf(group);
      const mean = (pick: (t: (typeof middle)[number]) => number) => middle.reduce((sum, t) => sum + pick(t), 0) / middle.length;
      const [x, y, ox, oy, reach] = [mean((t) => t.x), mean((t) => t.y), mean((t) => t.out[0]), mean((t) => t.out[1]), mean((t) => t.reach)];
      const face = reach + (mark.gums ? 2.6 : 0.4);
      return { n: mark.n, from: [x + ox * face, y + oy * face], x: x + ox * (reach + 9.5), y: y + oy * (reach + 9.5) };
    }),
  );
  return spread(pins, PIN * 2 + 1.2);
}

/** The mouth map as a drawing: for thumbnails, printing, and computers without a graphics card. */
export function MouthMap({
  marks = [],
  circled = [],
  picked = null,
  onPick,
  pins = true,
  label,
  className,
}: {
  marks?: Mark[];
  /** Teeth to draw a line around without a number. */
  circled?: number[];
  /** Only this note stays strong; the others step back. */
  picked?: number | null;
  onPick?: (n: number) => void;
  pins?: boolean;
  label: string;
  className?: string;
}) {
  const placed = useMemo(() => (pins ? pinsOf(marks) : []), [marks, pins]);
  const strong = (n: number) => picked === null || picked === n;
  const around = new Set([...circled, ...marks.filter((m) => !m.gums && strong(m.n)).flatMap((m) => m.teeth)]);
  const [w, h] = pins ? [MAP.width + 24, MAP.height + 24] : [MAP.width, MAP.height];

  return (
    <svg viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} role="img" aria-label={label} className={cn("block", className)}>
      <path d={flatGums.palate} fill="#f9c3b7" />
      <g fill="none" stroke="#e08074" strokeWidth={flatGums.width} strokeLinecap="round" strokeLinejoin="round">
        {flatGums.lines.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g fill="#fbf1df" stroke="#d9a58f" strokeWidth={0.5}>
        {flatTeeth.map((t) => !around.has(t.fdi) && <path key={t.fdi} d={t.path} />)}
      </g>
      {/* The pen line first and the teeth on top, so teeth that touch share one outline. */}
      <g fill="none" stroke={INK} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round">
        {flatTeeth.map((t) => around.has(t.fdi) && <path key={t.fdi} d={t.path} />)}
        {marks.map((m) => m.gums && strong(m.n) && groups(m.teeth).map((g) => <path key={`${m.n}${g[0].jaw}`} d={gumLine(g)} strokeWidth={1.7} />))}
      </g>
      <g fill="#fbf1df">
        {flatTeeth.map((t) => around.has(t.fdi) && <path key={t.fdi} d={t.path} />)}
      </g>
      {placed.map((p, i) => (
        <g
          key={i}
          opacity={strong(p.n) ? 1 : 0.35}
          className={onPick ? "cursor-pointer transition-opacity" : undefined}
          onClick={onPick && (() => onPick(p.n))}
        >
          <line x1={p.from[0]} y1={p.from[1]} x2={p.x} y2={p.y} stroke={PIN_COLOR} strokeWidth={0.8} />
          <circle cx={p.x} cy={p.y} r={PIN} fill={PIN_COLOR} />
          <text x={p.x} y={p.y} dy="0.36em" textAnchor="middle" fill="var(--pin-ink, #fff7ee)" fontSize={5.6} fontWeight={700}>
            {p.n}
          </text>
        </g>
      ))}
    </svg>
  );
}
