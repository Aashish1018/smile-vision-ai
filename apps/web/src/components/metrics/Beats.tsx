import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { count } from "@/components/scan/notes";
import { duration, type Kind } from "./words";

const when = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The latest calls of one kind, one bar each, the newest on the right. Point at one, or use the arrow keys, to read it. */
export function Beats({ kind, name }: { kind: Kind; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  const { last, calls, p50_ms: typical, p95_ms: slow } = kind;
  const most = Math.max(...last.map((c) => c.ms), typical, 1);
  const failed = Math.round(calls * (1 - kind.success_rate));
  const again = last.filter((c) => c.repairs > 0).length;
  const call = at === null ? null : last[at];

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const bars = [...e.currentTarget.querySelectorAll("i")];
    const nearest = bars.findIndex((bar) => e.clientX < bar.getBoundingClientRect().right + 1);
    setAt(nearest < 0 ? last.length - 1 : nearest);
  };
  const step = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(last.length - 1, (at ?? last.length) + by)));
  };
  return (
    <>
      <div
        className="beats"
        role="group"
        aria-label={`${name}, the last ${count(last.length, "call").toLowerCase()}`}
        tabIndex={0}
        onPointerMove={point}
        onPointerLeave={() => setAt(null)}
        onKeyDown={step}
        onBlur={() => setAt(null)}
      >
        <hr style={{ bottom: `${(typical / most) * 100}%` }} />
        {last.map((c, i) => (
          <i key={c.at} data-failed={!c.ok || undefined} data-on={i === at || undefined} style={{ height: `${(c.ms / most) * 100}%` }} />
        ))}
      </div>
      <p className="beats-words" aria-live="polite">
        {call ? (
          <>
            <strong>{duration(call.ms)}</strong> {when.format(new Date(call.at))}
            {!call.ok ? ", failed" : call.repairs > 0 && `, asked ${call.repairs === 1 ? "once" : `${call.repairs} times`} more for the right shape`}
          </>
        ) : (
          <>
            {count(calls, "call")}, {failed ? <i className="beats-failed" /> : "none"} {failed > 0 && failed} failed
            {again > 0 && `, ${again} needed a second try`}
            {calls >= 20 && `. One in twenty takes over ${duration(slow)}`}
          </>
        )}
      </p>
    </>
  );
}
